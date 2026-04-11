"""Team management routes — CRUD for teams and team members."""

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Team, TeamMember, new_id
from auth import get_current_user
from schemas import TeamMemberOut, TeamInvite
from audit_helpers import audit_log

router = APIRouter(prefix="/api/teams", tags=["teams"])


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
        team = Team(id=new_id(), name=f"{user.name or user.email}'s Workspace", owner_id=user.id)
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
    result = await db.execute(select(Team).where(Team.owner_id == user.id))
    team = result.scalar_one_or_none()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    # Check if already invited
    existing = await db.execute(
        select(TeamMember).where(
            TeamMember.team_id == team.id,
            TeamMember.invited_email == req.email,
        )
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="This email has already been invited")

    member = TeamMember(
        id=new_id(),
        team_id=team.id,
        user_id=user.id,  # Track inviter; will be updated to invitee's ID when they accept
        role=req.role,
        invited_email=req.email,
    )
    db.add(member)
    await db.commit()
    await audit_log(db, user.id, "member_add", "team_member", member.id, {"email": req.email, "role": req.role, "team_id": team.id}, request)
    await db.commit()

    # Send notification (best effort)
    try:
        from notifications import create_notification
        await create_notification(
            db=db, user_id=user.id, type="team_invite",
            title=f"Invited {req.email} to your team",
            body=f"{req.email} has been invited as {req.role}.",
            link="/settings?tab=team",
        )
    except Exception:
        pass

    return {"status": "invited", "email": req.email, "role": req.role}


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
    db.delete(member)
    await db.commit()
    await audit_log(db, user.id, "member_remove", "team_member", member_id, {"email": member_email, "role": member_role, "team_id": team.id}, request)
    await db.commit()
    return {"status": "removed"}
