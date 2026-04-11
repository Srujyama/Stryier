"""Deployment engine — manages cloud deployments of workflows, agents, chatbots.

Currently simulates deployments. Wire up real AWS/GCP providers by implementing
the DeployProvider interface with boto3/google-cloud-run-v2.
"""
import logging
import asyncio
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from sqlalchemy.ext.asyncio import AsyncSession
from models import Deployment, DeploymentLog, new_id

logger = logging.getLogger(__name__)


class DeployProvider(ABC):
    @abstractmethod
    async def build(self, deployment: Deployment) -> str: ...  # returns artifact URL

    @abstractmethod
    async def deploy(self, deployment: Deployment, artifact_url: str) -> str: ...  # returns public URL

    @abstractmethod
    async def stop(self, deployment: Deployment) -> None: ...

    @abstractmethod
    async def get_metrics(self, deployment: Deployment) -> dict: ...


class SimulatedProvider(DeployProvider):
    """Simulated provider for development/testing. Replace with real AWS/GCP."""

    async def build(self, deployment: Deployment) -> str:
        await asyncio.sleep(0.1)  # Simulate build time
        return f"s3://stryda-artifacts/{deployment.id}/build.zip"

    async def deploy(self, deployment: Deployment, artifact_url: str) -> str:
        await asyncio.sleep(0.1)
        base_url = "https://deploy.stryda.ai"
        return f"{base_url}/{deployment.resource_type}s/{deployment.id}"

    async def stop(self, deployment: Deployment) -> None:
        await asyncio.sleep(0.05)

    async def get_metrics(self, deployment: Deployment) -> dict:
        return {
            "invocations_24h": 0,
            "avg_latency_ms": 0,
            "error_rate": 0.0,
            "memory_usage_mb": 0,
        }


_provider: DeployProvider = SimulatedProvider()


async def create_deployment(deployment: Deployment, db: AsyncSession) -> Deployment:
    """Build and deploy a resource."""
    try:
        # Log build start
        deployment.status = "building"
        db.add(DeploymentLog(id=new_id(), deployment_id=deployment.id, action="build", status="started"))
        await db.commit()

        artifact_url = await _provider.build(deployment)

        # Log deploy start
        deployment.status = "deploying"
        db.add(DeploymentLog(id=new_id(), deployment_id=deployment.id, action="build", status="success", details={"artifact": artifact_url}))
        await db.commit()

        deploy_url = await _provider.deploy(deployment, artifact_url)

        deployment.status = "active"
        deployment.deploy_url = deploy_url
        deployment.last_deployed_at = datetime.now(timezone.utc)
        db.add(DeploymentLog(id=new_id(), deployment_id=deployment.id, action="deploy", status="success", details={"url": deploy_url}))
        await db.commit()

        return deployment
    except Exception as e:
        deployment.status = "failed"
        db.add(DeploymentLog(id=new_id(), deployment_id=deployment.id, action="deploy", status="error", details={"error": str(e)}))
        await db.commit()
        raise


async def stop_deployment(deployment: Deployment, db: AsyncSession):
    """Stop a running deployment."""
    await _provider.stop(deployment)
    deployment.status = "stopped"
    db.add(DeploymentLog(id=new_id(), deployment_id=deployment.id, action="stop", status="success"))
    await db.commit()


async def redeploy(deployment: Deployment, db: AsyncSession) -> Deployment:
    """Rebuild and redeploy an existing deployment."""
    deployment.status = "building"
    await db.commit()
    return await create_deployment(deployment, db)


async def get_deployment_metrics(deployment: Deployment) -> dict:
    """Fetch runtime metrics for a deployment."""
    return await _provider.get_metrics(deployment)
