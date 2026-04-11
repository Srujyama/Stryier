"""Marketplace module — browse, sell, and install workflows/agents/chatbots."""

import json
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func, or_, and_, desc
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import (
    User, MarketplaceListing, MarketplaceReview, MarketplaceInstall,
    Workflow, Agent, Chatbot, new_id, utcnow,
)
from auth import get_current_user, get_optional_user

router = APIRouter(prefix="/api/marketplace", tags=["marketplace"])


# ────────────────────────────────────────────────────────
#  Serialization helpers
# ────────────────────────────────────────────────────────

def _serialize_listing(listing: MarketplaceListing, include_reviews: bool = False) -> dict:
    data = {
        "id": listing.id,
        "user_id": listing.user_id,
        "resource_type": listing.resource_type,
        "resource_id": listing.resource_id,
        "name": listing.name,
        "description": listing.description,
        "long_description": listing.long_description,
        "icon": listing.icon,
        "category": listing.category,
        "tags": listing.tags,
        "pricing_type": listing.pricing_type,
        "price_cents": listing.price_cents,
        "currency": listing.currency,
        "screenshots": listing.screenshots,
        "demo_url": listing.demo_url,
        "documentation": listing.documentation,
        "version": listing.version,
        "status": listing.status,
        "download_count": listing.download_count,
        "rating_avg": listing.rating_avg,
        "rating_count": listing.rating_count,
        "is_featured": listing.is_featured,
        "published_at": listing.published_at.isoformat() if listing.published_at else None,
        "created_at": listing.created_at.isoformat() if listing.created_at else None,
        "updated_at": listing.updated_at.isoformat() if listing.updated_at else None,
    }
    return data


def _serialize_review(review: MarketplaceReview) -> dict:
    return {
        "id": review.id,
        "listing_id": review.listing_id,
        "user_id": review.user_id,
        "rating": review.rating,
        "title": review.title,
        "body": review.body,
        "created_at": review.created_at.isoformat() if review.created_at else None,
    }


def _serialize_install(install: MarketplaceInstall) -> dict:
    return {
        "id": install.id,
        "listing_id": install.listing_id,
        "user_id": install.user_id,
        "installed_resource_id": install.installed_resource_id,
        "price_paid_cents": install.price_paid_cents,
        "status": install.status,
        "installed_at": install.installed_at.isoformat() if install.installed_at else None,
        "uninstalled_at": install.uninstalled_at.isoformat() if install.uninstalled_at else None,
    }


# ────────────────────────────────────────────────────────
#  Browse (public-ish, auth optional)
# ────────────────────────────────────────────────────────

@router.get("/listings")
async def browse_listings(
    db: AsyncSession = Depends(get_db),
    category: str | None = Query(None),
    resource_type: str | None = Query(None),
    pricing_type: str | None = Query(None),
    tags: str | None = Query(None),  # comma-separated
    search: str | None = Query(None),
    sort: str = Query("popular"),  # popular, newest, highest_rated
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
):
    """Browse published marketplace listings."""
    q = select(MarketplaceListing).where(MarketplaceListing.status == "published")

    if category:
        q = q.where(MarketplaceListing.category == category)
    if resource_type:
        q = q.where(MarketplaceListing.resource_type == resource_type)
    if pricing_type:
        q = q.where(MarketplaceListing.pricing_type == pricing_type)
    if search:
        pattern = f"%{search}%"
        q = q.where(
            or_(
                MarketplaceListing.name.ilike(pattern),
                MarketplaceListing.description.ilike(pattern),
                MarketplaceListing.long_description.ilike(pattern),
            )
        )

    if sort == "newest":
        q = q.order_by(MarketplaceListing.published_at.desc())
    elif sort == "highest_rated":
        q = q.order_by(MarketplaceListing.rating_avg.desc(), MarketplaceListing.rating_count.desc())
    else:  # popular
        q = q.order_by(MarketplaceListing.download_count.desc())

    q = q.offset(offset).limit(limit)
    result = await db.execute(q)
    listings = result.scalars().all()

    # If tags filter, do in-app filtering (JSON column)
    if tags:
        tag_list = [t.strip().lower() for t in tags.split(",")]
        listings = [
            l for l in listings
            if any(t.lower() in [x.lower() for x in (l.tags or [])] for t in tag_list)
        ]

    return [_serialize_listing(l) for l in listings]


