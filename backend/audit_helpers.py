"""Audit logging helper — wraps routes_audit.log_audit with Request extraction."""

from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import Request


async def audit_log(
    db: AsyncSession,
    user_id: str,
    action: str,
    resource_type: str,
    resource_id: str = "",
    details: dict | None = None,
    request: Request | None = None,
):
    """Create an audit log entry, extracting IP and user-agent from the request."""
    from routes_audit import log_audit

    ip_address = ""
    user_agent = ""
    if request:
        ip_address = request.client.host if request.client else ""
        user_agent = request.headers.get("user-agent", "")[:200]

    await log_audit(
        db=db,
        user_id=user_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        details=details or {},
        ip_address=ip_address,
        user_agent=user_agent,
    )
