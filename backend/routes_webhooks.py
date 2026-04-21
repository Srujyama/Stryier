"""Webhook routes — inbound webhook ingress + webhook endpoint CRUD + platform API keys.

This is how workflows get triggered from the outside world:
1. User creates a webhook endpoint (gets a unique URL)
2. External service sends HTTP to that URL
3. Stryda receives it, finds the linked workflow, creates a run with the payload as input
"""

import json
import secrets
import hashlib
import hmac
import logging
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select, delete, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db, async_session
from models import User, Workflow, WorkflowRun, WebhookEndpoint, PlatformApiKey
from auth import get_current_user
from pydantic import BaseModel
from audit_helpers import audit_log
from rate_limit import rate_limit

logger = logging.getLogger(__name__)

router = APIRouter(tags=["webhooks"])

# ── Validation constants ──
MAX_NAME_LENGTH = 200
MAX_WEBHOOK_PAYLOAD_BYTES = 1_048_576  # 1 MB
MAX_API_KEYS_PER_USER = 20
MAX_WEBHOOKS_PER_USER = 50


# ═══════════════════════════════════════════════════════════════
# Inbound Webhook Ingress (public — no auth required)
# ═══════════════════════════════════════════════════════════════

# Public ingress is the most-exposed endpoint in the app. 120/min/IP lets
# legitimate high-volume integrations (Slack, Stripe, GitHub) through while
# making a flood-attack impractical. Endpoints can raise their own ceiling
# later by bumping the limit for specific slugs.
@router.post("/hooks/{slug}", dependencies=[Depends(rate_limit("webhook", 120, 60))])
@router.get("/hooks/{slug}", dependencies=[Depends(rate_limit("webhook", 120, 60))])
async def webhook_ingress(slug: str, request: Request):
    """Receive an external webhook and trigger the linked workflow.
    
    This is the public-facing endpoint external services call.
    No auth token needed — the slug itself is the secret identifier.
    """
    async with async_session() as db:
        result = await db.execute(
            select(WebhookEndpoint).where(WebhookEndpoint.slug == slug, WebhookEndpoint.is_active == True)
        )
        endpoint = result.scalar_one_or_none()
        if not endpoint:
            raise HTTPException(status_code=404, detail="Webhook not found")

        # Reject oversized payloads
        try:
            content_length = int(request.headers.get("content-length", 0))
        except (ValueError, TypeError):
            content_length = 0
        if content_length > MAX_WEBHOOK_PAYLOAD_BYTES:
            raise HTTPException(status_code=413, detail=f"Payload too large. Max {MAX_WEBHOOK_PAYLOAD_BYTES // 1024}KB")

        # Read body once — request.body() may not be replayable
        body_bytes = await request.body()

        # HMAC signature verification — mandatory if endpoint has a secret.
        # We also enforce a 5-minute timestamp skew window when the sender
        # provides ``x-stryda-timestamp`` so a captured signed body cannot be
        # replayed indefinitely. Senders that don't include a timestamp keep
        # working (back-compat) but are reminded in the audit log that
        # they're missing replay protection.
        sig_header = request.headers.get("x-stryda-signature", "")
        ts_header = request.headers.get("x-stryda-timestamp", "")
        if endpoint.secret:
            if not sig_header:
                raise HTTPException(status_code=401, detail="Signature required")
            if ts_header:
                try:
                    request_ts = int(ts_header)
                except (ValueError, TypeError):
                    raise HTTPException(status_code=401, detail="Invalid timestamp header")
                now_ts = int(datetime.now(timezone.utc).timestamp())
                if abs(now_ts - request_ts) > 300:
                    raise HTTPException(
                        status_code=401,
                        detail="Request timestamp expired (replay protection)",
                    )
                # When a timestamp is present, sign over `${ts}.${body}` so a
                # captured signature can't be re-attached to a fresh timestamp.
                signed_payload = ts_header.encode("ascii") + b"." + body_bytes
            else:
                signed_payload = body_bytes
            expected = hmac.new(endpoint.secret.encode(), signed_payload, hashlib.sha256).hexdigest()
            # compare_digest still requires equal lengths; coerce both sides
            # to str so a malformed header doesn't crash the comparison.
            if not hmac.compare_digest(str(sig_header), expected):
                raise HTTPException(status_code=401, detail="Invalid signature")

        # Parse payload
        payload = {}
        content_type = request.headers.get("content-type", "")
        if "json" in content_type:
            try:
                payload = json.loads(body_bytes)
            except Exception:
                logger.warning("Failed to parse webhook JSON body, falling back to raw text")
                payload = {"raw": body_bytes.decode(errors="replace")[:5000]}
        elif "form" in content_type:
            form = await request.form()
            payload = dict(form)
        else:
            payload = {"raw": body_bytes.decode(errors="replace")[:5000]}

        # Only pass safe headers to workflow — strip auth/cookie/sensitive headers
        _SAFE_HEADERS = {"content-type", "content-length", "user-agent", "accept", "x-request-id", "x-stryda-signature"}
        safe_headers = {k: v for k, v in request.headers.items() if k.lower() in _SAFE_HEADERS}

        payload["_webhook"] = {
            "slug": slug,
            "method": request.method,
            "headers": safe_headers,
            "url": str(request.url),
            "received_at": datetime.now(timezone.utc).isoformat(),
        }

        # Find the workflow linked to this webhook
        wf_result = await db.execute(
            select(Workflow).where(
                Workflow.user_id == endpoint.user_id,
                Workflow.trigger_type == "webhook",
                Workflow.webhook_id == endpoint.id,
            )
        )
        workflow = wf_result.scalar_one_or_none()

        if not workflow:
            # No linked workflow — still log the event
            endpoint.events_count += 1
            endpoint.last_triggered_at = datetime.now(timezone.utc)
            await db.commit()
            return {"status": "received", "message": "No active workflow linked to this webhook"}

        # Budget dispatch gate — webhook deliveries are rejected when a
        # blocking scope is over cap. Count the event so metrics stay
        # accurate, but skip run creation.
        from budget_service import can_start_run
        allowed, reason = await can_start_run(db, endpoint.user_id, workflow.id)
        if not allowed:
            endpoint.events_count += 1
            endpoint.last_triggered_at = datetime.now(timezone.utc)
            await db.commit()
            return {"status": "rejected", "message": f"Budget exceeded: {reason}"}

        # Create a workflow run
        from models import new_id
        run = WorkflowRun(
            id=new_id(),
            workflow_id=workflow.id,
            status="running",
            input_data=payload,
            triggered_by="webhook",
        )
        db.add(run)
        endpoint.events_count += 1
        endpoint.last_triggered_at = datetime.now(timezone.utc)
        await db.commit()

        # Execute in background with a fresh DB session
        import asyncio
        from engine import execute_workflow

        run_id = run.id
        wf_id = workflow.id

        async def _run_workflow_bg(rid: str):
            try:
                async with async_session() as bg_db:
                    await execute_workflow(rid, bg_db)
            except Exception as e:
                logger.error(f"Webhook-triggered workflow failed: {e}", exc_info=True)
                try:
                    async with async_session() as bg_db:
                        r = await bg_db.execute(select(WorkflowRun).where(WorkflowRun.id == rid))
                        wr = r.scalar_one_or_none()
                        if wr and wr.status == "running":
                            wr.status = "failed"
                            wr.output_data = {"error": str(e)}
                            await bg_db.commit()
                except Exception:
                    logger.warning("Failed to mark webhook run %s as failed after execution error", rid, exc_info=True)

        asyncio.create_task(_run_workflow_bg(run_id))

        return {"status": "triggered", "run_id": run_id, "workflow_id": wf_id}


