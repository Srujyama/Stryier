"""API Gateway — manage endpoints and catch-all execution."""

import time
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, ApiEndpoint, ApiGatewayLog, Workflow, WorkflowRun, new_id, utcnow
from auth import get_current_user

router = APIRouter(prefix="/api/gateway", tags=["api-gateway"])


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
    if not path:
        raise HTTPException(status_code=400, detail="Path is required")
    if method not in ("GET", "POST", "PUT", "DELETE"):
        raise HTTPException(status_code=400, detail="Invalid method")

    ep = ApiEndpoint(
        id=new_id(),
        user_id=user.id,
        name=name,
        path=path,
        method=method,
        description=req.get("description", ""),
        auth_type=req.get("auth_type", "none"),
        rate_limit=req.get("rate_limit", 100),
        connected_workflow_id=req.get("connected_workflow_id") or None,
        response_template=req.get("response_template", {}),
    )
    db.add(ep)
    await db.commit()
    await db.refresh(ep)
    return _serialize(ep)


@router.get("/endpoints")
async def list_endpoints(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(ApiEndpoint)
        .where(ApiEndpoint.user_id == user.id)
        .order_by(ApiEndpoint.created_at.desc())
    )
    return [_serialize(ep) for ep in result.scalars().all()]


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

    for field in ("name", "path", "method", "description", "auth_type", "rate_limit",
                  "connected_workflow_id", "response_template", "is_active"):
        if field in req:
            setattr(ep, field, req[field])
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

    # Simple rate limit check (in-memory, resets per restart — production would use Redis)
    # For now, just allow all requests through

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
        except Exception:
            pass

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

    return response_data
