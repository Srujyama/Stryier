"""File Storage — upload, manage, and serve user files."""

import os
import shutil
import uuid
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
from fastapi.responses import FileResponse
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, StoredFile, new_id
from auth import get_current_user

router = APIRouter(prefix="/api/files", tags=["files"])

# Base storage directory — /data/files in Docker, ./data/files locally
DATA_DIR = Path(os.environ.get("FILE_STORAGE_PATH", "/data/files"))

MAX_FILE_SIZE = 100 * 1024 * 1024  # 100 MB


def _ensure_user_dir(user_id: str) -> Path:
    """Create and return the user's storage directory."""
    user_dir = DATA_DIR / user_id
    user_dir.mkdir(parents=True, exist_ok=True)
    return user_dir


# ── Upload ──

@router.post("/upload")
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

    # Read file content
    content = await file.read()
    file_size = len(content)
    if file_size > MAX_FILE_SIZE:
        raise HTTPException(413, f"File too large. Max size is {MAX_FILE_SIZE // (1024*1024)} MB")
    if file_size == 0:
        raise HTTPException(400, "Empty file")

    # Generate storage path
    ext = Path(file.filename).suffix.lower()
    stored_name = f"{uuid.uuid4()}{ext}"
    user_dir = _ensure_user_dir(user.id)
    storage_path = user_dir / stored_name

    # Write to disk
    with open(storage_path, "wb") as f:
        f.write(content)

    # Parse tags
    tag_list = [t.strip() for t in tags.split(",") if t.strip()] if tags else []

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
    q = select(StoredFile).where(StoredFile.user_id == user.id)
    if folder:
        q = q.where(StoredFile.folder == folder)
    if mime_type:
        q = q.where(StoredFile.mime_type.ilike(f"{mime_type}%"))
    if search:
        q = q.where(
            StoredFile.original_name.ilike(f"%{search}%")
            | StoredFile.description.ilike(f"%{search}%")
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
    row = result.one()
    total_bytes = row[0] or 0
    total_files = row[1] or 0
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
    path = Path(stored_file.storage_path)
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
        stored_file.original_name = req["filename"]
    if "folder" in req:
        stored_file.folder = req["folder"]
    if "tags" in req:
        stored_file.tags = req["tags"] if isinstance(req["tags"], list) else []
    if "description" in req:
        stored_file.description = req["description"]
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
    # Delete from disk
    path = Path(stored_file.storage_path)
    if path.exists():
        path.unlink()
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
    db: AsyncSession = Depends(get_db),
):
    """Serve a public file — no auth required."""
    result = await db.execute(
        select(StoredFile).where(StoredFile.id == file_id, StoredFile.is_public == True)
    )
    stored_file = result.scalar_one_or_none()
    if not stored_file:
        raise HTTPException(404, "File not found")
    path = Path(stored_file.storage_path)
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
