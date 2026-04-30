"""File Storage — COMPATIBILITY LAYER, not the primary flow.

The MCP governance plane never handles user file uploads; that's outside
the ``stryda.check_action`` / ``stryda.record_outcome`` surface. This
module is retained because:

* ``tests/test_redaction.py`` exercises the redaction regex pack against
  file-metadata payloads through these routes — the redaction guarantee
  is part of what Stryda ships.
* ``backend/validation_helpers.py`` exempts the ``/api/files/`` prefix
  from the default 256 KB body cap so uploads can carry larger
  attachments.

Do not feature this route in marketing (see ``MISSION.md``), do not
extend it with per-platform adapters, and do not wire it into the MCP
pipeline. If you are looking for the hero MCP surface, see
``backend/mcp_server.py`` and ``backend/mcp/pipeline.py``.
"""

import logging
import os
import shutil
import uuid
import time
import collections
from pathlib import Path

logger = logging.getLogger(__name__)
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select, func, delete
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, StoredFile, new_id
from auth import get_current_user
from rate_limit import rate_limit
from validation_helpers import escape_like


class BulkDeleteRequest(BaseModel):
    ids: list[str] = Field(..., min_length=1, max_length=100)

# Simple in-memory rate limiter for public file downloads (per IP, 30 req/min)
_public_file_requests: dict[str, collections.deque] = {}
_PUBLIC_FILE_RATE_LIMIT = 30
_PUBLIC_FILE_RATE_WINDOW = 60  # seconds


def _check_public_rate_limit(ip: str):
    now = time.time()
    if ip not in _public_file_requests:
        _public_file_requests[ip] = collections.deque()
    dq = _public_file_requests[ip]
    # Evict expired entries
    while dq and dq[0] < now - _PUBLIC_FILE_RATE_WINDOW:
        dq.popleft()
    if len(dq) >= _PUBLIC_FILE_RATE_LIMIT:
        raise HTTPException(429, "Too many requests")
    dq.append(now)

router = APIRouter(prefix="/api/files", tags=["files"])

# Base storage directory — /data/files in Docker, ./data/files locally
DATA_DIR = Path(os.environ.get("FILE_STORAGE_PATH", "/data/files"))

# ── Validation constants ──
MAX_FILE_SIZE = 100 * 1024 * 1024  # 100 MB
MAX_FILENAME_LENGTH = 255
MAX_DESCRIPTION_LENGTH = 2000
MAX_FOLDER_PATH_LENGTH = 500
MAX_TAGS = 50
MAX_TAG_LENGTH = 100
MAX_SEARCH_LENGTH = 200
BLOCKED_EXTENSIONS = {".exe", ".bat", ".cmd", ".com", ".msi", ".scr", ".pif", ".sh", ".bash"}


def _ensure_user_dir(user_id: str) -> Path:
    """Create and return the user's storage directory.

    The user_id is taken from the authenticated session, but we still
    sanity-check it is a plain identifier with no path-separator characters
    so a hypothetical attacker-controlled value can't escape DATA_DIR.
    """
    if not user_id or "/" in user_id or "\\" in user_id or ".." in user_id:
        raise HTTPException(400, "Invalid user identifier")
    user_dir = (DATA_DIR / user_id).resolve()
    base = DATA_DIR.resolve()
    # Defence in depth: refuse anything that resolves outside DATA_DIR.
    try:
        user_dir.relative_to(base)
    except ValueError:
        raise HTTPException(400, "Invalid storage path")
    user_dir.mkdir(parents=True, exist_ok=True)
    return user_dir


def _safe_storage_path(stored_path: str) -> Path:
    """Validate that a stored file path lives inside DATA_DIR.

    Defence in depth — ``stored_path`` comes from the DB and is generated
    server-side at upload time, but if a writer ever forgets the user
    namespace (or DB rows are tampered with) we still refuse to read or
    delete files outside the configured storage root.
    """
    try:
        path = Path(stored_path).resolve()
    except (OSError, ValueError):
        raise HTTPException(404, "File not found on disk")
    base = DATA_DIR.resolve()
    try:
        path.relative_to(base)
    except ValueError:
        logger.error("storage_path %s escapes DATA_DIR %s", stored_path, base)
        raise HTTPException(404, "File not found on disk")
    return path