@router.get("/listings/featured")
async def featured_listings(
    db: AsyncSession = Depends(get_db),
    limit: int = Query(10, ge=1, le=50),
):
    """Get featured marketplace listings."""
    result = await db.execute(
        select(MarketplaceListing).where(
            MarketplaceListing.status == "published",
            MarketplaceListing.is_featured == True,
        ).order_by(MarketplaceListing.download_count.desc()).limit(limit)
    )
    listings = result.scalars().all()
    return [_serialize_listing(l) for l in listings]


@router.get("/listings/{listing_id}")
async def get_listing(
    listing_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Get listing details with reviews."""
    result = await db.execute(
        select(MarketplaceListing).where(MarketplaceListing.id == listing_id)
    )
    listing = result.scalar_one_or_none()
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")

    # Only allow viewing published or own listings
    if listing.status != "published":
        raise HTTPException(status_code=404, detail="Listing not found")

    data = _serialize_listing(listing)

    # Get reviews
    reviews_result = await db.execute(
        select(MarketplaceReview).where(
            MarketplaceReview.listing_id == listing_id
        ).order_by(MarketplaceReview.created_at.desc()).limit(20)
    )
    reviews = reviews_result.scalars().all()
    data["reviews"] = [_serialize_review(r) for r in reviews]

    # Get install count
    install_count_result = await db.execute(
        select(func.count()).select_from(MarketplaceInstall).where(
            MarketplaceInstall.listing_id == listing_id,
            MarketplaceInstall.status == "active",
        )
    )
    data["active_installs"] = install_count_result.scalar() or 0

    return data


@router.get("/listings/{listing_id}/reviews")
async def list_listing_reviews(
    listing_id: str,
    db: AsyncSession = Depends(get_db),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
):
    """Get reviews for a listing."""
    # Verify listing exists
    listing_result = await db.execute(
        select(MarketplaceListing).where(MarketplaceListing.id == listing_id)
    )
    if not listing_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Listing not found")

    result = await db.execute(
        select(MarketplaceReview).where(
            MarketplaceReview.listing_id == listing_id
        ).order_by(MarketplaceReview.created_at.desc()).offset(offset).limit(limit)
    )
    reviews = result.scalars().all()
    return [_serialize_review(r) for r in reviews]


# ────────────────────────────────────────────────────────
#  Seller: create / update / publish / archive listings
# ────────────────────────────────────────────────────────

@router.post("/listings")
async def create_listing(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a marketplace listing for an existing workflow/agent/chatbot."""
    resource_type = req.get("resource_type", "")
    resource_id = req.get("resource_id", "")
    name = req.get("name", "").strip()

    if resource_type not in ("workflow", "agent", "chatbot"):
        raise HTTPException(status_code=400, detail="resource_type must be workflow, agent, or chatbot")
    if not resource_id:
        raise HTTPException(status_code=400, detail="resource_id is required")
    if not name:
        raise HTTPException(status_code=400, detail="name is required")

    # Verify the resource exists and belongs to the user
    if resource_type == "workflow":
        res = await db.execute(select(Workflow).where(Workflow.id == resource_id, Workflow.user_id == user.id))
    elif resource_type == "agent":
        res = await db.execute(select(Agent).where(Agent.id == resource_id, Agent.user_id == user.id))
    else:
        res = await db.execute(select(Chatbot).where(Chatbot.id == resource_id, Chatbot.user_id == user.id))

    resource = res.scalar_one_or_none()
    if not resource:
        raise HTTPException(status_code=404, detail=f"{resource_type.title()} not found or does not belong to you")

    # Check for duplicate listing of same resource
    dup_result = await db.execute(
        select(MarketplaceListing).where(
            MarketplaceListing.user_id == user.id,
            MarketplaceListing.resource_type == resource_type,
            MarketplaceListing.resource_id == resource_id,
            MarketplaceListing.status != "archived",
        )
    )
    if dup_result.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="A listing already exists for this resource")

    listing = MarketplaceListing(
        user_id=user.id,
        resource_type=resource_type,
        resource_id=resource_id,
        name=name,
        description=req.get("description", ""),
        long_description=req.get("long_description", ""),
        icon=req.get("icon", ""),
        category=req.get("category", "operations"),
        tags=req.get("tags", []),
        pricing_type=req.get("pricing_type", "free"),
        price_cents=req.get("price_cents", 0),
        currency=req.get("currency", "USD"),
        screenshots=req.get("screenshots", []),
        demo_url=req.get("demo_url", ""),
        documentation=req.get("documentation", ""),
        version=req.get("version", "1.0.0"),
    )
    db.add(listing)
    await db.commit()
    await db.refresh(listing)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="created", resource_type="marketplace_listing", resource_id=listing.id, resource_name=listing.name)
        await db.commit()
    except Exception:
        pass

    return _serialize_listing(listing)