# ═══════════════════════════════════════════════════════════════
# Webhook Endpoint CRUD (authenticated)
# ═══════════════════════════════════════════════════════════════

class WebhookCreate(BaseModel):
    name: str
    workflow_id: str | None = None


@router.get("/api/webhooks")
async def list_webhooks(
    search: str | None = Query(None, description="Search by name or slug"),
    is_active: bool | None = Query(None, description="Filter by active status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    q = select(WebhookEndpoint).where(WebhookEndpoint.user_id == user.id)
    count_q = select(func.count(WebhookEndpoint.id)).where(WebhookEndpoint.user_id == user.id)

    if search:
        pattern = f"%{search}%"
        search_filter = WebhookEndpoint.name.ilike(pattern) | WebhookEndpoint.slug.ilike(pattern)
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)
    if is_active is not None:
        q = q.where(WebhookEndpoint.is_active == is_active)
        count_q = count_q.where(WebhookEndpoint.is_active == is_active)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(q.order_by(WebhookEndpoint.created_at.desc()).limit(limit).offset(offset))
    endpoints = result.scalars().all()
    return {
        "webhooks": [{
            "id": e.id, "name": e.name, "slug": e.slug,
            "url": f"/hooks/{e.slug}",
            "secret": e.secret, "is_active": e.is_active,
            "events_count": e.events_count,
            "last_triggered_at": e.last_triggered_at.isoformat() if e.last_triggered_at else None,
            "created_at": e.created_at.isoformat(),
        } for e in endpoints],
        "total": total,
    }


@router.post("/api/webhooks/bulk-delete")
async def bulk_delete_webhooks(
    payload: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete multiple webhook endpoints by ID."""
    ids = payload.get("ids", [])
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(status_code=400, detail="ids must be a non-empty list")
    if len(ids) > 50:
        raise HTTPException(status_code=400, detail="Maximum 50 webhooks per request")
    str_ids = [str(i) for i in ids]
    result = await db.execute(
        delete(WebhookEndpoint).where(
            WebhookEndpoint.id.in_(str_ids),
            WebhookEndpoint.user_id == user.id,
        )
    )
    await db.commit()
    await audit_log(db, user.id, "webhook_bulk_delete", "webhook", None, {"count": result.rowcount, "ids": str_ids}, request)
    await db.commit()
    return {"deleted": result.rowcount}


@router.post("/api/webhooks")
async def create_webhook(
    req: WebhookCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    name = (req.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Webhook name is required")
    if len(name) > MAX_NAME_LENGTH:
        raise HTTPException(status_code=400, detail=f"Webhook name must be under {MAX_NAME_LENGTH} characters")

    # Enforce per-user webhook limit
    from sqlalchemy import func
    count_result = await db.execute(
        select(func.count()).select_from(WebhookEndpoint).where(WebhookEndpoint.user_id == user.id)
    )
    if (count_result.scalar() or 0) >= MAX_WEBHOOKS_PER_USER:
        raise HTTPException(status_code=400, detail=f"Maximum {MAX_WEBHOOKS_PER_USER} webhook endpoints per account")

    slug = f"wh_{secrets.token_urlsafe(16)}"
    secret = secrets.token_hex(32)

    endpoint = WebhookEndpoint(
        user_id=user.id,
        name=name,
        slug=slug,
        secret=secret,
    )
    db.add(endpoint)
    await db.commit()
    await db.refresh(endpoint)

    # If workflow_id provided, link it
    if req.workflow_id:
        wf_result = await db.execute(
            select(Workflow).where(Workflow.id == req.workflow_id, Workflow.user_id == user.id)
        )
        wf = wf_result.scalar_one_or_none()
        if wf:
            wf.trigger_type = "webhook"
            wf.webhook_id = endpoint.id
            await db.commit()

    await audit_log(db, user.id, "webhook_create", "webhook", endpoint.id, {"name": req.name, "slug": slug, "workflow_id": req.workflow_id or ""}, request)
    await db.commit()

    return {
        "id": endpoint.id, "name": endpoint.name, "slug": endpoint.slug,
        "url": f"/hooks/{endpoint.slug}",
        "secret": endpoint.secret, "is_active": True,
        "events_count": 0, "last_triggered_at": None,
        "created_at": endpoint.created_at.isoformat(),
    }


@router.delete("/api/webhooks/{webhook_id}")
async def delete_webhook(
    webhook_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(WebhookEndpoint).where(WebhookEndpoint.id == webhook_id, WebhookEndpoint.user_id == user.id)
    )
    endpoint = result.scalar_one_or_none()
    if not endpoint:
        raise HTTPException(status_code=404, detail="Webhook not found")

    endpoint_name = endpoint.name
    await db.delete(endpoint)
    await db.commit()
    await audit_log(db, user.id, "webhook_delete", "webhook", webhook_id, {"name": endpoint_name}, request)
    await db.commit()
    return {"status": "deleted"}


# ═══════════════════════════════════════════════════════════════
# Platform API Keys (authenticated)
# ═══════════════════════════════════════════════════════════════

@router.get("/api/platform-keys")
async def list_api_keys(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    total = (await db.execute(
        select(func.count(PlatformApiKey.id)).where(PlatformApiKey.user_id == user.id)
    )).scalar() or 0
    result = await db.execute(
        select(PlatformApiKey).where(PlatformApiKey.user_id == user.id).order_by(PlatformApiKey.created_at.desc())
    )
    return {"keys": [{
        "id": k.id, "name": k.name, "key_prefix": k.key_prefix,
        "last_used_at": k.last_used_at.isoformat() if k.last_used_at else None,
        "created_at": k.created_at.isoformat(),
    } for k in result.scalars().all()], "total": total}


class ApiKeyCreate(BaseModel):
    name: str = "Default"


@router.post("/api/platform-keys")
async def create_api_key(
    req: ApiKeyCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a new platform API key. Returns the raw key ONCE — it's not stored."""
    key_name = (req.name or "").strip()
    if not key_name:
        raise HTTPException(status_code=400, detail="API key name is required")
    if len(key_name) > MAX_NAME_LENGTH:
        raise HTTPException(status_code=400, detail=f"API key name must be under {MAX_NAME_LENGTH} characters")

    # Enforce per-user API key limit
    from sqlalchemy import func as sa_func
    key_count = await db.execute(
        select(sa_func.count()).select_from(PlatformApiKey).where(PlatformApiKey.user_id == user.id)
    )
    if (key_count.scalar() or 0) >= MAX_API_KEYS_PER_USER:
        raise HTTPException(status_code=400, detail=f"Maximum {MAX_API_KEYS_PER_USER} API keys per account")

    raw_key = f"stryda_live_{secrets.token_urlsafe(32)}"
    key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
    key_prefix = raw_key[:20]

    api_key = PlatformApiKey(
        user_id=user.id,
        name=key_name,
        key_hash=key_hash,
        key_prefix=key_prefix,
    )
    db.add(api_key)
    await db.commit()
    await audit_log(db, user.id, "api_key_create", "platform_api_key", api_key.id, {"name": key_name, "key_prefix": key_prefix}, request)
    await db.commit()

    return {
        "id": api_key.id, "name": key_name, "key_prefix": key_prefix,
        "raw_key": raw_key,  # Only returned once
        "created_at": api_key.created_at.isoformat(),
    }


@router.delete("/api/platform-keys/{key_id}")
async def revoke_api_key(
    key_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(PlatformApiKey).where(PlatformApiKey.id == key_id, PlatformApiKey.user_id == user.id)
    )
    key = result.scalar_one_or_none()
    if not key:
        raise HTTPException(status_code=404, detail="API key not found")

    key_name = key.name
    key_prefix = key.key_prefix
    await db.delete(key)
    await db.commit()
    await audit_log(db, user.id, "api_key_delete", "platform_api_key", key_id, {"name": key_name, "key_prefix": key_prefix}, request)
    await db.commit()
    return {"status": "revoked"}


# ═══════════════════════════════════════════════════════════════
# API-key-authenticated workflow trigger
# ═══════════════════════════════════════════════════════════════

@router.post("/api/v1/workflows/{workflow_id}/run")
async def api_trigger_workflow(
    workflow_id: str,
    request: Request,
):
    """Trigger a workflow run using a platform API key (Bearer token).
    
    This is the external API for programmatic workflow execution.
    No Firebase token needed — uses platform API key instead.
    """
    auth_header = request.headers.get("authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token")
    
    raw_key = auth_header[7:]
    key_hash = hashlib.sha256(raw_key.encode()).hexdigest()

    async with async_session() as db:
        result = await db.execute(
            select(PlatformApiKey).where(PlatformApiKey.key_hash == key_hash)
        )
        api_key = result.scalar_one_or_none()
        if not api_key:
            raise HTTPException(status_code=401, detail="Invalid API key")

        # Update last_used_at
        api_key.last_used_at = datetime.now(timezone.utc)

        # Find the workflow
        wf_result = await db.execute(
            select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == api_key.user_id)
        )
        workflow = wf_result.scalar_one_or_none()
        if not workflow:
            raise HTTPException(status_code=404, detail="Workflow not found")

        # Parse input
        input_data = {}
        try:
            input_data = await request.json()
        except Exception:
            logger.warning("Failed to parse JSON body for API-triggered workflow, using empty input")

        # Budget dispatch gate — API-triggered runs are rejected when a
        # blocking scope is over cap.
        from budget_service import can_start_run
        allowed, reason = await can_start_run(db, api_key.user_id, workflow.id)
        if not allowed:
            raise HTTPException(status_code=402, detail=f"Budget exceeded: {reason}")

        from models import new_id
        run = WorkflowRun(
            id=new_id(),
            workflow_id=workflow.id,
            status="running",
            input_data=input_data,
            triggered_by="api",
        )
        db.add(run)
        await db.commit()

        import asyncio
        from engine import execute_workflow

        run_id = run.id
        wf_id = workflow.id

        async def _run_api_workflow_bg(rid: str):
            try:
                async with async_session() as bg_db:
                    await execute_workflow(rid, bg_db)
            except Exception as e:
                logger.error(f"API-triggered workflow failed for run {rid}: {e}", exc_info=True)
                try:
                    async with async_session() as bg_db:
                        r = await bg_db.execute(select(WorkflowRun).where(WorkflowRun.id == rid))
                        wr = r.scalar_one_or_none()
                        if wr and wr.status == "running":
                            wr.status = "failed"
                            wr.output_data = {"error": str(e)}
                            await bg_db.commit()
                except Exception:
                    logger.warning("Failed to mark API run %s as failed after execution error", rid, exc_info=True)

        asyncio.create_task(_run_api_workflow_bg(run_id))

        return {"status": "triggered", "run_id": run_id, "workflow_id": wf_id}
