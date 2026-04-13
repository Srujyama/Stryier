"""API Gateway — manage endpoints and catch-all execution."""

import logging
import time
import threading
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Request

logger = logging.getLogger(__name__)
from fastapi.responses import JSONResponse
from sqlalchemy import select, update, delete, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, ApiEndpoint, ApiGatewayLog, Workflow, WorkflowRun, new_id, utcnow
from auth import get_current_user

router = APIRouter(prefix="/api/gateway", tags=["api-gateway"])

VALID_METHODS = {"GET", "POST", "PUT", "DELETE"}
VALID_AUTH_TYPES = {"none", "api_key", "bearer"}


# ── In-memory rate limiter ──

_rate_lock = threading.Lock()
_rate_store: dict[str, list[float]] = {}  # key -> list of request timestamps
_RATE_LIMIT_DEFAULT = 60  # requests per minute
_RATE_WINDOW = 60  # seconds
_last_cleanup = time.time()
_CLEANUP_INTERVAL = 120  # clean stale entries every 2 minutes


def _cleanup_stale_entries(now: float) -> None:
    """Remove entries older than the rate window."""
    global _last_cleanup
    cutoff = now - _RATE_WINDOW
    stale_keys = [k for k, v in _rate_store.items() if not v or v[-1] < cutoff]
    for k in stale_keys:
        del _rate_store[k]
    _last_cleanup = now


def _check_rate_limit(api_key: str, limit: int = _RATE_LIMIT_DEFAULT) -> tuple[bool, int, int, int]:
    """Check rate limit for an API key.

    Returns (allowed, limit, remaining, reset_timestamp).
    """
    now = time.time()
    window_start = now - _RATE_WINDOW

    with _rate_lock:
        # Periodic cleanup
        if now - _last_cleanup > _CLEANUP_INTERVAL:
            _cleanup_stale_entries(now)

        timestamps = _rate_store.get(api_key, [])
        # Prune timestamps outside the window
        timestamps = [t for t in timestamps if t > window_start]

        remaining = max(0, limit - len(timestamps))
        # Reset time = oldest timestamp in window + window duration, or now + window
        reset_at = int(timestamps[0] + _RATE_WINDOW) if timestamps else int(now + _RATE_WINDOW)

        if len(timestamps) >= limit:
            _rate_store[api_key] = timestamps
            return False, limit, 0, reset_at

        timestamps.append(now)
        _rate_store[api_key] = timestamps
        remaining = max(0, limit - len(timestamps))
        return True, limit, remaining, reset_at


def _serialize(ep: ApiEndpoint) -> dict:
    return {
        "id": ep.id,
        "name": ep.name,
        "path": ep.path,
        "method": ep.method,
        "description": ep.description,
        "auth_type": ep.auth_type,
        "rate_limit": ep.rate_limit,
        "connected_workflow_id": ep.connected_workflow_id,
        "response_template": ep.response_template,
        "is_active": ep.is_active,
        "request_count": ep.request_count,
        "last_called_at": ep.last_called_at.isoformat() if ep.last_called_at else None,
        "created_at": ep.created_at.isoformat() if ep.created_at else None,
        "updated_at": ep.updated_at.isoformat() if ep.updated_at else None,
    }


def _serialize_log(log: ApiGatewayLog) -> dict:
    return {
        "id": log.id,
        "endpoint_id": log.endpoint_id,
        "method": log.method,
        "path": log.path,
        "status_code": log.status_code,
        "request_body": log.request_body,
        "response_body": log.response_body,
        "ip_address": log.ip_address,
        "duration_ms": log.duration_ms,
        "created_at": log.created_at.isoformat() if log.created_at else None,
    }


# ── Management endpoints (authenticated) ──

