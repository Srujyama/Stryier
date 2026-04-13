"""Team management routes — CRUD for teams and team members."""

import logging
from fastapi import APIRouter, Depends, HTTPException, Request

logger = logging.getLogger(__name__)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Team, TeamMember, new_id
from auth import get_current_user
from schemas import TeamMemberOut, TeamInvite
from audit_helpers import audit_log

router = APIRouter(prefix="/api/teams", tags=["teams"])

# ── Validation constants ──
import re
MAX_TEAM_NAME_LENGTH = 200
MAX_EMAIL_LENGTH = 320
MAX_MEMBERS_PER_TEAM = 50
VALID_ROLES = {"admin", "editor", "viewer"}
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@router.get("")
async def get_my_team(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get or create the user's team."""
    result = await db.execute(
        select(Team).where(Team.owner_id == user.id)
    )
    team = result.scalar_one_or_none()

    if not team:
        # Auto-create a personal team
        display = (user.name or user.email or "User")[:MAX_TEAM_NAME_LENGTH - 12]
        team = Team(id=new_id(), name=f"{display}'s Workspace", owner_id=user.id)
        owner_member = TeamMember(
            id=new_id(), team_id=team.id, user_id=user.id,
            role="owner", invited_email=user.email or "",
        )
        db.add(team)
        db.add(owner_member)
        await db.commit()
        await db.refresh(team)
        await audit_log(db, user.id, "team_create", "team", team.id, {"name": team.name}, request)
        await db.commit()

    # Get members
    members_result = await db.execute(
        select(TeamMember).where(TeamMember.team_id == team.id)
    )
    members = members_result.scalars().all()

    return {
        "id": team.id,
        "name": team.name,
        "owner_id": team.owner_id,
        "members": [{
            "id": m.id,
            "user_id": m.user_id,
            "email": m.invited_email,
            "role": m.role,
            "joined_at": m.joined_at.isoformat(),
        } for m in members],
    }


@router.post("/invite")
async def invite_member(
    req: TeamInvite,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Invite a team member by email."""
    # Validate inputs
    email = (req.email or "").strip().lower()
    if not email or len(email) > MAX_EMAIL_LENGTH:
        raise HTTPException(status_code=400, detail=f"Email is required and must be under {MAX_EMAIL_LENGTH} characters")
    if not _EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Invalid email format")
    if req.role not in VALID_ROLES:
        raise HTTPException(status_code=400, detail=f"Invalid role '{req.role}'. Valid: {sorted(VALID_ROLES)}")
    if email == (user.email or "").lower():
        raise HTTPException(status_code=400, detail="You cannot invite yourself")

    result = await db.execute(select(Team).where(Team.owner_id == user.id))
    team = result.scalar_one_or_none()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    # Enforce member limit
    from sqlalchemy import func
    count_result = await db.execute(
        select(func.count()).select_from(TeamMember).where(TeamMember.team_id == team.id)
    )
    if (count_result.scalar() or 0) >= MAX_MEMBERS_PER_TEAM:
        raise HTTPException(status_code=400, detail=f"Maximum {MAX_MEMBERS_PER_TEAM} members per team")

    # Check if already invited
    existing = await db.execute(
        select(TeamMember).where(
            TeamMember.team_id == team.id,
            TeamMember.invited_email == email,
        )
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="This email has already been invited")

    member = TeamMember(
        id=new_id(),
        team_id=team.id,
        user_id=user.id,  # Track inviter; will be updated to invitee's ID when they accept
        role=req.role,
        invited_email=email,
    )
    db.add(member)
    await db.commit()
    await audit_log(db, user.id, "member_add", "team_member", member.id, {"email": email, "role": req.role, "team_id": team.id}, request)
    await db.commit()

    # Send notification (best effort)
    try:
        from notifications import create_notification
        await create_notification(
            db=db, user_id=user.id, type="team_invite",
            title=f"Invited {email} to your team",
            body=f"{email} has been invited as {req.role}.",
            link="/settings?tab=team",
        )
    except Exception:
        logger.warning("Failed to create notification for team invite of %s", email, exc_info=True)

    return {"status": "invited", "email": email, "role": req.role}


@router.put("/members/{member_id}")
async def update_member_role(
    member_id: str,
    req: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update a team member's role."""
    new_role = (req.get("role") or "").strip()
    if new_role not in VALID_ROLES:
        raise HTTPException(status_code=400, detail=f"Invalid role '{new_role}'. Valid: {sorted(VALID_ROLES)}")

    result = await db.execute(select(Team).where(Team.owner_id == user.id))
    team = result.scalar_one_or_none()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    result = await db.execute(
        select(TeamMember).where(TeamMember.id == member_id, TeamMember.team_id == team.id)
    )
    member = result.scalar_one_or_none()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if member.role == "owner":
        raise HTTPException(status_code=400, detail="Cannot change the team owner's role")

    old_role = member.role
    member.role = new_role
    await db.commit()
    await audit_log(db, user.id, "member_role_update", "team_member", member_id, {"email": member.invited_email, "old_role": old_role, "new_role": new_role, "team_id": team.id}, request)
    await db.commit()
    return {"status": "updated", "email": member.invited_email, "role": new_role}


@router.put("")
async def update_team(
    req: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update team name."""
    name = (req.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Team name is required")
    if len(name) > MAX_TEAM_NAME_LENGTH:
        raise HTTPException(status_code=400, detail=f"Team name must be under {MAX_TEAM_NAME_LENGTH} characters")

    result = await db.execute(select(Team).where(Team.owner_id == user.id))
    team = result.scalar_one_or_none()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    old_name = team.name
    team.name = name
    await db.commit()
    await audit_log(db, user.id, "team_rename", "team", team.id, {"old_name": old_name, "new_name": name}, request)
    await db.commit()
    return {"status": "updated", "name": name}


@router.delete("/members/{member_id}")
async def remove_member(
    member_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Team).where(Team.owner_id == user.id))
    team = result.scalar_one_or_none()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    result = await db.execute(
        select(TeamMember).where(TeamMember.id == member_id, TeamMember.team_id == team.id)
    )
    member = result.scalar_one_or_none()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if member.role == "owner":
        raise HTTPException(status_code=400, detail="Cannot remove the team owner")

    member_email = member.invited_email
    member_role = member.role
    await db.delete(member)
    await db.commit()
    await audit_log(db, user.id, "member_remove", "team_member", member_id, {"email": member_email, "role": member_role, "team_id": team.id}, request)
    await db.commit()
    return {"status": "removed"}
