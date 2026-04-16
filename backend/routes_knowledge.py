"""Knowledge Base routes — wiki pages, file attachments, AI context endpoint."""

import logging
import os
import re
import base64
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
from fastapi.responses import FileResponse, Response
from sqlalchemy import select, func, or_, String
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from database import get_db
from models import User, KnowledgePage, KnowledgeFile, new_id, utcnow
from auth import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/knowledge", tags=["knowledge"])

# ── Validation constants ──
MAX_TITLE_LENGTH = 300
MAX_FILE_SIZE = 25 * 1024 * 1024  # 25 MB
ALLOWED_MIME_PREFIXES = {"image/", "application/pdf", "text/", "application/json",
                          "application/msword", "application/vnd.openxmlformats",
                          "application/vnd.ms-excel", "application/zip"}

# Directory for uploaded files
FILES_DIR = Path(__file__).parent / "data" / "files"
FILES_DIR.mkdir(parents=True, exist_ok=True)


# ── Helper serializers ──

def _page_dict(p: KnowledgePage, include_children: bool = False, include_files: bool = False) -> dict:
    d = {
        "id": p.id,
        "user_id": p.user_id,
        "parent_id": p.parent_id,
        "title": p.title,
        "slug": p.slug,
        "content": p.content,
        "icon": p.icon,
        "is_published": p.is_published,
        "sort_order": p.sort_order,
        "tags": p.tags,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
    }
    if include_children and hasattr(p, "children") and p.children is not None:
        d["children"] = [_page_dict(c, include_children=True) for c in sorted(p.children, key=lambda x: x.sort_order)]
    if include_files and hasattr(p, "files") and p.files is not None:
        d["files"] = [_file_dict(f) for f in p.files]
    return d


def _file_dict(f: KnowledgeFile) -> dict:
    return {
        "id": f.id,
        "user_id": f.user_id,
        "page_id": f.page_id,
        "filename": f.filename,
        "file_size": f.file_size,
        "mime_type": f.mime_type,
        "created_at": f.created_at.isoformat() if f.created_at else None,
    }


def _slugify(text: str) -> str:
    """Generate a URL-safe slug from text."""
    slug = text.lower().strip()
    slug = re.sub(r"[^\w\s-]", "", slug)
    slug = re.sub(r"[\s_]+", "-", slug)
    slug = re.sub(r"-+", "-", slug).strip("-")
    return slug or "untitled"


# ═══════════════════════════════════════════════
#  PAGES
# ═══════════════════════════════════════════════