@router.post("/endpoints")
async def create_endpoint(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    name = (req.get("name") or "").strip()
    path = (req.get("path") or "").strip()
    method = (req.get("method") or "GET").upper()
    if not name:
        raise HTTPException(status_code=400, detail="Name is required")
    if len(name) > 200:
        raise HTTPException(status_code=400, detail="Name must be 200 characters or fewer")
    if not path:
        raise HTTPException(status_code=400, detail="Path is required")
    if not path.startswith("/"):
        path = "/" + path
    if method not in VALID_METHODS:
        raise HTTPException(status_code=400, detail=f"Invalid method. Must be one of: {', '.join(sorted(VALID_METHODS))}")
    auth_type = req.get("auth_type", "none")
    if auth_type not in VALID_AUTH_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid auth_type. Must be one of: {', '.join(sorted(VALID_AUTH_TYPES))}")
    rate_limit = req.get("rate_limit", 100)
    if not isinstance(rate_limit, int) or rate_limit < 1 or rate_limit > 10000:
        raise HTTPException(status_code=400, detail="rate_limit must be an integer between 1 and 10000")

    ep = ApiEndpoint(
        id=new_id(),
        user_id=user.id,
        name=name,
        path=path,
        method=method,
        description=req.get("description", ""),
        auth_type=auth_type,
        rate_limit=rate_limit,
        connected_workflow_id=req.get("connected_workflow_id") or None,
        response_template=req.get("response_template", {}),
    )
    db.add(ep)
    await db.commit()
    await db.refresh(ep)
    return _serialize(ep)


@router.get("/endpoints")
async def list_endpoints(
    search: str | None = Query(None, description="Search by name or path"),
    method: str | None = Query(None, description="Filter by HTTP method"),
    auth_type: str | None = Query(None, description="Filter by auth type"),
    is_active: bool | None = Query(None, description="Filter by active status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    q = select(ApiEndpoint).where(ApiEndpoint.user_id == user.id)

    if search:
        pattern = f"%{search}%"
        q = q.where(
            ApiEndpoint.name.ilike(pattern) | ApiEndpoint.path.ilike(pattern) | ApiEndpoint.description.ilike(pattern)
        )
    if method:
        m = method.upper()
        if m not in VALID_METHODS:
            raise HTTPException(status_code=400, detail=f"Invalid method filter. Must be one of: {', '.join(sorted(VALID_METHODS))}")
        q = q.where(ApiEndpoint.method == m)
    if auth_type:
        if auth_type not in VALID_AUTH_TYPES:
            raise HTTPException(status_code=400, detail=f"Invalid auth_type filter. Must be one of: {', '.join(sorted(VALID_AUTH_TYPES))}")
        q = q.where(ApiEndpoint.auth_type == auth_type)
    if is_active is not None:
        q = q.where(ApiEndpoint.is_active == is_active)

    # Total count with same filters
    count_q = select(func.count(ApiEndpoint.id)).where(ApiEndpoint.user_id == user.id)
    if search:
        pattern = f"%{search}%"
        count_q = count_q.where(
            ApiEndpoint.name.ilike(pattern) | ApiEndpoint.path.ilike(pattern) | ApiEndpoint.description.ilike(pattern)
        )
    if method:
        count_q = count_q.where(ApiEndpoint.method == method.upper())
    if auth_type:
        count_q = count_q.where(ApiEndpoint.auth_type == auth_type)
    if is_active is not None:
        count_q = count_q.where(ApiEndpoint.is_active == is_active)
    count_result = await db.execute(count_q)
    total = count_result.scalar() or 0

    q = q.order_by(ApiEndpoint.created_at.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    return {"endpoints": [_serialize(ep) for ep in result.scalars().all()], "total": total}


@router.post("/endpoints/bulk-delete")
async def bulk_delete_endpoints(
    payload: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ids = payload.get("ids", [])
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(status_code=400, detail="ids must be a non-empty list")
    if len(ids) > 100:
        raise HTTPException(status_code=400, detail="Maximum 100 endpoints per request")
    str_ids = [str(i) for i in ids]
    # Delete associated logs first
    await db.execute(
        delete(ApiGatewayLog).where(
            ApiGatewayLog.endpoint_id.in_(str_ids),
        )
    )
    result = await db.execute(
        delete(ApiEndpoint).where(
            ApiEndpoint.id.in_(str_ids),
            ApiEndpoint.user_id == user.id,
        )
    )
    await db.commit()
    return {"deleted": result.rowcount}


@router.get("/endpoints/{endpoint_id}")
async def get_endpoint(
    endpoint_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(ApiEndpoint).where(
            ApiEndpoint.id == endpoint_id,
            ApiEndpoint.user_id == user.id,
        )
    )
    ep = result.scalar_one_or_none()
    if not ep:
        raise HTTPException(status_code=404, detail="Endpoint not found")
    return _serialize(ep)


@router.put("/endpoints/{endpoint_id}")
async def update_endpoint(
    endpoint_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(ApiEndpoint).where(
            ApiEndpoint.id == endpoint_id,
            ApiEndpoint.user_id == user.id,
        )
    )
    ep = result.scalar_one_or_none()
    if not ep:
        raise HTTPException(status_code=404, detail="Endpoint not found")

    if "name" in req and not (req["name"] or "").strip():
        raise HTTPException(status_code=400, detail="Name cannot be empty")
    if "name" in req and len((req["name"] or "").strip()) > 200:
        raise HTTPException(status_code=400, detail="Name must be 200 characters or fewer")
    if "method" in req and req["method"] not in VALID_METHODS:
        raise HTTPException(status_code=400, detail=f"Invalid method. Must be one of: {', '.join(sorted(VALID_METHODS))}")
    if "auth_type" in req and req["auth_type"] not in VALID_AUTH_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid auth_type. Must be one of: {', '.join(sorted(VALID_AUTH_TYPES))}")
    if "rate_limit" in req and (not isinstance(req["rate_limit"], int) or req["rate_limit"] < 1 or req["rate_limit"] > 10000):
        raise HTTPException(status_code=400, detail="rate_limit must be an integer between 1 and 10000")
    for field in ("name", "path", "method", "description", "auth_type", "rate_limit",
                  "connected_workflow_id", "response_template", "is_active"):
        if field in req:
            setattr(ep, field, req[field])
    ep.updated_at = utcnow()
    await db.commit()
    await db.refresh(ep)
    return _serialize(ep)


@router.delete("/endpoints/{endpoint_id}")
async def delete_endpoint(
    endpoint_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(ApiEndpoint).where(
            ApiEndpoint.id == endpoint_id,
            ApiEndpoint.user_id == user.id,
        )
    )
    ep = result.scalar_one_or_none()
    if not ep:
        raise HTTPException(status_code=404, detail="Endpoint not found")
    await db.delete(ep)
    await db.commit()
    return {"ok": True}


@router.get("/endpoints/{endpoint_id}/logs")
async def get_endpoint_logs(
    endpoint_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    # Verify ownership
    result = await db.execute(
        select(ApiEndpoint).where(
            ApiEndpoint.id == endpoint_id,
            ApiEndpoint.user_id == user.id,
        )
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Endpoint not found")

    logs = await db.execute(
        select(ApiGatewayLog)
        .where(ApiGatewayLog.endpoint_id == endpoint_id)
        .order_by(ApiGatewayLog.created_at.desc())
        .limit(100)
    )
    return [_serialize_log(l) for l in logs.scalars().all()]


# ── Public catch-all execution ──

@router.api_route("/exec/{path:path}", methods=["GET", "POST", "PUT", "DELETE"])
async def gateway_execute(
    path: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Public catch-all that looks up an ApiEndpoint by path+method, checks auth, enforces rate limit, and returns response."""
    method = request.method.upper()
    start = time.time()

    # Normalize path
    if not path.startswith("/"):
        path = "/" + path

    result = await db.execute(
        select(ApiEndpoint).where(
            ApiEndpoint.path == path,
            ApiEndpoint.method == method,
            ApiEndpoint.is_active == True,
        )
    )
    ep = result.scalar_one_or_none()
    if not ep:
        raise HTTPException(status_code=404, detail="Endpoint not found")

    # Auth check
    if ep.auth_type == "api_key":
        api_key = request.headers.get("X-API-Key") or request.query_params.get("api_key")
        if not api_key:
            raise HTTPException(status_code=401, detail="API key required")
    elif ep.auth_type == "bearer":
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="Bearer token required")

    # Rate limit check (in-memory, resets per restart — production would use Redis)
    rate_key = ""
    if ep.auth_type == "api_key":
        rate_key = request.headers.get("X-API-Key") or request.query_params.get("api_key") or ""
    elif ep.auth_type == "bearer":
        rate_key = request.headers.get("Authorization", "")
    if not rate_key:
        rate_key = request.client.host if request.client else "anonymous"

    per_endpoint_limit = ep.rate_limit or _RATE_LIMIT_DEFAULT
    allowed, rl_limit, rl_remaining, rl_reset = _check_rate_limit(
        f"{ep.id}:{rate_key}", limit=per_endpoint_limit
    )
    rate_headers = {
        "X-RateLimit-Limit": str(rl_limit),
        "X-RateLimit-Remaining": str(rl_remaining),
        "X-RateLimit-Reset": str(rl_reset),
    }

    if not allowed:
        return JSONResponse(
            status_code=429,
            content={"detail": "Rate limit exceeded. Try again later."},
            headers=rate_headers,
        )

    # Try to read request body
    try:
        body = await request.json()
    except Exception:
        body = {}

    # Prepare response
    response_data = ep.response_template or {"message": "OK", "endpoint": ep.name}

    # If connected to a workflow, trigger it
    if ep.connected_workflow_id:
        try:
            from engine import execute_workflow
            run = WorkflowRun(
                id=new_id(),
                workflow_id=ep.connected_workflow_id,
                status="running",
                input_data={"trigger": "api_gateway", "body": body, "method": method, "path": path},
                triggered_by="api_gateway",
            )
            db.add(run)
            await db.commit()
            response_data["workflow_run_id"] = run.id
        except Exception as e:
            logger.warning(f"Failed to trigger workflow {ep.connected_workflow_id} from gateway endpoint {ep.id}: {e}")
            response_data["workflow_error"] = "Failed to trigger connected workflow"

    duration = int((time.time() - start) * 1000)

    # Update stats
    ep.request_count = (ep.request_count or 0) + 1
    ep.last_called_at = datetime.now(timezone.utc)

    # Log invocation
    log = ApiGatewayLog(
        id=new_id(),
        endpoint_id=ep.id,
        method=method,
        path=path,
        status_code=200,
        request_body=body,
        response_body=response_data,
        ip_address=request.client.host if request.client else "",
        duration_ms=duration,
    )
    db.add(log)
    await db.commit()

    return JSONResponse(content=response_data, headers=rate_headers)
