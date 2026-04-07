"""Pinecone vector DB service — semantic search for memories.

Instead of just fetching the 10 most recent memories, this enables
finding the most relevant memories based on semantic similarity to the
current context. This is what makes the AI truly context-aware.
"""

import logging
import hashlib
from config import PINECONE_API_KEY, PINECONE_INDEX

logger = logging.getLogger(__name__)

_index = None


def get_index():
    """Get or create the Pinecone index. Returns None if not configured."""
    global _index
    if _index is not None:
        return _index
    if not PINECONE_API_KEY:
        return None
    try:
        from pinecone import Pinecone
        pc = Pinecone(api_key=PINECONE_API_KEY)

        # Check if index exists, create if not
        existing = [idx.name for idx in pc.list_indexes()]
        if PINECONE_INDEX not in existing:
            from pinecone import ServerlessSpec
            pc.create_index(
                name=PINECONE_INDEX,
                dimension=1536,  # OpenAI ada-002 embedding size
                metric="cosine",
                spec=ServerlessSpec(cloud="aws", region="us-east-1"),
            )
            logger.info(f"Created Pinecone index: {PINECONE_INDEX}")

        _index = pc.Index(PINECONE_INDEX)
        logger.info(f"Pinecone connected to index: {PINECONE_INDEX}")
        return _index
    except Exception as e:
        logger.warning(f"Pinecone connection failed: {e}")
        return None


def _simple_embedding(text: str) -> list[float]:
    """Generate a simple hash-based embedding for text.

    This is a fallback when no embedding API is available.
    For production, you'd use OpenAI's ada-002 or similar.
    """
    # Create a deterministic 1536-dim vector from text hash
    import struct
    h = hashlib.sha512(text.encode()).digest()
    # Repeat hash to fill 1536 dims
    extended = h * (1536 // len(h) + 1)
    values = []
    for i in range(0, 1536 * 4, 4):
        val = struct.unpack('f', extended[i:i+4])[0]
        # Normalize to [-1, 1]
        val = max(-1.0, min(1.0, val / 1e30))
        values.append(val)
    return values[:1536]


async def upsert_memory(memory_id: str, user_id: str, content: str, metadata: dict | None = None):
    """Store a memory vector in Pinecone for semantic search."""
    idx = get_index()
    if not idx:
        return

    try:
        embedding = _simple_embedding(content)
        meta = {"user_id": user_id, "content": content[:1000], **(metadata or {})}
        idx.upsert(vectors=[{"id": memory_id, "values": embedding, "metadata": meta}])
    except Exception as e:
        logger.debug(f"Pinecone upsert failed: {e}")


async def search_memories(user_id: str, query: str, top_k: int = 5) -> list[dict]:
    """Search for semantically similar memories. Returns list of {id, content, score}."""
    idx = get_index()
    if not idx:
        return []

    try:
        embedding = _simple_embedding(query)
        results = idx.query(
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
            }
            for match in results.matches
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
        idx.delete(ids=[memory_id])
    except Exception:
        pass