@router.post("/pages")
async def create_page(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    title = req.get("title", "").strip()
    if not title:
        raise HTTPException(status_code=400, detail="title is required")
    if len(title) > MAX_TITLE_LENGTH:
        raise HTTPException(status_code=400, detail=f"Title must be {MAX_TITLE_LENGTH} characters or fewer")
    tags = req.get("tags", [])
    if not isinstance(tags, list):
        raise HTTPException(status_code=400, detail="tags must be a list")
    sort_order = req.get("sort_order", 0)
    if not isinstance(sort_order, (int, float)):
        raise HTTPException(status_code=400, detail="sort_order must be a number")

    parent_id = req.get("parent_id")
    if parent_id is not None:
        parent_result = await db.execute(
            select(KnowledgePage).where(KnowledgePage.id == parent_id, KnowledgePage.user_id == user.id)
        )
        if not parent_result.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Parent page not found")

    # Generate unique slug
    base_slug = _slugify(title)
    slug = base_slug
    suffix = 1
    while True:
        existing = await db.execute(
            select(KnowledgePage).where(KnowledgePage.slug == slug)
        )
        if not existing.scalar_one_or_none():
            break
        slug = f"{base_slug}-{suffix}"
        suffix += 1

    page = KnowledgePage(
        id=new_id(),
        user_id=user.id,
        parent_id=req.get("parent_id"),
        title=title,
        slug=slug,
        content=req.get("content", ""),
        icon=req.get("icon", ""),
        is_published=req.get("is_published", False),
        sort_order=int(sort_order),
        tags=tags,
    )
    db.add(page)
    await db.commit()
    await db.refresh(page)
    return _page_dict(page)


@router.get("/pages")
async def list_pages(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    tree: bool = Query(False),
):
    """List pages. Use ?tree=true to get a nested tree structure."""
    if tree:
        # Load all pages for this user, build tree in Python
        result = await db.execute(
            select(KnowledgePage)
            .where(KnowledgePage.user_id == user.id)
            .order_by(KnowledgePage.sort_order.asc())
        )
        all_pages = result.scalars().all()

        # Build lookup and tree
        by_id = {p.id: p for p in all_pages}
        roots = []
        children_map: dict[str, list] = {}

        for p in all_pages:
            if p.parent_id and p.parent_id in by_id:
                children_map.setdefault(p.parent_id, []).append(p)
            else:
                roots.append(p)

        def _build_tree(page: KnowledgePage) -> dict:
            d = _page_dict(page)
            kids = children_map.get(page.id, [])
            d["children"] = [_build_tree(c) for c in sorted(kids, key=lambda x: x.sort_order)]
            return d

        return [_build_tree(r) for r in sorted(roots, key=lambda x: x.sort_order)]
    else:
        # Flat list
        result = await db.execute(
            select(KnowledgePage)
            .where(KnowledgePage.user_id == user.id)
            .order_by(KnowledgePage.sort_order.asc(), KnowledgePage.created_at.desc())
        )
        pages = result.scalars().all()
        return [_page_dict(p) for p in pages]


@router.get("/pages/search")
async def search_pages(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    q: str = Query("", min_length=1),
    limit: int = Query(20, ge=1, le=100),
):
    """Full-text search across all pages (title + content)."""
    pattern = f"%{q}%"
    result = await db.execute(
        select(KnowledgePage)
        .where(
            KnowledgePage.user_id == user.id,
            or_(
                KnowledgePage.title.ilike(pattern),
                KnowledgePage.content.ilike(pattern),
            ),
        )
        .order_by(KnowledgePage.updated_at.desc())
        .limit(limit)
    )
    pages = result.scalars().all()
    return [_page_dict(p) for p in pages]


# ── Bulk delete knowledge pages (must be before /pages/{page_id}) ──
@router.post("/pages/bulk-delete")
async def bulk_delete_pages(
    payload: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ids = payload.get("ids")
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(400, "ids must be a non-empty list")
    if len(ids) > 100:
        raise HTTPException(400, "Maximum 100 pages per bulk delete")
    if not all(isinstance(i, str) for i in ids):
        raise HTTPException(400, "All ids must be strings")

    result = await db.execute(
        select(KnowledgePage)
        .where(KnowledgePage.id.in_(ids), KnowledgePage.user_id == user.id)
    )
    pages = result.scalars().all()
    deleted = []
    for page in pages:
        # Delete associated files from disk and DB
        files_result = await db.execute(
            select(KnowledgeFile).where(KnowledgeFile.page_id == page.id)
        )
        for f in files_result.scalars().all():
            file_path = Path(f.file_path) if f.file_path else None
            if file_path and file_path.exists():
                file_path.unlink()
            await db.delete(f)
        await db.delete(page)
        deleted.append(page.id)
    await db.commit()
    logger.info("User %s bulk-deleted %d knowledge pages", user.id, len(deleted))
    return {"deleted": deleted, "count": len(deleted)}


@router.get("/pages/{page_id}")
async def get_page(
    page_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(KnowledgePage)
        .options(selectinload(KnowledgePage.children), selectinload(KnowledgePage.files))
        .where(KnowledgePage.id == page_id, KnowledgePage.user_id == user.id)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Page not found")
    return _page_dict(page, include_children=True, include_files=True)


@router.put("/pages/{page_id}")
async def update_page(
    page_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(KnowledgePage).where(KnowledgePage.id == page_id, KnowledgePage.user_id == user.id)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Page not found")

    if "title" in req:
        t = (req["title"] or "").strip()
        if not t:
            raise HTTPException(status_code=400, detail="Title cannot be empty")
        if len(t) > MAX_TITLE_LENGTH:
            raise HTTPException(status_code=400, detail=f"Title must be {MAX_TITLE_LENGTH} characters or fewer")
    if "tags" in req and not isinstance(req["tags"], list):
        raise HTTPException(status_code=400, detail="tags must be a list")
    if "sort_order" in req and not isinstance(req["sort_order"], (int, float)):
        raise HTTPException(status_code=400, detail="sort_order must be a number")
    if "parent_id" in req:
        new_parent = req["parent_id"]
        if new_parent == page_id:
            raise HTTPException(status_code=400, detail="A page cannot be its own parent")
        if new_parent is not None:
            parent_result = await db.execute(
                select(KnowledgePage).where(KnowledgePage.id == new_parent, KnowledgePage.user_id == user.id)
            )
            if not parent_result.scalar_one_or_none():
                raise HTTPException(status_code=400, detail="Parent page not found")

    updatable = ["title", "content", "icon", "is_published", "sort_order", "tags", "parent_id"]
    for field in updatable:
        if field in req:
            setattr(page, field, req[field])

    # Update slug if title changed
    if "title" in req and req["title"]:
        base_slug = _slugify(req["title"])
        slug = base_slug
        suffix = 1
        while True:
            existing = await db.execute(
                select(KnowledgePage).where(
                    KnowledgePage.slug == slug, KnowledgePage.id != page_id
                )
            )
            if not existing.scalar_one_or_none():
                break
            slug = f"{base_slug}-{suffix}"
            suffix += 1
        page.slug = slug

    page.updated_at = utcnow()
    await db.commit()
    await db.refresh(page)
    return _page_dict(page)


@router.delete("/pages/{page_id}")
async def delete_page(
    page_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete page and all its children (cascade)."""
    result = await db.execute(
        select(KnowledgePage)
        .options(selectinload(KnowledgePage.files))
        .where(KnowledgePage.id == page_id, KnowledgePage.user_id == user.id)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Page not found")

    # Clean up files on disk
    if page.files:
        for f in page.files:
            file_on_disk = Path(f.file_path)
            if file_on_disk.exists():
                file_on_disk.unlink(missing_ok=True)

    await db.delete(page)
    await db.commit()
    return {"ok": True}


@router.post("/pages/{page_id}/duplicate")
async def duplicate_page(
    page_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Duplicate a knowledge page with all fields (files are not copied)."""
    result = await db.execute(
        select(KnowledgePage).where(KnowledgePage.id == page_id, KnowledgePage.user_id == user.id)
    )
    original = result.scalar_one_or_none()
    if not original:
        raise HTTPException(status_code=404, detail="Page not found")

    base_slug = _slugify(f"{original.title} copy")
    slug = base_slug
    suffix = 1
    while True:
        existing = await db.execute(select(KnowledgePage).where(KnowledgePage.slug == slug))
        if not existing.scalar_one_or_none():
            break
        slug = f"{base_slug}-{suffix}"
        suffix += 1

    new_page = KnowledgePage(
        id=new_id(),
        user_id=user.id,
        parent_id=original.parent_id,
        title=f"{original.title} (Copy)",
        slug=slug,
        content=original.content,
        icon=original.icon,
        is_published=False,
        sort_order=original.sort_order,
        tags=original.tags or [],
    )
    db.add(new_page)
    await db.commit()
    await db.refresh(new_page)
    return _page_dict(new_page)


@router.put("/pages/{page_id}/reorder")
async def reorder_page(
    page_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update sort_order for a page."""
    result = await db.execute(
        select(KnowledgePage).where(KnowledgePage.id == page_id, KnowledgePage.user_id == user.id)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Page not found")

    if "sort_order" in req:
        if not isinstance(req["sort_order"], (int, float)):
            raise HTTPException(status_code=400, detail="sort_order must be a number")
        page.sort_order = int(req["sort_order"])
    if "parent_id" in req:
        new_parent = req["parent_id"]
        if new_parent == page_id:
            raise HTTPException(status_code=400, detail="A page cannot be its own parent")
        if new_parent is not None:
            parent_result = await db.execute(
                select(KnowledgePage).where(KnowledgePage.id == new_parent, KnowledgePage.user_id == user.id)
            )
            if not parent_result.scalar_one_or_none():
                raise HTTPException(status_code=400, detail="Parent page not found")
        page.parent_id = new_parent
    page.updated_at = utcnow()
    await db.commit()
    await db.refresh(page)
    return _page_dict(page)


# ═══════════════════════════════════════════════
#  FILES
# ═══════════════════════════════════════════════

@router.post("/pages/{page_id}/files")
async def upload_file(
    page_id: str,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Upload a file attachment to a knowledge page."""
    # Verify page exists and belongs to user
    result = await db.execute(
        select(KnowledgePage).where(KnowledgePage.id == page_id, KnowledgePage.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Page not found")

    # Validate MIME type
    mime = file.content_type or "application/octet-stream"
    if not any(mime.startswith(prefix) for prefix in ALLOWED_MIME_PREFIXES):
        raise HTTPException(status_code=400, detail=f"File type '{mime}' is not allowed. Supported: images, PDFs, text, JSON, Office documents, ZIP.")

    # Read file content
    content = await file.read()
    file_size = len(content)

    if file_size > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail=f"File too large. Maximum size is {MAX_FILE_SIZE // (1024 * 1024)} MB.")
    if file_size == 0:
        raise HTTPException(status_code=400, detail="File is empty")

    # Save to disk
    file_id = new_id()
    safe_filename = re.sub(r"[^\w.\-]", "_", file.filename or "upload")
    file_path = FILES_DIR / f"{file_id}_{safe_filename}"
    file_path.write_bytes(content)

    record = KnowledgeFile(
        id=file_id,
        user_id=user.id,
        page_id=page_id,
        filename=file.filename or "upload",
        file_path=str(file_path),
        file_size=file_size,
        mime_type=file.content_type or "application/octet-stream",
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)
    return _file_dict(record)


@router.get("/files/{file_id}")
async def download_file(
    file_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Download a knowledge base file."""
    result = await db.execute(
        select(KnowledgeFile).where(KnowledgeFile.id == file_id, KnowledgeFile.user_id == user.id)
    )
    record = result.scalar_one_or_none()
    if not record:
        raise HTTPException(status_code=404, detail="File not found")

    file_path = Path(record.file_path)
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="File missing from disk")

    return FileResponse(
        str(file_path),
        filename=record.filename,
        media_type=record.mime_type,
    )


@router.delete("/files/{file_id}")
async def delete_file(
    file_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(KnowledgeFile).where(KnowledgeFile.id == file_id, KnowledgeFile.user_id == user.id)
    )
    record = result.scalar_one_or_none()
    if not record:
        raise HTTPException(status_code=404, detail="File not found")

    # Remove from disk
    file_path = Path(record.file_path)
    if file_path.exists():
        file_path.unlink(missing_ok=True)

    await db.delete(record)
    await db.commit()
    return {"ok": True}


# ═══════════════════════════════════════════════
#  AI INTEGRATION
# ═══════════════════════════════════════════════

@router.get("/context")
async def knowledge_context(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    tags: str | None = Query(None),
):
    """Return all published pages as concatenated text for agent/chatbot prompt injection.

    Accept ?tags=tag1,tag2 to filter by tags.
    """
    q = select(KnowledgePage).where(
        KnowledgePage.user_id == user.id,
        KnowledgePage.is_published == True,
    )

    if tags:
        for tag in tags.split(","):
            tag = tag.strip()
            if tag:
                q = q.where(KnowledgePage.tags.cast(String).contains(tag))

    q = q.order_by(KnowledgePage.sort_order.asc())
    result = await db.execute(q)
    pages = result.scalars().all()

    # Concatenate: each page as a section
    sections = []
    for p in pages:
        header = f"# {p.title}"
        if p.tags:
            header += f"  (tags: {', '.join(p.tags) if isinstance(p.tags, list) else str(p.tags)})"
        sections.append(f"{header}\n\n{p.content}")

    return {
        "text": "\n\n---\n\n".join(sections),
        "page_count": len(pages),
    }
