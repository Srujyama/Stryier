"""Pinecone vector DB + real embeddings for semantic memory search.

This is Stryda's key differentiator over Zapier — every AI node
automatically retrieves the most relevant memories based on semantic
similarity, not just recency. A support ticket about "refund for broken item"
will pull up memories about that specific customer's past orders, previous
complaints, and refund history — even if they were created weeks ago.
"""

import asyncio
import logging
import os
from config import PINECONE_API_KEY, PINECONE_INDEX, ANTHROPIC_API_KEY, OPENAI_API_KEY

logger = logging.getLogger(__name__)

_index = None
_async_openai_client = None
EMBEDDING_DIM = 1536  # OpenAI text-embedding-3-small dimension

# Mixing embedding spaces ruins semantic search — a Pinecone index populated
# with OpenAI vectors can't be queried with the fallback hash embedding. Track
# which space the index is in so we refuse cross-space operations.
_FALLBACK_MODE = False


def get_index():
    """Get or create the Pinecone index."""
    global _index
    if _index is not None:
        return _index
    if not PINECONE_API_KEY:
        return None
    try:
        from pinecone import Pinecone
        pc = Pinecone(api_key=PINECONE_API_KEY)

        existing = [idx.name for idx in pc.list_indexes()]
        if PINECONE_INDEX not in existing:
            from pinecone import ServerlessSpec
            pc.create_index(
                name=PINECONE_INDEX,
                dimension=EMBEDDING_DIM,
                metric="cosine",
                spec=ServerlessSpec(cloud="aws", region="us-east-1"),
            )
            logger.info(f"Created Pinecone index: {PINECONE_INDEX}")

        _index = pc.Index(PINECONE_INDEX)
        logger.info(f"Pinecone connected: {PINECONE_INDEX}")
        return _index
    except Exception as e:
        logger.warning(f"Pinecone connection failed: {e}")
        return None


def _get_async_openai():
    """Lazy singleton for the async OpenAI client."""
    global _async_openai_client
    if _async_openai_client is not None:
        return _async_openai_client
    openai_key = os.getenv("OPENAI_API_KEY", "") or OPENAI_API_KEY
    if not openai_key:
        return None
    try:
        import openai
        _async_openai_client = openai.AsyncOpenAI(api_key=openai_key)
        return _async_openai_client
    except Exception:
        logger.warning("AsyncOpenAI client init failed", exc_info=True)
        return None


async def _get_embedding(text: str) -> tuple[list[float] | None, bool]:
    """Generate an embedding. Returns ``(vector, is_fallback)``.

    Callers must branch on ``is_fallback`` to avoid mixing embedding spaces
    — querying a Pinecone index populated with OpenAI vectors using the
    fallback hash embedding returns meaningless results.
    """
    client = _get_async_openai()
    if client is not None:
        try:
            response = await client.embeddings.create(
                model="text-embedding-3-small",
                input=text[:8000],
            )
            return response.data[0].embedding, False
        except Exception as e:
            logger.debug(f"OpenAI embedding failed: {e}")

    return _fallback_embedding(text), True


def _fallback_embedding(text: str) -> list[float]:
    """Generate a feature-based embedding when no embedding API is available.

    Uses character n-gram hashing to create a sparse-ish vector that
    preserves some semantic similarity (similar words = similar hashes).
    Much better than random for finding related content.
    """
    import hashlib
    import math

    # Normalize text
    text = text.lower().strip()
    words = text.split()

    # Create embedding from word and bigram hashes
    vec = [0.0] * EMBEDDING_DIM

    # Unigram features
    for word in words:
        h = int(hashlib.md5(word.encode(), usedforsecurity=False).hexdigest(), 16)
        idx = h % EMBEDDING_DIM
        vec[idx] += 1.0

    # Bigram features
    for i in range(len(words) - 1):
        bigram = f"{words[i]} {words[i+1]}"
        h = int(hashlib.md5(bigram.encode(), usedforsecurity=False).hexdigest(), 16)
        idx = h % EMBEDDING_DIM
        vec[idx] += 0.5

    # Character trigram features (captures subword similarity)
    for i in range(len(text) - 2):
        trigram = text[i:i+3]
        h = int(hashlib.md5(trigram.encode(), usedforsecurity=False).hexdigest(), 16)
        idx = h % EMBEDDING_DIM
        vec[idx] += 0.2

    # L2 normalize
    magnitude = math.sqrt(sum(v * v for v in vec)) or 1.0
    vec = [v / magnitude for v in vec]

    return vec


