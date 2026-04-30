"""Escalation-channel CRUD + test-send — ``/api/governance/channels``.

All routes are user-scoped via ``get_current_user``. Plan gating
lives in ``channels/limits.py``; sensitive config fields (Slack
webhook URL, Telegram bot token, Twilio auth token, Discord webhook
URL, webhook HMAC secret) are Fernet-encrypted before landing in
``EscalationChannel.config`` so a DB dump doesn't leak them.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user
from callback_client import CallbackUrlError, validate_callback_url
from channels.base import all_kinds, get_adapter
from channels.limits import (
    assert_plan_allows_new_channel,
    resolve_plan_policy,
    resolve_user_plan,
)
from database import get_db
from encryption import encrypt_value
from models import EscalationChannel, User, new_id
from urllib.parse import urlparse


# Channels that POST to user-supplied URLs. We must SSRF-validate at
# registration *and* at send time. Validating early gives the user a 400
# instead of a silent failure later.
_USER_SUPPLIED_URL_FIELDS: dict[str, list[str]] = {
    "webhook": ["url"],
    "slack": ["webhook_url"],
    "discord": ["webhook_url"],
}

# Vendor-fixed hosts. Slack/Discord webhooks are issued by the vendor and
# always live on these domains; rejecting anything else blocks the entire
# class of "user typed http://internal.corp/" SSRF setups.
_VENDOR_HOST_ALLOWLIST: dict[str, set[str]] = {
    "slack": {"hooks.slack.com"},
    "discord": {"discord.com", "discordapp.com", "ptb.discord.com", "canary.discord.com"},
}


def _validate_channel_urls(kind: str, config: dict) -> None:
    """Reject any user-supplied URL that fails SSRF / vendor-host checks.

    Raises ``HTTPException(400)`` with a friendly message — the SPA shows
    this as a form error so the user sees exactly which field is wrong.
    """
    for field in _USER_SUPPLIED_URL_FIELDS.get(kind, []):
        url = (config or {}).get(field)
        if not url:
            continue
        try:
            validate_callback_url(url)
        except CallbackUrlError as e:
            raise HTTPException(
                status_code=400,
                detail=f"{kind}.{field}: {e}",
            )
        host = (urlparse(url).hostname or "").lower()
        allowed = _VENDOR_HOST_ALLOWLIST.get(kind)
        if allowed is not None and host not in allowed:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"{kind}.{field}: host '{host}' is not a recognized "
                    f"{kind} domain (expected one of {sorted(allowed)})"
                ),
            )

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/channels", tags=["governance-channels"])


# Sensitive fields per kind that must be Fernet-encrypted at rest.
_ENCRYPTED_FIELDS: dict[str, list[str]] = {
    "slack": ["webhook_url"],
    "telegram": ["bot_token", "webhook_secret"],
    "whatsapp": ["twilio_auth_token", "webhook_secret"],
    "sms": ["twilio_auth_token", "webhook_secret"],
    "discord": ["webhook_url"],
    "email": [],
    "webhook": ["secret"],
}


class ChannelBody(BaseModel):
    kind: str = Field(..., description="slack|telegram|whatsapp|sms|discord|email|webhook")
    name: str = Field("", max_length=200)
    config: dict[str, Any] = Field(default_factory=dict)
    approver_user_ids: list[str] = Field(default_factory=list)
    severity_filters: list[str] = Field(default_factory=list)
    active: bool = True


class ChannelOut(BaseModel):
    id: str
    kind: str
    name: str
    active: bool
    approver_user_ids: list[str]
    severity_filters: list[str]
    # config is returned with secrets redacted — never echo back the
    # plaintext secret the user just typed.
    config_redacted: dict[str, Any]
    verified_at: str | None
    created_at: str
    updated_at: str


def _redact_config(kind: str, config: dict) -> dict:
    redacted = dict(config or {})
    for field in _ENCRYPTED_FIELDS.get(kind, []):
        if f"{field}_enc" in redacted:
            redacted[f"{field}_enc"] = "***"
        if field in redacted:
            redacted[field] = "***"
    return redacted


def _encrypt_sensitive(kind: str, config: dict) -> dict:
    out = dict(config or {})
    for field in _ENCRYPTED_FIELDS.get(kind, []):
        value = out.pop(field, None)
        if value:
            out[f"{field}_enc"] = encrypt_value(str(value))
    return out


def _serialize(channel: EscalationChannel) -> dict:
    return {
        "id": channel.id,
        "kind": channel.kind,
        "name": channel.name or "",
        "active": bool(channel.active),
        "approver_user_ids": list(channel.approver_user_ids or []),
        "severity_filters": list(channel.severity_filters or []),
        "config_redacted": _redact_config(channel.kind, channel.config or {}),
        "verified_at": channel.verified_at.isoformat() if channel.verified_at else None,
        "created_at": channel.created_at.isoformat() if channel.created_at else "",
        "updated_at": channel.updated_at.isoformat() if channel.updated_at else "",
    }


@router.get("")
async def list_channels(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    plan = await resolve_user_plan(db, user)
    policy = resolve_plan_policy(plan)
    result = await db.execute(
        select(EscalationChannel).where(EscalationChannel.user_id == user.id)
    )
    channels = result.scalars().all()
    return {
        "channels": [_serialize(c) for c in channels],
        "limits": {
            "plan": plan,
            "max_channels": policy.max_channels,
            "allowed_kinds": sorted(list(policy.allowed_kinds or [])) or all_kinds(),
        },
    }


@router.post("")
async def create_channel(
    body: ChannelBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if body.kind not in all_kinds():
        raise HTTPException(
            status_code=400,
            detail=f"Unknown kind '{body.kind}'. Valid: {all_kinds()}",
        )

    await assert_plan_allows_new_channel(db, user, body.kind)
    _validate_channel_urls(body.kind, body.config)

    channel = EscalationChannel(
        id=new_id(),
        user_id=user.id,
        kind=body.kind,
        name=body.name or body.kind,
        config=_encrypt_sensitive(body.kind, body.config),
        approver_user_ids=body.approver_user_ids,
        severity_filters=body.severity_filters,
        active=body.active,
    )
    db.add(channel)
    await db.commit()
    await db.refresh(channel)
    return {"channel": _serialize(channel)}


@router.patch("/{channel_id}")
async def update_channel(
    channel_id: str,
    body: ChannelBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(EscalationChannel).where(
            EscalationChannel.id == channel_id,
            EscalationChannel.user_id == user.id,
        )
    )
    channel = result.scalar_one_or_none()
    if channel is None:
        raise HTTPException(status_code=404, detail="Channel not found")

    if body.kind != channel.kind:
        raise HTTPException(
            status_code=400,
            detail="Channel kind is immutable after creation — delete and recreate instead.",
        )

    _validate_channel_urls(channel.kind, body.config)

    channel.name = body.name or channel.name
    if body.config:
        # Merge — unspecified encrypted fields keep their previous value
        merged = dict(channel.config or {})
        # When a user types a new plaintext secret, strip any old *_enc
        # for that field so the re-encrypt takes over cleanly.
        for enc_field in _ENCRYPTED_FIELDS.get(channel.kind, []):
            if enc_field in body.config:
                merged.pop(f"{enc_field}_enc", None)
        merged.update(_encrypt_sensitive(channel.kind, body.config))
        channel.config = merged
    channel.approver_user_ids = body.approver_user_ids
    channel.severity_filters = body.severity_filters
    channel.active = body.active

    await db.commit()
    await db.refresh(channel)
    return {"channel": _serialize(channel)}


@router.delete("/{channel_id}")
async def delete_channel(
    channel_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(EscalationChannel).where(
            EscalationChannel.id == channel_id,
            EscalationChannel.user_id == user.id,
        )
    )
    channel = result.scalar_one_or_none()
    if channel is None:
        raise HTTPException(status_code=404, detail="Channel not found")
    await db.delete(channel)
    await db.commit()
    return {"status": "deleted"}


@router.post("/{channel_id}/test")
async def test_channel(
    channel_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(EscalationChannel).where(
            EscalationChannel.id == channel_id,
            EscalationChannel.user_id == user.id,
        )
    )
    channel = result.scalar_one_or_none()
    if channel is None:
        raise HTTPException(status_code=404, detail="Channel not found")
    try:
        adapter = get_adapter(channel.kind)
    except KeyError:
        raise HTTPException(status_code=400, detail=f"No adapter for kind {channel.kind}")
    try:
        await adapter.send_test(channel)
    except Exception as e:
        # Log the full exception server-side; surface only a generic
        # message to the client. Returning ``str(e)`` here was reflecting
        # adapter exception messages that occasionally embedded the
        # decrypted webhook URL or fragments of the secret.
        logger.warning("channel test failed (%s/%s): %s", channel.kind, channel_id, e)
        raise HTTPException(
            status_code=502,
            detail="Test send failed. Check server logs for details.",
        )

    # Stamp verified_at — test succeeded at some point. Kept separate
    # from "active" so a user can verify once and pause the channel
    # without losing the trust marker.
    from datetime import datetime, timezone

    channel.verified_at = datetime.now(timezone.utc)
    await db.commit()
    return {"status": "ok"}
