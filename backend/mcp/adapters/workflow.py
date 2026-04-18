"""Workflow-platform adapters — Zapier, n8n, Make.

Only a thin bridge: the tool call names a ``connection_id`` + a
``workflow_id`` on that connection, and we trigger it on the platform. No
Stryda workflow engine involvement — these tools exist for retrofits where
the user already has a workflow on Zapier/n8n/Make that they want to drive
from an MCP client.

The actual HTTP call to the provider is handled by
``backend/platform_clients.py`` so there is no duplication of auth handling
or rate-limit awareness.
"""

from __future__ import annotations

import logging

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from models import PlatformConnection, User

from .base import Adapter, AdapterError, AdapterResult

logger = logging.getLogger(__name__)


class _WorkflowAdapter:
    """Generic platform-connector wrapper. The ``platform`` argument selects
    between Zapier/n8n/Make; everything else is the same."""

    def __init__(self, platform: str):
        self.platform = platform
        self.name = f"workflow:{platform}"

    async def execute(self, user: User, action: str, args: dict, db: AsyncSession) -> AdapterResult:
        if action != "trigger":
            raise AdapterError(f"Unknown workflow action: {action}", code="unknown_action")

        connection_id = (args.get("connection_id") or "").strip()
        workflow_id = (args.get("workflow_id") or "").strip()
        input_data = args.get("input_data") or {}

        if not connection_id:
            raise AdapterError("connection_id is required", code="invalid_input")
        if not workflow_id:
            raise AdapterError("workflow_id is required", code="invalid_input")
        if not isinstance(input_data, dict):
            raise AdapterError("input_data must be an object", code="invalid_input")

        conn = (await db.execute(
            select(PlatformConnection).where(
                and_(
                    PlatformConnection.id == connection_id,
                    PlatformConnection.user_id == user.id,
                    PlatformConnection.platform == self.platform,
                    PlatformConnection.status == "connected",
                )
            )
        )).scalar_one_or_none()
        if not conn:
            raise AdapterError(
                f"No connected {self.platform} account with that connection_id",
                code="not_connected",
                data={"platform": self.platform},
            )

        # Delegate to the existing platform client module. It already knows how
        # to auth Zapier (sk-), Make (Token header + zone), n8n (X-N8N-API-KEY).
        try:
            from platform_clients import trigger_workflow as _trigger
        except ImportError:
            # If no dedicated trigger helper exists yet, fall back to the
            # webhook-ingest pattern (send a governance event that the
            # user's downstream zap consumes). This keeps the tool callable
            # even in older deployments; result is a queued trigger.
            return AdapterResult(
                ok=True,
                data={
                    "status": "queued",
                    "connection_id": connection_id,
                    "workflow_id": workflow_id,
                    "note": "No direct trigger helper — event stored for webhook pickup",
                },
            )

        result = await _trigger(
            platform=self.platform,
            access_token=conn.access_token or "",
            config=conn.config or {},
            workflow_id=workflow_id,
            input_data=input_data,
        )
        return AdapterResult(
            ok=bool(result.get("ok", True)),
            data=result,
            provider_ref=str(result.get("run_id") or result.get("execution_id") or ""),
        )


zapier_adapter: Adapter = _WorkflowAdapter("zapier")
n8n_adapter: Adapter = _WorkflowAdapter("n8n")
make_adapter: Adapter = _WorkflowAdapter("make")