async def upsert_memory(memory_id: str, user_id: str, content: str, metadata: dict | None = None):
    """Store a memory vector in Pinecone for semantic search."""
    idx = get_index()
    if not idx:
        return

    try:
        embedding, is_fallback = await _get_embedding(content)
        if not embedding or is_fallback:
            # Don't poison the Pinecone index with fallback embeddings — they
            # live in a different vector space and will skew every future query.
            if is_fallback:
                logger.debug("Skipping Pinecone upsert for %s — OpenAI unavailable", memory_id)
            return

        meta = {
            "user_id": user_id,
            "content": content[:1000],  # Pinecone metadata limit
            **(metadata or {}),
        }
        await asyncio.to_thread(
            idx.upsert,
            vectors=[{"id": memory_id, "values": embedding, "metadata": meta}],
        )
        logger.debug(f"Memory indexed in Pinecone: {memory_id}")
    except Exception as e:
        logger.debug(f"Pinecone upsert failed: {e}")


async def search_memories(user_id: str, query: str, top_k: int = 5) -> list[dict]:
    """Search for semantically similar memories.

    Returns an empty list when the embedding backend is not available —
    serving results from a fallback space against a real-embedding index
    would return garbage, and callers expect "no results" to be safe.
    """
    idx = get_index()
    if not idx:
        return []

    try:
        embedding, is_fallback = await _get_embedding(query)
        if not embedding or is_fallback:
            return []

        results = await asyncio.to_thread(
            idx.query,
            vector=embedding,
            top_k=top_k,
            include_metadata=True,
            filter={"user_id": {"$eq": user_id}},
        )
        return [
            {
                "id": match.id,
                "content": match.metadata.get("content", ""),
                "score": match.score,
                "type": match.metadata.get("type", ""),
            }
            for match in results.matches
            if match.score > 0.3  # Only return reasonably relevant results
        ]
    except Exception as e:
        logger.debug(f"Pinecone search failed: {e}")
        return []


async def delete_memory(memory_id: str):
    """Delete a memory vector from Pinecone."""
    idx = get_index()
    if not idx:
        return
    try:
        await asyncio.to_thread(idx.delete, ids=[memory_id])
    except Exception:
        logger.warning("Pinecone delete failed for memory %s", memory_id, exc_info=True)


async def bulk_upsert_memories(memories: list[dict]):
    """Batch upsert multiple memories. Each dict needs: id, user_id, content, metadata."""
    idx = get_index()
    if not idx:
        return

    vectors = []
    for mem in memories:
        try:
            embedding, is_fallback = await _get_embedding(mem["content"])
            if embedding and not is_fallback:
                vectors.append({
                    "id": mem["id"],
                    "values": embedding,
                    "metadata": {
                        "user_id": mem["user_id"],
                        "content": mem["content"][:1000],
                        **(mem.get("metadata") or {}),
                    },
                })
        except Exception:
            logger.warning("Failed to generate embedding for memory %s during bulk upsert", mem.get("id", "unknown"), exc_info=True)
            continue

    if vectors:
        try:
            # Pinecone batch limit is 100
            for i in range(0, len(vectors), 100):
                await asyncio.to_thread(idx.upsert, vectors=vectors[i:i+100])
            logger.info(f"Bulk indexed {len(vectors)} memories in Pinecone")
        except Exception as e:
            logger.warning(f"Bulk upsert failed: {e}")