@router.put("/listings/{listing_id}")
async def update_listing(
    listing_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(MarketplaceListing).where(
            MarketplaceListing.id == listing_id,
            MarketplaceListing.user_id == user.id,
        )
    )
    listing = result.scalar_one_or_none()
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")

    allowed = {
        "name", "description", "long_description", "icon", "category", "tags",
        "pricing_type", "price_cents", "currency", "screenshots", "demo_url",
        "documentation", "version",
    }
    for key, value in req.items():
        if key in allowed:
            setattr(listing, key, value)

    await db.commit()
    await db.refresh(listing)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="updated", resource_type="marketplace_listing", resource_id=listing.id, resource_name=listing.name)
        await db.commit()
    except Exception:
        pass

    return _serialize_listing(listing)


@router.post("/listings/{listing_id}/publish")
async def publish_listing(
    listing_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Submit listing for review (auto-approve for now)."""
    result = await db.execute(
        select(MarketplaceListing).where(
            MarketplaceListing.id == listing_id,
            MarketplaceListing.user_id == user.id,
        )
    )
    listing = result.scalar_one_or_none()
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")

    if listing.status == "published":
        raise HTTPException(status_code=400, detail="Listing is already published")

    # Auto-approve for now
    listing.status = "published"
    listing.published_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(listing)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="published", resource_type="marketplace_listing", resource_id=listing.id, resource_name=listing.name)
        await db.commit()
    except Exception:
        pass

    return _serialize_listing(listing)


@router.delete("/listings/{listing_id}")
async def archive_listing(
    listing_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Archive a listing (soft delete)."""
    result = await db.execute(
        select(MarketplaceListing).where(
            MarketplaceListing.id == listing_id,
            MarketplaceListing.user_id == user.id,
        )
    )
    listing = result.scalar_one_or_none()
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")

    listing.status = "archived"
    await db.commit()
    await db.refresh(listing)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="archived", resource_type="marketplace_listing", resource_id=listing.id, resource_name=listing.name)
        await db.commit()
    except Exception:
        pass

    return {"message": "Listing archived"}


# ────────────────────────────────────────────────────────
#  Buyer: install, uninstall, review
# ────────────────────────────────────────────────────────