# ── Upload ──

@router.post("/upload", dependencies=[Depends(rate_limit("file_upload", 60, 60))])
async def upload_file(
    file: UploadFile = File(...),
    folder: str = Query("/", description="Folder path"),
    description: str = Query("", description="File description"),
    tags: str = Query("", description="Comma-separated tags"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Upload a file. Save to disk and create a StoredFile record."""
    if not file.filename:
        raise HTTPException(400, "No filename provided")
    if len(file.filename) > MAX_FILENAME_LENGTH:
        raise HTTPException(400, f"Filename must be under {MAX_FILENAME_LENGTH} characters")

    ext = Path(file.filename).suffix.lower()
    if ext in BLOCKED_EXTENSIONS:
        raise HTTPException(400, f"File type '{ext}' is not allowed for security reasons")

    if len(description) > MAX_DESCRIPTION_LENGTH:
        raise HTTPException(400, f"Description must be under {MAX_DESCRIPTION_LENGTH} characters")
    if len(folder) > MAX_FOLDER_PATH_LENGTH:
        raise HTTPException(400, f"Folder path must be under {MAX_FOLDER_PATH_LENGTH} characters")

    # Read file content
    content = await file.read()
    file_size = len(content)
    if file_size > MAX_FILE_SIZE:
        raise HTTPException(413, f"File too large. Max size is {MAX_FILE_SIZE // (1024*1024)} MB")
    if file_size == 0:
        raise HTTPException(400, "Empty file")

    # Generate storage path
    stored_name = f"{uuid.uuid4()}{ext}"
    user_dir = _ensure_user_dir(user.id)
    storage_path = user_dir / stored_name

    # Write to disk
    with open(storage_path, "wb") as f:
        f.write(content)

    # Parse tags
    tag_list = [t.strip() for t in tags.split(",") if t.strip()] if tags else []
    if len(tag_list) > MAX_TAGS:
        raise HTTPException(400, f"Max {MAX_TAGS} tags per file")
    for tag in tag_list:
        if len(tag) > MAX_TAG_LENGTH:
            raise HTTPException(400, f"Each tag must be under {MAX_TAG_LENGTH} characters")

    # Create DB record
    stored_file = StoredFile(
        id=new_id(),
        user_id=user.id,
        filename=stored_name,
        original_name=file.filename,
        mime_type=file.content_type or "application/octet-stream",
        file_size=file_size,
        storage_path=str(storage_path),
        folder=folder.strip() or "/",
        description=description,
        tags=tag_list,
    )
    db.add(stored_file)
    await db.commit()
    await db.refresh(stored_file)

    return _file_out(stored_file)


# ── List / Search ──

@router.get("")
async def list_files(
    folder: str | None = Query(None),
    tags: str | None = Query(None, description="Comma-separated tags to filter by"),
    mime_type: str | None = Query(None),
    search: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if search and len(search) > MAX_SEARCH_LENGTH:
        raise HTTPException(400, f"Search query must be under {MAX_SEARCH_LENGTH} characters")

    q = select(StoredFile).where(StoredFile.user_id == user.id)
    if folder:
        q = q.where(StoredFile.folder == folder)
    if mime_type:
        q = q.where(StoredFile.mime_type.ilike(f"{escape_like(mime_type)}%", escape="\\"))
    if search:
        s_pattern = f"%{escape_like(search)}%"
        q = q.where(
            StoredFile.original_name.ilike(s_pattern, escape="\\")
            | StoredFile.description.ilike(s_pattern, escape="\\")
        )
    # Tag filtering — SQLite JSON, check if any requested tag is in the tags array
    if tags:
        tag_list = [t.strip() for t in tags.split(",") if t.strip()]
        for tag in tag_list:
            # Use JSON contains for SQLite — json_each approach
            q = q.where(StoredFile.tags.contains(tag))

    q = q.order_by(StoredFile.created_at.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    files = result.scalars().all()

    # Get total count
    count_q = select(func.count(StoredFile.id)).where(StoredFile.user_id == user.id)
    if folder:
        count_q = count_q.where(StoredFile.folder == folder)
    count_result = await db.execute(count_q)
    total = count_result.scalar() or 0

    return {"files": [_file_out(f) for f in files], "total": total}


# ── Get metadata ──

@router.get("/usage")
async def get_usage(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return total storage used by user."""
    result = await db.execute(
        select(func.sum(StoredFile.file_size), func.count(StoredFile.id))
        .where(StoredFile.user_id == user.id)
    )
    row = result.first()
    total_bytes = (row[0] if row else 0) or 0
    total_files = (row[1] if row else 0) or 0
    return {
        "total_bytes": total_bytes,
        "total_files": total_files,
        "total_mb": round(total_bytes / (1024 * 1024), 2),
    }


@router.get("/folders")
async def list_folders(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List distinct folders for the user."""
    result = await db.execute(
        select(StoredFile.folder, func.count(StoredFile.id))
        .where(StoredFile.user_id == user.id)
        .group_by(StoredFile.folder)
        .order_by(StoredFile.folder)
    )
    folders = [{"path": row[0], "file_count": row[1]} for row in result.all()]
    return {"folders": folders}


@router.post("/folder")
async def create_folder(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a folder (logical prefix). No disk operation needed."""
    folder_path = req.get("path", "").strip()
    if not folder_path:
        raise HTTPException(400, "Folder path is required")
    # Normalize
    if not folder_path.startswith("/"):
        folder_path = "/" + folder_path
    if not folder_path.endswith("/"):
        folder_path = folder_path + "/"
    return {"path": folder_path, "created": True}


@router.post("/bulk-delete", dependencies=[Depends(rate_limit("file_bulk_delete", 30, 60))])
async def bulk_delete_files(
    payload: BulkDeleteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete multiple files by ID, including disk cleanup."""
    str_ids = [str(i) for i in payload.ids]
    # Fetch files to delete from disk
    result = await db.execute(
        select(StoredFile).where(StoredFile.id.in_(str_ids), StoredFile.user_id == user.id)
    )
    files = result.scalars().all()
    deleted_count = 0
    for f in files:
        if f.storage_path:
            try:
                _safe_storage_path(f.storage_path).unlink(missing_ok=True)
            except HTTPException:
                logger.warning("Refusing to delete out-of-root storage_path: %s", f.storage_path)
            except Exception as e:
                logger.warning("Failed to delete file from disk %s: %s", f.storage_path, e)
        await db.delete(f)
        deleted_count += 1
    await db.commit()
    return {"deleted": deleted_count}


@router.get("/{file_id}")
async def get_file_metadata(
    file_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stored_file = await _get_file(file_id, user.id, db)
    return _file_out(stored_file)


@router.get("/{file_id}/download")
async def download_file(
    file_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Serve the actual file."""
    stored_file = await _get_file(file_id, user.id, db)
    path = _safe_storage_path(stored_file.storage_path)
    if not path.exists():
        raise HTTPException(404, "File not found on disk")
    return FileResponse(
        str(path),
        filename=stored_file.original_name,
        media_type=stored_file.mime_type,
    )


# ── Update metadata ──

@router.put("/{file_id}")
async def update_file(
    file_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stored_file = await _get_file(file_id, user.id, db)
    if "filename" in req:
        name = (req["filename"] or "").strip()
        if not name:
            raise HTTPException(400, "Filename is required")
        if len(name) > MAX_FILENAME_LENGTH:
            raise HTTPException(400, f"Filename must be under {MAX_FILENAME_LENGTH} characters")
        stored_file.original_name = name
    if "folder" in req:
        folder_val = (req["folder"] or "").strip() or "/"
        if len(folder_val) > MAX_FOLDER_PATH_LENGTH:
            raise HTTPException(400, f"Folder path must be under {MAX_FOLDER_PATH_LENGTH} characters")
        stored_file.folder = folder_val
    if "tags" in req:
        tag_list = req["tags"] if isinstance(req["tags"], list) else []
        if len(tag_list) > MAX_TAGS:
            raise HTTPException(400, f"Max {MAX_TAGS} tags per file")
        for tag in tag_list:
            if not isinstance(tag, str) or len(tag) > MAX_TAG_LENGTH:
                raise HTTPException(400, f"Each tag must be a string under {MAX_TAG_LENGTH} characters")
        stored_file.tags = tag_list
    if "description" in req:
        desc = (req["description"] or "").strip()
        if len(desc) > MAX_DESCRIPTION_LENGTH:
            raise HTTPException(400, f"Description must be under {MAX_DESCRIPTION_LENGTH} characters")
        stored_file.description = desc
    await db.commit()
    await db.refresh(stored_file)
    return _file_out(stored_file)


# ── Delete ──

@router.delete("/{file_id}")
async def delete_file(
    file_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stored_file = await _get_file(file_id, user.id, db)
    # Delete from disk (non-fatal — still remove DB record). Validate the
    # path resolves inside DATA_DIR so a tampered row can't trick us into
    # unlinking something outside our storage root.
    try:
        path = _safe_storage_path(stored_file.storage_path)
        if path.exists():
            path.unlink()
    except HTTPException:
        logger.warning("Refusing to delete out-of-root storage_path: %s", stored_file.storage_path)
    except Exception as e:
        logger.warning("Failed to delete file from disk %s: %s", stored_file.storage_path, e)
    # Delete from DB
    await db.delete(stored_file)
    await db.commit()
    return {"ok": True}


# ── Public files ──

@router.post("/{file_id}/publish")
async def publish_file(
    file_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Make a file publicly accessible."""
    stored_file = await _get_file(file_id, user.id, db)
    stored_file.is_public = True
    stored_file.public_url = f"/api/files/public/{stored_file.id}"
    await db.commit()
    await db.refresh(stored_file)
    return {"is_public": True, "public_url": stored_file.public_url}


@router.get("/public/{file_id}")
async def get_public_file(
    file_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Serve a public file — no auth required, rate-limited."""
    client_ip = request.headers.get("x-forwarded-for", request.client.host if request.client else "unknown").split(",")[0].strip()
    _check_public_rate_limit(client_ip)
    result = await db.execute(
        select(StoredFile).where(StoredFile.id == file_id, StoredFile.is_public == True)
    )
    stored_file = result.scalar_one_or_none()
    if not stored_file:
        raise HTTPException(404, "File not found")
    path = _safe_storage_path(stored_file.storage_path)
    if not path.exists():
        raise HTTPException(404, "File not found on disk")
    return FileResponse(
        str(path),
        filename=stored_file.original_name,
        media_type=stored_file.mime_type,
    )


# ── Internal helpers ──

async def _get_file(file_id: str, user_id: str, db: AsyncSession) -> StoredFile:
    result = await db.execute(
        select(StoredFile).where(StoredFile.id == file_id, StoredFile.user_id == user_id)
    )
    stored_file = result.scalar_one_or_none()
    if not stored_file:
        raise HTTPException(404, "File not found")
    return stored_file


def _file_out(f: StoredFile) -> dict:
    return {
        "id": f.id,
        "user_id": f.user_id,
        "filename": f.filename,
        "original_name": f.original_name,
        "mime_type": f.mime_type,
        "file_size": f.file_size,
        "folder": f.folder,
        "description": f.description,
        "tags": f.tags,
        "is_public": f.is_public,
        "public_url": f.public_url,
        "referenced_by": f.referenced_by,
        "download_url": f"/api/files/{f.id}/download",
        "created_at": f.created_at.isoformat() if f.created_at else None,
    }
