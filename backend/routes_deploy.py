"""Cloud hosting / deployment routes."""
import asyncio
import logging
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import (
    User, Workflow, Agent, Chatbot,
    Deployment, DeploymentLog, new_id,
)
from auth import get_current_user
from cost_estimator import (
    estimate_serverless_cost,
    estimate_container_cost,
    estimate_edge_cost,
    recommend_deploy_target,
)
from deploy_engine import (
    create_deployment,
    stop_deployment,
    redeploy,
    get_deployment_metrics,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/deploy", tags=["deploy"])

VALID_RESOURCE_TYPES = {"workflow", "agent", "chatbot"}
VALID_DEPLOY_TARGETS = {"serverless", "container", "edge"}
VALID_REGIONS = {"us-east-1", "us-west-2", "eu-west-1", "ap-southeast-1", "ap-northeast-1"}
VALID_DEPLOYMENT_STATUSES = {"pending", "building", "active", "stopped", "failed", "terminated"}


def _serialize_deployment(d: Deployment) -> dict:
    return {
        "id": d.id,
        "user_id": d.user_id,
        "resource_type": d.resource_type,
        "resource_id": d.resource_id,
        "resource_name": d.resource_name,
        "deploy_target": d.deploy_target,
        "status": d.status,
        "deploy_url": d.deploy_url,
        "region": d.region,
        "config": d.config,
        "cost_estimate_monthly": d.cost_estimate_monthly,
        "actual_cost_mtd": d.actual_cost_mtd,
        "invocations_mtd": d.invocations_mtd,
        "last_deployed_at": d.last_deployed_at.isoformat() if d.last_deployed_at else None,
        "last_invoked_at": d.last_invoked_at.isoformat() if d.last_invoked_at else None,
        "created_at": d.created_at.isoformat(),
        "updated_at": d.updated_at.isoformat(),
    }


def _serialize_log(log: DeploymentLog) -> dict:
    return {
        "id": log.id,
        "deployment_id": log.deployment_id,
        "action": log.action,
        "status": log.status,
        "details": log.details,
        "created_at": log.created_at.isoformat(),
    }


async def _validate_resource(user_id: str, resource_type: str, resource_id: str, db: AsyncSession) -> str:
    """Validate the resource exists and belongs to the user. Returns resource name."""
    if resource_type == "workflow":
        result = await db.execute(
            select(Workflow).where(Workflow.id == resource_id, Workflow.user_id == user_id)
        )
        resource = result.scalar_one_or_none()
        if not resource:
            raise HTTPException(status_code=404, detail="Workflow not found")
        return resource.name
    elif resource_type == "agent":
        result = await db.execute(
            select(Agent).where(Agent.id == resource_id, Agent.user_id == user_id)
        )
        resource = result.scalar_one_or_none()
        if not resource:
            raise HTTPException(status_code=404, detail="Agent not found")
        return resource.name
    elif resource_type == "chatbot":
        result = await db.execute(
            select(Chatbot).where(Chatbot.id == resource_id, Chatbot.user_id == user_id)
        )
        resource = result.scalar_one_or_none()
        if not resource:
            raise HTTPException(status_code=404, detail="Chatbot not found")
        return resource.name
    raise HTTPException(status_code=400, detail=f"Invalid resource_type: {resource_type}")


async def _get_user_deployment(deployment_id: str, user_id: str, db: AsyncSession) -> Deployment:
    """Fetch a deployment owned by the user or raise 404."""
    result = await db.execute(
        select(Deployment).where(Deployment.id == deployment_id, Deployment.user_id == user_id)
    )
    deployment = result.scalar_one_or_none()
    if not deployment:
        raise HTTPException(status_code=404, detail="Deployment not found")
    return deployment


# ── Background deploy task ──

async def _deploy_in_background(deployment_id: str):
    """Run build + deploy in the background with its own DB session."""
    from database import async_session
    try:
        async with async_session() as db:
            result = await db.execute(select(Deployment).where(Deployment.id == deployment_id))
            deployment = result.scalar_one_or_none()
            if deployment:
                await create_deployment(deployment, db)
    except Exception as e:
        logger.error(f"Background deploy failed for {deployment_id}: {e}", exc_info=True)
        try:
            from database import async_session as _as
            async with _as() as db:
                result = await db.execute(select(Deployment).where(Deployment.id == deployment_id))
                dep = result.scalar_one_or_none()
                if dep and dep.status not in ("failed", "active"):
                    dep.status = "failed"
                    db.add(DeploymentLog(
                        id=new_id(), deployment_id=deployment_id,
                        action="deploy", status="error",
                        details={"error": str(e)},
                    ))
                    await db.commit()
        except Exception as mark_err:
            logger.warning("Failed to mark deployment %s as failed: %s", deployment_id, mark_err)


# ── Endpoints ──

@router.post("")
async def create_deploy(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a new cloud deployment for a workflow, agent, or chatbot."""
    resource_type = req.get("resource_type", "")
    resource_id = req.get("resource_id", "")
    deploy_target = req.get("deploy_target", "serverless")
    region = req.get("region", "us-east-1")
    config = req.get("config", {})

    if not resource_id or not isinstance(resource_id, str):
        raise HTTPException(status_code=400, detail="resource_id is required")
    if resource_type not in VALID_RESOURCE_TYPES:
        raise HTTPException(status_code=400, detail=f"resource_type must be one of {VALID_RESOURCE_TYPES}")
    if deploy_target not in VALID_DEPLOY_TARGETS:
        raise HTTPException(status_code=400, detail=f"deploy_target must be one of {VALID_DEPLOY_TARGETS}")
    if region not in VALID_REGIONS:
        raise HTTPException(status_code=400, detail=f"region must be one of {VALID_REGIONS}")
    if not isinstance(config, dict):
        raise HTTPException(status_code=400, detail="config must be a JSON object")

    # Validate numeric config values
    _cfg_limits = {
        "invocations_per_month": (0, 100_000_000),
        "avg_duration_ms": (1, 900_000),
        "memory_mb": (128, 10240),
        "vcpus": (0.25, 16),
        "memory_gb": (0.5, 30),
        "hours_per_month": (1, 744),
        "avg_response_kb": (0.1, 10240),
        "requests_per_month": (0, 100_000_000),
    }
    for key, (lo, hi) in _cfg_limits.items():
        if key in config:
            val = config[key]
            if not isinstance(val, (int, float)) or val < lo or val > hi:
                raise HTTPException(status_code=400, detail=f"config.{key} must be a number between {lo} and {hi}")

    resource_name = await _validate_resource(user.id, resource_type, resource_id, db)

    # Compute cost estimate
    cost_estimate = 0.0
    if deploy_target == "serverless":
        est = estimate_serverless_cost(
            invocations_per_month=config.get("invocations_per_month", 10000),
            avg_duration_ms=config.get("avg_duration_ms", 200),
            memory_mb=config.get("memory_mb", 256),
            region=region,
        )
        cost_estimate = est["total_monthly"]
    elif deploy_target == "container":
        est = estimate_container_cost(
            vcpus=config.get("vcpus", 0.25),
            memory_gb=config.get("memory_gb", 0.5),
            hours_per_month=config.get("hours_per_month", 730),
            region=region,
        )
        cost_estimate = est["total_monthly"]
    elif deploy_target == "edge":
        est = estimate_edge_cost(
            requests_per_month=config.get("invocations_per_month", 100000),
            avg_response_kb=config.get("avg_response_kb", 5.0),
            region=region,
        )
        cost_estimate = est["total_monthly"]

    deployment = Deployment(
        id=new_id(),
        user_id=user.id,
        resource_type=resource_type,
        resource_id=resource_id,
        resource_name=resource_name,
        deploy_target=deploy_target,
        status="pending",
        region=region,
        config=config,
        cost_estimate_monthly=cost_estimate,
    )
    db.add(deployment)
    db.add(DeploymentLog(
        id=new_id(), deployment_id=deployment.id,
        action="create", status="success",
        details={"deploy_target": deploy_target, "region": region},
    ))
    await db.commit()
    await db.refresh(deployment)

    # Audit
    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="deployed",
            resource_type=resource_type, resource_id=resource_id,
            resource_name=resource_name,
            details={"deployment_id": deployment.id, "target": deploy_target, "region": region},
        )
        await db.commit()
    except Exception as e:
        logger.warning(f"Failed to log audit for deployment {deployment.id}: {e}")

    # Start build + deploy in background
    asyncio.create_task(_deploy_in_background(deployment.id))

    return _serialize_deployment(deployment)


@router.get("")
async def list_deployments(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    resource_type: str | None = Query(None, description="Filter by resource type"),
    status: str | None = Query(None, description="Filter by status"),
    deploy_target: str | None = Query(None, description="Filter by deploy target"),
    region: str | None = Query(None, description="Filter by region"),
    search: str | None = Query(None, description="Search by resource name or URL"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List the current user's deployments with search and filters."""
    if resource_type and resource_type not in VALID_RESOURCE_TYPES:
        raise HTTPException(status_code=400, detail=f"resource_type must be one of: {', '.join(sorted(VALID_RESOURCE_TYPES))}")
    if status and status not in VALID_DEPLOYMENT_STATUSES:
        raise HTTPException(status_code=400, detail=f"status must be one of: {', '.join(sorted(VALID_DEPLOYMENT_STATUSES))}")
    if deploy_target and deploy_target not in VALID_DEPLOY_TARGETS:
        raise HTTPException(status_code=400, detail=f"deploy_target must be one of: {', '.join(sorted(VALID_DEPLOY_TARGETS))}")
    if region and region not in VALID_REGIONS:
        raise HTTPException(status_code=400, detail=f"region must be one of: {', '.join(sorted(VALID_REGIONS))}")
    if search and len(search) > 200:
        raise HTTPException(status_code=400, detail="Search query must be under 200 characters")

    q = select(Deployment).where(Deployment.user_id == user.id)
    count_q = select(func.count(Deployment.id)).where(Deployment.user_id == user.id)

    if resource_type:
        q = q.where(Deployment.resource_type == resource_type)
        count_q = count_q.where(Deployment.resource_type == resource_type)
    if status:
        q = q.where(Deployment.status == status)
        count_q = count_q.where(Deployment.status == status)
    if deploy_target:
        q = q.where(Deployment.deploy_target == deploy_target)
        count_q = count_q.where(Deployment.deploy_target == deploy_target)
    if region:
        q = q.where(Deployment.region == region)
        count_q = count_q.where(Deployment.region == region)
    if search:
        search_filter = (
            Deployment.resource_name.ilike(f"%{search}%")
            | Deployment.deploy_url.ilike(f"%{search}%")
            | Deployment.resource_id.ilike(f"%{search}%")
        )
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)

    total = (await db.execute(count_q)).scalar() or 0
    q = q.order_by(Deployment.created_at.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    deployments = result.scalars().all()
    return {"deployments": [_serialize_deployment(d) for d in deployments], "total": total}


# ── Bulk delete deployments (must be before /{deployment_id} routes) ──
@router.post("/bulk-delete")
async def bulk_delete_deployments(
    payload: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ids = payload.get("ids")
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(400, "ids must be a non-empty list")
    if len(ids) > 50:
        raise HTTPException(400, "Maximum 50 deployments per bulk delete")
    if not all(isinstance(i, str) for i in ids):
        raise HTTPException(400, "All ids must be strings")

    result = await db.execute(
        select(Deployment).where(Deployment.id.in_(ids), Deployment.user_id == user.id)
    )
    deployments = result.scalars().all()
    deleted = []
    for d in deployments:
        # Delete associated logs
        logs_result = await db.execute(
            select(DeploymentLog).where(DeploymentLog.deployment_id == d.id)
        )
        for log in logs_result.scalars().all():
            await db.delete(log)
        await db.delete(d)
        deleted.append(d.id)
    await db.commit()
    logger.info("User %s bulk-deleted %d deployments", user.id, len(deleted))
    return {"deleted": deleted, "count": len(deleted)}


@router.get("/{deployment_id}")
async def get_deploy(
    deployment_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get deployment details including recent logs."""
    deployment = await _get_user_deployment(deployment_id, user.id, db)

    # Fetch recent logs
    log_result = await db.execute(
        select(DeploymentLog)
        .where(DeploymentLog.deployment_id == deployment_id)
        .order_by(DeploymentLog.created_at.desc())
        .limit(20)
    )
    logs = log_result.scalars().all()

    data = _serialize_deployment(deployment)
    data["logs"] = [_serialize_log(l) for l in logs]
    return data


@router.post("/{deployment_id}/redeploy")
async def redeploy_deployment(
    deployment_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Trigger a redeployment."""
    deployment = await _get_user_deployment(deployment_id, user.id, db)
    if deployment.status not in ("active", "stopped", "failed"):
        raise HTTPException(status_code=400, detail=f"Cannot redeploy from status '{deployment.status}'")

    deployment.status = "pending"
    db.add(DeploymentLog(
        id=new_id(), deployment_id=deployment.id,
        action="redeploy", status="started",
    ))
    await db.commit()

    asyncio.create_task(_deploy_in_background(deployment.id))
    return _serialize_deployment(deployment)


@router.post("/{deployment_id}/stop")
async def stop_deploy(
    deployment_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Stop a running deployment."""
    deployment = await _get_user_deployment(deployment_id, user.id, db)
    if deployment.status != "active":
        raise HTTPException(status_code=400, detail="Deployment is not active")

    await stop_deployment(deployment, db)
    return _serialize_deployment(deployment)


@router.delete("/{deployment_id}")
async def delete_deploy(
    deployment_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Tear down and delete a deployment."""
    deployment = await _get_user_deployment(deployment_id, user.id, db)

    # Stop if active
    if deployment.status == "active":
        await stop_deployment(deployment, db)

    deployment.status = "terminated"
    db.add(DeploymentLog(
        id=new_id(), deployment_id=deployment.id,
        action="terminate", status="success",
    ))
    await db.commit()

    # Audit
    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="deleted",
            resource_type="deployment", resource_id=deployment.id,
            resource_name=deployment.resource_name,
        )
        await db.commit()
    except Exception as e:
        logger.warning(f"Failed to log audit for deployment deletion {deployment.id}: {e}")

    # Delete logs then deployment
    log_result = await db.execute(
        select(DeploymentLog).where(DeploymentLog.deployment_id == deployment_id)
    )
    for log in log_result.scalars().all():
        await db.delete(log)
    await db.delete(deployment)
    await db.commit()

    return {"message": "Deployment deleted"}


@router.post("/estimate")
async def cost_estimate(req: dict):
    """Get a cost estimate without deploying."""
    deploy_target = req.get("deploy_target", "serverless")
    region = req.get("region", "us-east-1")
    config = req.get("config", {})

    if deploy_target not in VALID_DEPLOY_TARGETS:
        raise HTTPException(status_code=400, detail=f"deploy_target must be one of: {', '.join(sorted(VALID_DEPLOY_TARGETS))}")
    if region not in VALID_REGIONS:
        raise HTTPException(status_code=400, detail=f"region must be one of: {', '.join(sorted(VALID_REGIONS))}")

    if deploy_target == "serverless":
        return estimate_serverless_cost(
            invocations_per_month=config.get("invocations_per_month", 10000),
            avg_duration_ms=config.get("avg_duration_ms", 200),
            memory_mb=config.get("memory_mb", 256),
            region=region,
        )
    elif deploy_target == "container":
        return estimate_container_cost(
            vcpus=config.get("vcpus", 0.25),
            memory_gb=config.get("memory_gb", 0.5),
            hours_per_month=config.get("hours_per_month", 730),
            region=region,
        )
    else:  # edge — validated above
        return estimate_edge_cost(
            requests_per_month=config.get("requests_per_month", 100000),
            avg_response_kb=config.get("avg_response_kb", 5.0),
            region=region,
        )


@router.post("/recommend")
async def deployment_recommendation(req: dict):
    """Get a deployment target recommendation for a resource type and expected load."""
    resource_type = req.get("resource_type", "workflow")
    invocations_per_month = req.get("invocations_per_month", 10000)

    if resource_type not in VALID_RESOURCE_TYPES:
        raise HTTPException(status_code=400, detail=f"resource_type must be one of {VALID_RESOURCE_TYPES}")

    recommendation = recommend_deploy_target(resource_type, invocations_per_month)

    # Also include cost estimates for each target
    estimates = {}
    estimates["serverless"] = estimate_serverless_cost(
        invocations_per_month=invocations_per_month,
        avg_duration_ms=req.get("avg_duration_ms", 200),
        memory_mb=req.get("memory_mb", 256),
        region=req.get("region", "us-east-1"),
    )
    estimates["container"] = estimate_container_cost(
        vcpus=req.get("vcpus", 0.25),
        memory_gb=req.get("memory_gb", 0.5),
        hours_per_month=req.get("hours_per_month", 730),
        region=req.get("region", "us-east-1"),
    )
    estimates["edge"] = estimate_edge_cost(
        requests_per_month=invocations_per_month,
        avg_response_kb=req.get("avg_response_kb", 5.0),
        region=req.get("region", "us-east-1"),
    )

    return {**recommendation, "cost_estimates": estimates}


@router.get("/{deployment_id}/logs")
async def get_deploy_logs(
    deployment_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    action: str | None = Query(None, description="Filter by action"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """Get deployment logs."""
    deployment = await _get_user_deployment(deployment_id, user.id, db)

    base_filter = DeploymentLog.deployment_id == deployment.id
    count_q = select(func.count(DeploymentLog.id)).where(base_filter)
    q = select(DeploymentLog).where(base_filter)
    if action:
        q = q.where(DeploymentLog.action == action)
        count_q = count_q.where(DeploymentLog.action == action)
    total = (await db.execute(count_q)).scalar() or 0
    q = q.order_by(DeploymentLog.created_at.desc()).limit(limit).offset(offset)

    result = await db.execute(q)
    logs = result.scalars().all()
    return {"logs": [_serialize_log(l) for l in logs], "total": total}


@router.get("/{deployment_id}/metrics")
async def get_deploy_metrics(
    deployment_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get runtime metrics for a deployment."""
    deployment = await _get_user_deployment(deployment_id, user.id, db)

    if deployment.status != "active":
        return {
            "invocations_24h": 0,
            "avg_latency_ms": 0,
            "error_rate": 0.0,
            "memory_usage_mb": 0,
            "status": deployment.status,
        }

    metrics = await get_deployment_metrics(deployment)
    metrics["status"] = deployment.status
    metrics["invocations_mtd"] = deployment.invocations_mtd
    metrics["actual_cost_mtd"] = deployment.actual_cost_mtd
    return metrics