@router.post("/listings/{listing_id}/install")
async def install_listing(
    listing_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Clone the resource into user's account and create an install record."""
    result = await db.execute(
        select(MarketplaceListing).where(
            MarketplaceListing.id == listing_id,
            MarketplaceListing.status == "published",
        )
    )
    listing = result.scalar_one_or_none()
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found or not published")

    # Check if already installed
    existing = await db.execute(
        select(MarketplaceInstall).where(
            MarketplaceInstall.listing_id == listing_id,
            MarketplaceInstall.user_id == user.id,
            MarketplaceInstall.status == "active",
        )
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Already installed")

    # Clone the resource
    cloned_id = ""
    try:
        if listing.resource_type == "workflow":
            orig_result = await db.execute(select(Workflow).where(Workflow.id == listing.resource_id))
            orig = orig_result.scalar_one_or_none()
            if orig:
                clone = Workflow(
                    id=new_id(),
                    user_id=user.id,
                    name=f"{listing.name} (from Marketplace)",
                    description=orig.description,
                    canvas_data=orig.canvas_data,
                    budget_limit_per_run=orig.budget_limit_per_run,
                    daily_budget=orig.daily_budget,
                    monthly_budget=orig.monthly_budget,
                    trigger_type=orig.trigger_type,
                    status="draft",
                )
                db.add(clone)
                await db.flush()
                cloned_id = clone.id

        elif listing.resource_type == "agent":
            orig_result = await db.execute(select(Agent).where(Agent.id == listing.resource_id))
            orig = orig_result.scalar_one_or_none()
            if orig:
                clone = Agent(
                    id=new_id(),
                    user_id=user.id,
                    name=f"{listing.name} (from Marketplace)",
                    goal=orig.goal,
                    instructions=orig.instructions,
                    model=orig.model,
                    allowed_integrations=orig.allowed_integrations,
                    allowed_actions=orig.allowed_actions,
                    max_actions_per_run=orig.max_actions_per_run,
                    max_cost_per_run=orig.max_cost_per_run,
                )
                db.add(clone)
                await db.flush()
                cloned_id = clone.id

        elif listing.resource_type == "chatbot":
            orig_result = await db.execute(select(Chatbot).where(Chatbot.id == listing.resource_id))
            orig = orig_result.scalar_one_or_none()
            if orig:
                clone = Chatbot(
                    id=new_id(),
                    user_id=user.id,
                    name=f"{listing.name} (from Marketplace)",
                    instructions=orig.instructions,
                    model=orig.model,
                    welcome_message=orig.welcome_message,
                    placeholder_text=orig.placeholder_text,
                    primary_color=orig.primary_color,
                    position=orig.position,
                    knowledge_text=orig.knowledge_text,
                    knowledge_urls=orig.knowledge_urls,
                    max_tokens=orig.max_tokens,
                    temperature=orig.temperature,
                )
                db.add(clone)
                await db.flush()
                cloned_id = clone.id

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to clone resource: {str(e)}")

    if not cloned_id:
        raise HTTPException(status_code=500, detail="Source resource no longer exists")

    # Create install record
    install = MarketplaceInstall(
        listing_id=listing_id,
        user_id=user.id,
        installed_resource_id=cloned_id,
        price_paid_cents=listing.price_cents if listing.pricing_type != "free" else 0,
    )
    db.add(install)

    # Increment download count
    listing.download_count = (listing.download_count or 0) + 1
    await db.commit()
    await db.refresh(install)

    return _serialize_install(install)


@router.get("/installed")
async def list_installed(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List user's installed marketplace items."""
    result = await db.execute(
        select(MarketplaceInstall).where(
            MarketplaceInstall.user_id == user.id,
        ).order_by(MarketplaceInstall.installed_at.desc())
    )
    installs = result.scalars().all()

    out = []
    for inst in installs:
        data = _serialize_install(inst)
        # Include listing info
        listing_result = await db.execute(
            select(MarketplaceListing).where(MarketplaceListing.id == inst.listing_id)
        )
        listing = listing_result.scalar_one_or_none()
        if listing:
            data["listing"] = {
                "id": listing.id,
                "name": listing.name,
                "icon": listing.icon,
                "resource_type": listing.resource_type,
                "category": listing.category,
            }
        out.append(data)
    return out


@router.post("/listings/{listing_id}/reviews")
async def create_review(
    listing_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Leave a review (must have installed the listing)."""
    # Verify the listing exists
    listing_result = await db.execute(
        select(MarketplaceListing).where(MarketplaceListing.id == listing_id)
    )
    listing = listing_result.scalar_one_or_none()
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")

    # Verify user has installed it
    install_result = await db.execute(
        select(MarketplaceInstall).where(
            MarketplaceInstall.listing_id == listing_id,
            MarketplaceInstall.user_id == user.id,
        )
    )
    if not install_result.scalar_one_or_none():
        raise HTTPException(status_code=403, detail="You must install this item before reviewing it")

    # Check for existing review
    existing_review = await db.execute(
        select(MarketplaceReview).where(
            MarketplaceReview.listing_id == listing_id,
            MarketplaceReview.user_id == user.id,
        )
    )
    if existing_review.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="You have already reviewed this listing")

    rating = req.get("rating")
    if not rating or not isinstance(rating, int) or rating < 1 or rating > 5:
        raise HTTPException(status_code=400, detail="Rating must be an integer 1-5")

    review = MarketplaceReview(
        listing_id=listing_id,
        user_id=user.id,
        rating=rating,
        title=req.get("title", ""),
        body=req.get("body", ""),
    )
    db.add(review)

    # Update listing rating stats
    all_reviews_result = await db.execute(
        select(MarketplaceReview.rating).where(MarketplaceReview.listing_id == listing_id)
    )
    all_ratings = [r[0] for r in all_reviews_result.all()]
    all_ratings.append(rating)
    listing.rating_count = len(all_ratings)
    listing.rating_avg = round(sum(all_ratings) / len(all_ratings), 2)

    await db.commit()
    await db.refresh(review)
    return _serialize_review(review)


@router.delete("/installed/{install_id}")
async def uninstall(
    install_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Uninstall a marketplace item."""
    result = await db.execute(
        select(MarketplaceInstall).where(
            MarketplaceInstall.id == install_id,
            MarketplaceInstall.user_id == user.id,
        )
    )
    install = result.scalar_one_or_none()
    if not install:
        raise HTTPException(status_code=404, detail="Install not found")

    install.status = "uninstalled"
    install.uninstalled_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(install)
    return _serialize_install(install)


# ────────────────────────────────────────────────────────
#  Stats: seller analytics
# ────────────────────────────────────────────────────────

@router.get("/my-listings")
async def my_listings(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List seller's own listings with stats."""
    result = await db.execute(
        select(MarketplaceListing).where(
            MarketplaceListing.user_id == user.id,
        ).order_by(MarketplaceListing.updated_at.desc())
    )
    listings = result.scalars().all()

    out = []
    for listing in listings:
        data = _serialize_listing(listing)

        # Install count
        install_count_result = await db.execute(
            select(func.count()).select_from(MarketplaceInstall).where(
                MarketplaceInstall.listing_id == listing.id,
                MarketplaceInstall.status == "active",
            )
        )
        data["active_installs"] = install_count_result.scalar() or 0

        # Revenue
        revenue_result = await db.execute(
            select(func.sum(MarketplaceInstall.price_paid_cents)).where(
                MarketplaceInstall.listing_id == listing.id,
            )
        )
        data["total_revenue_cents"] = revenue_result.scalar() or 0

        out.append(data)
    return out


@router.get("/my-listings/{listing_id}/stats")
async def listing_stats(
    listing_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Detailed stats for a seller's listing."""
    result = await db.execute(
        select(MarketplaceListing).where(
            MarketplaceListing.id == listing_id,
            MarketplaceListing.user_id == user.id,
        )
    )
    listing = result.scalar_one_or_none()
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")

    # Install count
    install_count_result = await db.execute(
        select(func.count()).select_from(MarketplaceInstall).where(
            MarketplaceInstall.listing_id == listing_id,
            MarketplaceInstall.status == "active",
        )
    )
    active_installs = install_count_result.scalar() or 0

    # Total installs (including uninstalled)
    total_installs_result = await db.execute(
        select(func.count()).select_from(MarketplaceInstall).where(
            MarketplaceInstall.listing_id == listing_id,
        )
    )
    total_installs = total_installs_result.scalar() or 0

    # Revenue
    revenue_result = await db.execute(
        select(func.sum(MarketplaceInstall.price_paid_cents)).where(
            MarketplaceInstall.listing_id == listing_id,
        )
    )
    total_revenue = revenue_result.scalar() or 0

    # Reviews
    reviews_result = await db.execute(
        select(MarketplaceReview).where(
            MarketplaceReview.listing_id == listing_id
        ).order_by(MarketplaceReview.created_at.desc()).limit(10)
    )
    recent_reviews = reviews_result.scalars().all()

    return {
        "listing": _serialize_listing(listing),
        "stats": {
            "download_count": listing.download_count,
            "active_installs": active_installs,
            "total_installs": total_installs,
            "total_revenue_cents": total_revenue,
            "rating_avg": listing.rating_avg,
            "rating_count": listing.rating_count,
        },
        "recent_reviews": [_serialize_review(r) for r in recent_reviews],
    }
