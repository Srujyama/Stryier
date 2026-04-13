"""Dashboard Builder — custom analytics dashboards with widgets."""

import secrets
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func, text, delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from database import get_db
from models import (
    User, Dashboard, DashboardWidget, new_id,
    WorkflowRun, Workflow, CostLog, TableRecord,
    AgentRun, Agent, ChatbotConversation, Chatbot,
)
from auth import get_current_user

router = APIRouter(prefix="/api/dashboards", tags=["dashboards"])

VALID_WIDGET_TYPES = {"kpi", "bar_chart", "line_chart", "pie_chart", "table", "metric", "counter", "list"}
VALID_DATA_SOURCE_TYPES = {"workflow_runs", "cost_logs", "crm_deals", "table_records", "agent_runs", "chatbot_conversations"}
VALID_AGGREGATIONS = {"count", "sum", "avg", "min", "max"}

# ── Validation constants ──
MAX_NAME_LENGTH = 200
MAX_DESCRIPTION_LENGTH = 2000
MAX_WIDGET_TITLE_LENGTH = 200
MAX_WIDGETS_PER_DASHBOARD = 50
MAX_LAYOUT_ITEMS = 50


def _time_range_filter(time_range: str) -> datetime | None:
    """Return a datetime cutoff for the given time_range string."""
    now = datetime.now(timezone.utc)
    mapping = {
        "today": now.replace(hour=0, minute=0, second=0, microsecond=0),
        "7d": now - timedelta(days=7),
        "30d": now - timedelta(days=30),
        "90d": now - timedelta(days=90),
    }
    return mapping.get(time_range)  # None means "all"


# ── CRUD ──

@router.post("")
async def create_dashboard(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    name = (req.get("name") or "Untitled Dashboard").strip()
    if len(name) > MAX_NAME_LENGTH:
        raise HTTPException(400, f"Dashboard name must be {MAX_NAME_LENGTH} characters or fewer")
    description = (req.get("description") or "").strip()
    if len(description) > MAX_DESCRIPTION_LENGTH:
        raise HTTPException(400, f"Description must be {MAX_DESCRIPTION_LENGTH} characters or fewer")
    layout = req.get("layout", [])
    if isinstance(layout, list) and len(layout) > MAX_LAYOUT_ITEMS:
        raise HTTPException(400, f"Layout cannot exceed {MAX_LAYOUT_ITEMS} items")

    dashboard = Dashboard(
        id=new_id(),
        user_id=user.id,
        name=name,
        description=description,
        layout=layout,
        is_default=req.get("is_default", False),
    )
    db.add(dashboard)
    await db.commit()
    await db.refresh(dashboard)
    return _dashboard_out(dashboard, [])


@router.get("")
async def list_dashboards(
    search: str | None = Query(None, description="Search by dashboard name or description"),
    is_public: bool | None = Query(None, description="Filter by public status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    q = select(Dashboard).where(Dashboard.user_id == user.id)
    count_q = select(func.count(Dashboard.id)).where(Dashboard.user_id == user.id)

    if search:
        pattern = f"%{search}%"
        search_filter = Dashboard.name.ilike(pattern) | Dashboard.description.ilike(pattern)
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)
    if is_public is not None:
        q = q.where(Dashboard.is_public == is_public)
        count_q = count_q.where(Dashboard.is_public == is_public)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(q.order_by(Dashboard.updated_at.desc()).limit(limit).offset(offset))
    dashboards = result.scalars().all()
    return {"dashboards": [_dashboard_out(d) for d in dashboards], "total": total}


@router.post("/bulk-delete")
async def bulk_delete_dashboards(
    payload: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete multiple dashboards and their widgets by ID."""
    ids = payload.get("ids", [])
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(400, "ids must be a non-empty list")
    if len(ids) > 50:
        raise HTTPException(400, "Maximum 50 dashboards per request")
    str_ids = [str(i) for i in ids]
    # Delete widgets belonging to these dashboards
    await db.execute(
        delete(DashboardWidget).where(DashboardWidget.dashboard_id.in_(str_ids))
    )
    result = await db.execute(
        delete(Dashboard).where(
            Dashboard.id.in_(str_ids),
            Dashboard.user_id == user.id,
        )
    )
    await db.commit()
    return {"deleted": result.rowcount}


@router.get("/{dashboard_id}")
async def get_dashboard(
    dashboard_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    dashboard = await _get_dashboard(dashboard_id, user.id, db)
    result = await db.execute(
        select(DashboardWidget)
        .where(DashboardWidget.dashboard_id == dashboard_id)
        .order_by(DashboardWidget.sort_order)
    )
    widgets = result.scalars().all()
    return _dashboard_out(dashboard, widgets)


@router.put("/{dashboard_id}")
async def update_dashboard(
    dashboard_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    dashboard = await _get_dashboard(dashboard_id, user.id, db)
    if "name" in req:
        name = (req["name"] or "").strip()
        if len(name) > MAX_NAME_LENGTH:
            raise HTTPException(400, f"Dashboard name must be {MAX_NAME_LENGTH} characters or fewer")
        dashboard.name = name
    if "description" in req:
        desc = (req["description"] or "").strip()
        if len(desc) > MAX_DESCRIPTION_LENGTH:
            raise HTTPException(400, f"Description must be {MAX_DESCRIPTION_LENGTH} characters or fewer")
        dashboard.description = desc
    if "layout" in req:
        layout = req["layout"]
        if isinstance(layout, list) and len(layout) > MAX_LAYOUT_ITEMS:
            raise HTTPException(400, f"Layout cannot exceed {MAX_LAYOUT_ITEMS} items")
        dashboard.layout = layout
    if "is_default" in req:
        dashboard.is_default = req["is_default"]
    dashboard.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(dashboard)
    return _dashboard_out(dashboard)


@router.delete("/{dashboard_id}")
async def delete_dashboard(
    dashboard_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    dashboard = await _get_dashboard(dashboard_id, user.id, db)
    await db.delete(dashboard)
    await db.commit()
    return {"ok": True}


# ── Widgets ──

@router.post("/{dashboard_id}/widgets")
async def add_widget(
    dashboard_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _get_dashboard(dashboard_id, user.id, db)

    # Check widget count limit
    count_result = await db.execute(
        select(func.count()).select_from(DashboardWidget).where(DashboardWidget.dashboard_id == dashboard_id)
    )
    if (count_result.scalar() or 0) >= MAX_WIDGETS_PER_DASHBOARD:
        raise HTTPException(400, f"Dashboard cannot have more than {MAX_WIDGETS_PER_DASHBOARD} widgets")

    widget_type = req.get("widget_type", "kpi")
    if widget_type not in VALID_WIDGET_TYPES:
        raise HTTPException(400, f"Invalid widget_type. Must be one of: {', '.join(sorted(VALID_WIDGET_TYPES))}")

    title = (req.get("title") or "").strip()
    if len(title) > MAX_WIDGET_TITLE_LENGTH:
        raise HTTPException(400, f"Widget title must be {MAX_WIDGET_TITLE_LENGTH} characters or fewer")

    widget = DashboardWidget(
        id=new_id(),
        dashboard_id=dashboard_id,
        widget_type=widget_type,
        title=title,
        data_source=req.get("data_source", {}),
        config=req.get("config", {}),
        position=req.get("position", {"x": 0, "y": 0, "w": 4, "h": 3}),
        sort_order=req.get("sort_order", 0),
    )
    db.add(widget)
    await db.commit()
    await db.refresh(widget)
    return _widget_out(widget)


@router.put("/{dashboard_id}/widgets/{widget_id}")
async def update_widget(
    dashboard_id: str,
    widget_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _get_dashboard(dashboard_id, user.id, db)
    widget = await _get_widget(widget_id, dashboard_id, db)

    if "widget_type" in req and req["widget_type"] not in VALID_WIDGET_TYPES:
        raise HTTPException(400, f"Invalid widget_type. Must be one of: {', '.join(sorted(VALID_WIDGET_TYPES))}")
    if "title" in req and len((req["title"] or "")) > MAX_WIDGET_TITLE_LENGTH:
        raise HTTPException(400, f"Widget title must be {MAX_WIDGET_TITLE_LENGTH} characters or fewer")

    for field in ("title", "widget_type", "data_source", "config", "position", "sort_order"):
        if field in req:
            setattr(widget, field, req[field])
    await db.commit()
    await db.refresh(widget)
    return _widget_out(widget)


@router.delete("/{dashboard_id}/widgets/{widget_id}")
async def delete_widget(
    dashboard_id: str,
    widget_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _get_dashboard(dashboard_id, user.id, db)
    widget = await _get_widget(widget_id, dashboard_id, db)
    await db.delete(widget)
    await db.commit()
    return {"ok": True}


# ── Widget Data Query ──

@router.get("/{dashboard_id}/widgets/{widget_id}/data")
async def get_widget_data(
    dashboard_id: str,
    widget_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Execute the widget's data_source query and return aggregated data."""
    await _get_dashboard(dashboard_id, user.id, db)
    widget = await _get_widget(widget_id, dashboard_id, db)

    ds = widget.data_source or {}
    ds_type = ds.get("type", "")
    aggregation = ds.get("aggregation", "count")
    field = ds.get("field", "")
    group_by = ds.get("group_by", "")
    time_range = ds.get("time_range", "all")
    filters = ds.get("filters", {})

    cutoff = _time_range_filter(time_range)

    if ds_type == "workflow_runs":
        return await _query_workflow_runs(user.id, aggregation, field, group_by, cutoff, filters, db)
    elif ds_type == "cost_logs":
        return await _query_cost_logs(user.id, aggregation, field, group_by, cutoff, filters, db)
    elif ds_type == "table_records":
        return await _query_table_records(user.id, filters, db)
    elif ds_type == "agent_runs":
        return await _query_agent_runs(user.id, aggregation, field, group_by, cutoff, filters, db)
    elif ds_type == "chatbot_conversations":
        return await _query_chatbot_conversations(user.id, aggregation, field, group_by, cutoff, filters, db)
    elif ds_type == "crm_deals":
        # CRM deals would query a CRM table — return empty for now
        return {"labels": [], "values": [], "total": 0, "trend_pct": 0}
    else:
        raise HTTPException(400, f"Unknown data source type: {ds_type}")


# ── Sharing ──

@router.post("/{dashboard_id}/share")
async def share_dashboard(
    dashboard_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    dashboard = await _get_dashboard(dashboard_id, user.id, db)
    if not dashboard.share_token:
        dashboard.share_token = secrets.token_urlsafe(32)
    dashboard.is_shared = True
    await db.commit()
    await db.refresh(dashboard)
    return {"share_token": dashboard.share_token, "is_shared": True}


@router.get("/shared/{token}")
async def get_shared_dashboard(
    token: str,
    db: AsyncSession = Depends(get_db),
):
    """Public endpoint — no auth required."""
    result = await db.execute(
        select(Dashboard).where(Dashboard.share_token == token, Dashboard.is_shared == True)
    )
    dashboard = result.scalar_one_or_none()
    if not dashboard:
        raise HTTPException(404, "Shared dashboard not found")

    widget_result = await db.execute(
        select(DashboardWidget)
        .where(DashboardWidget.dashboard_id == dashboard.id)
        .order_by(DashboardWidget.sort_order)
    )
    widgets = widget_result.scalars().all()
    return _dashboard_out(dashboard, widgets)


# ── Internal helpers ──

async def _get_dashboard(dashboard_id: str, user_id: str, db: AsyncSession) -> Dashboard:
    result = await db.execute(
        select(Dashboard).where(Dashboard.id == dashboard_id, Dashboard.user_id == user_id)
    )
    dashboard = result.scalar_one_or_none()
    if not dashboard:
        raise HTTPException(404, "Dashboard not found")
    return dashboard


async def _get_widget(widget_id: str, dashboard_id: str, db: AsyncSession) -> DashboardWidget:
    result = await db.execute(
        select(DashboardWidget).where(
            DashboardWidget.id == widget_id,
            DashboardWidget.dashboard_id == dashboard_id,
        )
    )
    widget = result.scalar_one_or_none()
    if not widget:
        raise HTTPException(404, "Widget not found")
    return widget


def _dashboard_out(dashboard: Dashboard, widgets: list | None = None) -> dict:
    out = {
        "id": dashboard.id,
        "user_id": dashboard.user_id,
        "name": dashboard.name,
        "description": dashboard.description,
        "layout": dashboard.layout,
        "is_default": dashboard.is_default,
        "is_shared": dashboard.is_shared,
        "share_token": dashboard.share_token,
        "created_at": dashboard.created_at.isoformat() if dashboard.created_at else None,
        "updated_at": dashboard.updated_at.isoformat() if dashboard.updated_at else None,
    }
    if widgets is not None:
        out["widgets"] = [_widget_out(w) for w in widgets]
    return out


def _widget_out(widget: DashboardWidget) -> dict:
    return {
        "id": widget.id,
        "dashboard_id": widget.dashboard_id,
        "widget_type": widget.widget_type,
        "title": widget.title,
        "data_source": widget.data_source,
        "config": widget.config,
        "position": widget.position,
        "sort_order": widget.sort_order,
        "created_at": widget.created_at.isoformat() if widget.created_at else None,
    }


# ── Data query implementations ──

async def _query_workflow_runs(
    user_id: str, aggregation: str, field: str, group_by: str,
    cutoff: datetime | None, filters: dict, db: AsyncSession,
) -> dict:
    """Query WorkflowRun, aggregate by status/cost/duration."""
    # Base: all runs belonging to user's workflows
    base_q = (
        select(WorkflowRun)
        .join(Workflow)
        .where(Workflow.user_id == user_id)
    )
    if cutoff:
        base_q = base_q.where(WorkflowRun.started_at >= cutoff)
    if filters.get("workflow_id"):
        base_q = base_q.where(WorkflowRun.workflow_id == filters["workflow_id"])
    if filters.get("status"):
        base_q = base_q.where(WorkflowRun.status == filters["status"])

    result = await db.execute(base_q)
    runs = result.scalars().all()

    if not runs:
        return {"labels": [], "values": [], "total": 0, "trend_pct": 0}

    # Determine the field to aggregate
    field_map = {"cost": "total_cost", "duration": None, "tokens": "total_input_tokens"}
    actual_field = field_map.get(field, "total_cost") if field else None

    # Group and aggregate
    if group_by == "status":
        groups: dict[str, list] = {}
        for r in runs:
            key = r.status or "unknown"
            groups.setdefault(key, []).append(r)
        labels = list(groups.keys())
        values = [_aggregate_runs(groups[k], aggregation, actual_field) for k in labels]
    elif group_by == "date":
        groups = {}
        for r in runs:
            key = r.started_at.strftime("%Y-%m-%d") if r.started_at else "unknown"
            groups.setdefault(key, []).append(r)
        labels = sorted(groups.keys())
        values = [_aggregate_runs(groups[k], aggregation, actual_field) for k in labels]
    else:
        labels = ["total"]
        values = [_aggregate_runs(runs, aggregation, actual_field)]

    total = sum(values)
    trend_pct = _calc_trend(values)
    return {"labels": labels, "values": values, "total": total, "trend_pct": trend_pct}


async def _query_cost_logs(
    user_id: str, aggregation: str, field: str, group_by: str,
    cutoff: datetime | None, filters: dict, db: AsyncSession,
) -> dict:
    """Query CostLog, aggregate by model/provider/date."""
    base_q = (
        select(CostLog)
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow)
        .where(Workflow.user_id == user_id)
    )
    if cutoff:
        base_q = base_q.where(CostLog.created_at >= cutoff)
    if filters.get("model"):
        base_q = base_q.where(CostLog.model == filters["model"])
    if filters.get("provider"):
        base_q = base_q.where(CostLog.provider == filters["provider"])

    result = await db.execute(base_q)
    logs = result.scalars().all()

    if not logs:
        return {"labels": [], "values": [], "total": 0, "trend_pct": 0}

    field_map = {"cost": "cost", "input_tokens": "input_tokens", "output_tokens": "output_tokens"}
    actual_field = field_map.get(field, "cost")

    if group_by == "model":
        groups: dict[str, list] = {}
        for log in logs:
            groups.setdefault(log.model, []).append(log)
        labels = list(groups.keys())
        values = [_aggregate_cost_logs(groups[k], aggregation, actual_field) for k in labels]
    elif group_by == "provider":
        groups = {}
        for log in logs:
            groups.setdefault(log.provider, []).append(log)
        labels = list(groups.keys())
        values = [_aggregate_cost_logs(groups[k], aggregation, actual_field) for k in labels]
    elif group_by == "date":
        groups = {}
        for log in logs:
            key = log.created_at.strftime("%Y-%m-%d") if log.created_at else "unknown"
            groups.setdefault(key, []).append(log)
        labels = sorted(groups.keys())
        values = [_aggregate_cost_logs(groups[k], aggregation, actual_field) for k in labels]
    else:
        labels = ["total"]
        values = [_aggregate_cost_logs(logs, aggregation, actual_field)]

    total = sum(values)
    trend_pct = _calc_trend(values)
    return {"labels": labels, "values": values, "total": total, "trend_pct": trend_pct}


async def _query_table_records(
    user_id: str, filters: dict, db: AsyncSession,
) -> dict:
    """Query TableRecord for a specific table_id."""
    table_id = filters.get("table_id", "")
    if not table_id:
        return {"labels": [], "values": [], "total": 0, "trend_pct": 0}

    from models import Table
    # Verify user owns the table
    tbl_result = await db.execute(
        select(Table).where(Table.id == table_id, Table.user_id == user_id)
    )
    if not tbl_result.scalar_one_or_none():
        raise HTTPException(404, "Table not found")

    result = await db.execute(
        select(TableRecord).where(TableRecord.table_id == table_id).limit(500)
    )
    records = result.scalars().all()
    return {
        "labels": [r.id for r in records],
        "values": [r.data for r in records],
        "total": len(records),
        "trend_pct": 0,
    }


async def _query_agent_runs(
    user_id: str, aggregation: str, field: str, group_by: str,
    cutoff: datetime | None, filters: dict, db: AsyncSession,
) -> dict:
    """Query AgentRun, aggregate by status/cost."""
    base_q = (
        select(AgentRun)
        .join(Agent)
        .where(Agent.user_id == user_id)
    )
    if cutoff:
        base_q = base_q.where(AgentRun.started_at >= cutoff)
    if filters.get("agent_id"):
        base_q = base_q.where(AgentRun.agent_id == filters["agent_id"])
    if filters.get("status"):
        base_q = base_q.where(AgentRun.status == filters["status"])

    result = await db.execute(base_q)
    runs = result.scalars().all()

    if not runs:
        return {"labels": [], "values": [], "total": 0, "trend_pct": 0}

    actual_field = {"cost": "total_cost", "tokens": "total_tokens"}.get(field, "total_cost") if field else None

    if group_by == "status":
        groups: dict[str, list] = {}
        for r in runs:
            groups.setdefault(r.status or "unknown", []).append(r)
        labels = list(groups.keys())
        values = [_aggregate_agent_runs(groups[k], aggregation, actual_field) for k in labels]
    elif group_by == "date":
        groups = {}
        for r in runs:
            key = r.started_at.strftime("%Y-%m-%d") if r.started_at else "unknown"
            groups.setdefault(key, []).append(r)
        labels = sorted(groups.keys())
        values = [_aggregate_agent_runs(groups[k], aggregation, actual_field) for k in labels]
    else:
        labels = ["total"]
        values = [_aggregate_agent_runs(runs, aggregation, actual_field)]

    total = sum(values)
    trend_pct = _calc_trend(values)
    return {"labels": labels, "values": values, "total": total, "trend_pct": trend_pct}


async def _query_chatbot_conversations(
    user_id: str, aggregation: str, field: str, group_by: str,
    cutoff: datetime | None, filters: dict, db: AsyncSession,
) -> dict:
    """Query ChatbotConversation, aggregate by date/status."""
    base_q = (
        select(ChatbotConversation)
        .join(Chatbot)
        .where(Chatbot.user_id == user_id)
    )
    if cutoff:
        base_q = base_q.where(ChatbotConversation.created_at >= cutoff)
    if filters.get("chatbot_id"):
        base_q = base_q.where(ChatbotConversation.chatbot_id == filters["chatbot_id"])
    if filters.get("status"):
        base_q = base_q.where(ChatbotConversation.status == filters["status"])

    result = await db.execute(base_q)
    convos = result.scalars().all()

    if not convos:
        return {"labels": [], "values": [], "total": 0, "trend_pct": 0}

    actual_field = {"cost": "total_cost", "tokens": "total_tokens"}.get(field, "total_cost") if field else None

    if group_by == "status":
        groups: dict[str, list] = {}
        for c in convos:
            groups.setdefault(c.status or "unknown", []).append(c)
        labels = list(groups.keys())
        values = [_aggregate_generic(groups[k], aggregation, actual_field) for k in labels]
    elif group_by == "date":
        groups = {}
        for c in convos:
            key = c.created_at.strftime("%Y-%m-%d") if c.created_at else "unknown"
            groups.setdefault(key, []).append(c)
        labels = sorted(groups.keys())
        values = [_aggregate_generic(groups[k], aggregation, actual_field) for k in labels]
    else:
        labels = ["total"]
        values = [_aggregate_generic(convos, aggregation, actual_field)]

    total = sum(values)
    trend_pct = _calc_trend(values)
    return {"labels": labels, "values": values, "total": total, "trend_pct": trend_pct}


# ── Aggregation helpers ──

def _aggregate_runs(items: list, aggregation: str, field: str | None) -> float:
    if aggregation == "count":
        return len(items)
    if not field:
        return len(items)
    vals = [getattr(r, field, 0) or 0 for r in items]
    return _apply_agg(vals, aggregation)


def _aggregate_cost_logs(items: list, aggregation: str, field: str) -> float:
    if aggregation == "count":
        return len(items)
    vals = [getattr(r, field, 0) or 0 for r in items]
    return _apply_agg(vals, aggregation)


def _aggregate_agent_runs(items: list, aggregation: str, field: str | None) -> float:
    if aggregation == "count":
        return len(items)
    if not field:
        return len(items)
    vals = [getattr(r, field, 0) or 0 for r in items]
    return _apply_agg(vals, aggregation)


def _aggregate_generic(items: list, aggregation: str, field: str | None) -> float:
    if aggregation == "count":
        return len(items)
    if not field:
        return len(items)
    vals = [getattr(r, field, 0) or 0 for r in items]
    return _apply_agg(vals, aggregation)


def _apply_agg(vals: list[float], aggregation: str) -> float:
    if not vals:
        return 0
    if aggregation == "sum":
        return round(sum(vals), 4)
    elif aggregation == "avg":
        return round(sum(vals) / len(vals), 4)
    elif aggregation == "min":
        return round(min(vals), 4)
    elif aggregation == "max":
        return round(max(vals), 4)
    return len(vals)  # fallback: count


def _calc_trend(values: list[float]) -> float:
    """Simple trend: percentage change between last two data points."""
    if len(values) < 2:
        return 0
    prev, curr = values[-2], values[-1]
    if prev == 0:
        return 100.0 if curr > 0 else 0
    return round((curr - prev) / prev * 100, 1)
