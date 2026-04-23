"""Legacy credential-brokering surface — NOT part of the MCP governance plane.

Kept only for the workflow retrofit path at /connections/setup. The
MCP-native flow never touches these modules. Do not import from here
into anything under backend/mcp/.

Platform API clients — discover agents and pull run data from external platforms.

Each client implements the same interface:
  - discover_agents(access_token, config) -> list[dict]
  - pull_runs(access_token, agent_external_id, config, since) -> list[dict]

Agents are returned as:
  {"external_id": str, "name": str, "description": str, "status": str, "metadata": dict}

Runs are returned as:
  {"external_id": str, "status": str, "started_at": str, "completed_at": str|None,
   "steps": int, "error": str|None, "cost_estimate": float, "metadata": dict}
"""

import logging
from datetime import datetime, timezone
from typing import Optional
import httpx

logger = logging.getLogger(__name__)

# Timeout for all external API calls
API_TIMEOUT = 15


# ── Zapier ──────────────────────────────────────────────────────────────────


async def zapier_discover_agents(access_token: str, config: dict) -> list[dict]:
    """Discover Zaps AND Zapier Agents from the Zapier REST API.

    Zapier has two products:
    - Zaps: linear trigger→action workflows. Stryda integrates via webhook step.
    - Zapier Agents: autonomous agents that reason and act dynamically.
      Stryda integrates as a tool the agent calls before consequential actions.

    Zapier REST API v2: GET https://api.zapier.com/v2/zaps
    Requires a Zapier API key (access_token).
    """
    if not access_token:
        return []

    agents = []
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            resp = await client.get(
                "https://api.zapier.com/v2/zaps",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if resp.status_code == 401:
                logger.warning("Zapier API: invalid or expired token")
                return []
            resp.raise_for_status()
            data = resp.json()

        zaps = data.get("data", data.get("results", data)) if isinstance(data, dict) else data
        if not isinstance(zaps, list):
            zaps = []

        for zap in zaps:
            agents.append({
                "external_id": str(zap.get("id", "")),
                "name": zap.get("title", zap.get("name", "Untitled Zap")),
                "description": f"Zap ({len(zap.get('steps', []))} steps). "
                               f"Status: {zap.get('state', zap.get('status', 'unknown'))}",
                "status": "active" if zap.get("state") == "on" or zap.get("is_enabled") else "paused",
                "metadata": {
                    "type": "zap",
                    "autonomous": False,
                    "integration_mode": "webhook_step",
                    "steps": zap.get("steps", []),
                    "state": zap.get("state", ""),
                    "updated_at": zap.get("updated_at", ""),
                    "url": zap.get("url", ""),
                },
            })
    except httpx.HTTPStatusError as e:
        logger.error(f"Zapier API error: {e.response.status_code} {e.response.text[:200]}")
    except Exception as e:
        logger.error(f"Zapier API failed: {e}")

    # Also discover Zapier Agents (autonomous product)
    zapier_agents = await zapier_agents_discover(access_token, config)
    agents.extend(zapier_agents)

    return agents


async def zapier_pull_runs(
    access_token: str, agent_external_id: str, config: dict, since: Optional[datetime] = None,
) -> list[dict]:
    """Pull recent Zap run history.

    Zapier REST API v2: GET https://api.zapier.com/v2/zaps/{zap_id}/runs
    """
    if not access_token:
        return []

    runs = []
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            params = {"limit": 50}
            if since:
                params["since"] = since.isoformat()
            resp = await client.get(
                f"https://api.zapier.com/v2/zaps/{agent_external_id}/runs",
                headers={"Authorization": f"Bearer {access_token}"},
                params=params,
            )
            if resp.status_code in (401, 403, 404):
                return []
            resp.raise_for_status()
            data = resp.json()

        run_list = data.get("data", data.get("results", data)) if isinstance(data, dict) else data
        if not isinstance(run_list, list):
            run_list = []

        for run in run_list:
            status_raw = str(run.get("status", "")).lower()
            status = "completed" if status_raw == "success" else (
                "failed" if status_raw in ("error", "halted", "throttled") else status_raw
            )
            runs.append({
                "external_id": str(run.get("id", "")),
                "status": status,
                "started_at": run.get("start_time", run.get("created_at", "")),
                "completed_at": run.get("end_time", None),
                "steps": run.get("step_count", len(run.get("step_results", []))),
                "error": run.get("error_message", run.get("error", None)),
                "cost_estimate": 0.0,
                "metadata": {
                    "data_in": run.get("data_in", {}),
                    "data_out": run.get("data_out", {}),
                    "action_statuses": run.get("step_results", []),
                },
            })
    except Exception as e:
        logger.error(f"Zapier runs API failed: {e}")

    return runs


# ── Zapier Agents ──────────────────────────────────────────────────────────
# Zapier Agents is a separate product from Zaps. Agents are autonomous —
# they reason and act dynamically, unlike Zaps which follow fixed sequences.
# Integration model is different: agents call Stryda as a tool, not via
# a fixed webhook step in a linear flow.


async def zapier_agents_discover(access_token: str, config: dict) -> list[dict]:
    """Discover Zapier Agents (autonomous agents, not Zaps).

    Zapier Agents API — agents are listed separately from Zaps.
    If the API doesn't support agent listing yet, we return an empty list
    and users register agents manually via the Stryda UI.
    """
    if not access_token:
        return []

    agents = []
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            # Try the agents endpoint — may not be publicly available yet
            resp = await client.get(
                "https://api.zapier.com/v2/agents",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if resp.status_code == 404:
                # Agents API not available — expected for now
                logger.info("Zapier Agents API not available (404) — register agents manually")
                return []
            if resp.status_code == 401:
                logger.warning("Zapier API: invalid or expired token")
                return []
            resp.raise_for_status()
            data = resp.json()

        agent_list = data.get("data", data.get("agents", data)) if isinstance(data, dict) else data
        if not isinstance(agent_list, list):
            agent_list = []

        for ag in agent_list:
            agents.append({
                "external_id": f"zapier_agent_{ag.get('id', '')}",
                "name": ag.get("name", ag.get("title", "Untitled Agent")),
                "description": f"Zapier Agent (autonomous). {ag.get('description', '')}",
                "status": "active" if ag.get("status") in ("active", "on") else "paused",
                "metadata": {
                    "type": "zapier_agent",
                    "autonomous": True,
                    "integration_mode": "tool_call",
                    "updated_at": ag.get("updated_at", ""),
                },
            })
    except httpx.HTTPStatusError as e:
        if e.response.status_code != 404:
            logger.error(f"Zapier Agents API error: {e.response.status_code}")
    except Exception as e:
        logger.error(f"Zapier Agents API failed: {e}")

    return agents


# ── n8n ─────────────────────────────────────────────────────────────────────


async def n8n_discover_agents(access_token: str, config: dict) -> list[dict]:
    """Discover workflows from an n8n instance.

    n8n REST API: GET {base_url}/api/v1/workflows
    Requires: n8n API key + instance base URL in config.
    """
    base_url = config.get("base_url", config.get("instance_url", "")).rstrip("/")
    if not access_token or not base_url:
        return []

    agents = []
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            resp = await client.get(
                f"{base_url}/api/v1/workflows",
                headers={"X-N8N-API-KEY": access_token},
                params={"limit": 100},
            )
            if resp.status_code == 401:
                logger.warning("n8n API: invalid token")
                return []
            resp.raise_for_status()
            data = resp.json()

        workflows = data.get("data", data) if isinstance(data, dict) else data
        if not isinstance(workflows, list):
            workflows = []

        for wf in workflows:
            agents.append({
                "external_id": str(wf.get("id", "")),
                "name": wf.get("name", "Untitled Workflow"),
                "description": f"Nodes: {len(wf.get('nodes', []))}. "
                               f"Active: {wf.get('active', False)}",
                "status": "active" if wf.get("active") else "paused",
                "metadata": {
                    "active": wf.get("active", False),
                    "node_count": len(wf.get("nodes", [])),
                    "tags": [t.get("name", "") for t in wf.get("tags", [])],
                    "updated_at": wf.get("updatedAt", ""),
                },
            })
    except httpx.HTTPStatusError as e:
        logger.error(f"n8n API error: {e.response.status_code} {e.response.text[:200]}")
    except Exception as e:
        logger.error(f"n8n API failed: {e}")

    return agents


async def n8n_pull_runs(
    access_token: str, agent_external_id: str, config: dict, since: Optional[datetime] = None,
) -> list[dict]:
    """Pull recent workflow executions from n8n.

    n8n REST API: GET {base_url}/api/v1/executions
    """
    base_url = config.get("base_url", config.get("instance_url", "")).rstrip("/")
    if not access_token or not base_url:
        return []

    runs = []
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            params = {"workflowId": agent_external_id, "limit": 50}
            resp = await client.get(
                f"{base_url}/api/v1/executions",
                headers={"X-N8N-API-KEY": access_token},
                params=params,
            )
            if resp.status_code in (401, 403, 404):
                return []
            resp.raise_for_status()
            data = resp.json()

        exec_list = data.get("data", data) if isinstance(data, dict) else data
        if not isinstance(exec_list, list):
            exec_list = []

        for ex in exec_list:
            if since and ex.get("startedAt"):
                try:
                    started = datetime.fromisoformat(ex["startedAt"].replace("Z", "+00:00"))
                    if started < since:
                        continue
                except (ValueError, TypeError):
                    pass

            finished = ex.get("finished", True)
            status = "completed" if finished and not ex.get("stoppedAt") == ex.get("startedAt") else "failed"
            if ex.get("status"):
                status = ex["status"]

            error_msg = None
            exec_data = ex.get("data", {})
            if isinstance(exec_data, dict):
                result_data = exec_data.get("resultData", {})
                if isinstance(result_data, dict) and result_data.get("error"):
                    error_obj = result_data["error"]
                    if isinstance(error_obj, dict):
                        error_msg = error_obj.get("message", str(error_obj))[:500]
                    else:
                        error_msg = str(error_obj)[:500]

            runs.append({
                "external_id": str(ex.get("id", "")),
                "status": status,
                "started_at": ex.get("startedAt", ""),
                "completed_at": ex.get("stoppedAt", None),
                "steps": len(exec_data.get("resultData", {}).get("runData", {})) if isinstance(exec_data, dict) else 0,
                "error": error_msg,
                "cost_estimate": 0.0,
                "metadata": {"mode": ex.get("mode", ""), "retryOf": ex.get("retryOf")},
            })
    except Exception as e:
        logger.error(f"n8n executions API failed: {e}")

    return runs


# ── Make ────────────────────────────────────────────────────────────────────


async def make_discover_agents(access_token: str, config: dict) -> list[dict]:
    """Discover scenarios from Make.com.

    Make API: GET https://us1.make.com/api/v2/scenarios
    Requires: Make API token. Zone from config (default: us1).
    Docs: https://www.make.com/en/api-documentation
    """
    if not access_token:
        return []

    zone = config.get("zone", "us1")
    agents = []
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            resp = await client.get(
                f"https://{zone}.make.com/api/v2/scenarios",
                headers={
                    "Authorization": f"Token {access_token}",
                    "Content-Type": "application/json",
                },
                params={"pg[limit]": 100},
            )
            if resp.status_code == 401:
                logger.warning("Make API: invalid token")
                return []
            resp.raise_for_status()
            data = resp.json()

        scenarios = data.get("scenarios", data.get("data", []))
        if not isinstance(scenarios, list):
            scenarios = []

        for sc in scenarios:
            agents.append({
                "external_id": str(sc.get("id", "")),
                "name": sc.get("name", "Untitled Scenario"),
                "description": f"Scheduling: {sc.get('scheduling', {}).get('type', 'manual')}. "
                               f"Blueprint modules: {len(sc.get('blueprint', {}).get('modules', []))}",
                "status": "active" if sc.get("isEnabled") or sc.get("isActive") else "paused",
                "metadata": {
                    "scheduling": sc.get("scheduling", {}),
                    "is_enabled": sc.get("isEnabled", False),
                    "team_id": sc.get("teamId"),
                    "folder_id": sc.get("folderId"),
                    "updated_at": sc.get("updatedAt", ""),
                },
            })
    except httpx.HTTPStatusError as e:
        logger.error(f"Make API error: {e.response.status_code} {e.response.text[:200]}")
    except Exception as e:
        logger.error(f"Make API failed: {e}")

    return agents


async def make_pull_runs(
    access_token: str, agent_external_id: str, config: dict, since: Optional[datetime] = None,
) -> list[dict]:
    """Pull recent scenario execution logs from Make.

    Make API: GET https://us1.make.com/api/v2/scenarios/{id}/logs
    """
    if not access_token:
        return []

    zone = config.get("zone", "us1")
    runs = []
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            params = {"pg[limit]": 50, "pg[sortBy]": "timestamp", "pg[sortDir]": "desc"}
            if since:
                params["from"] = since.strftime("%Y-%m-%d")
            resp = await client.get(
                f"https://{zone}.make.com/api/v2/scenarios/{agent_external_id}/logs",
                headers={
                    "Authorization": f"Token {access_token}",
                    "Content-Type": "application/json",
                },
                params=params,
            )
            if resp.status_code in (401, 403, 404):
                return []
            resp.raise_for_status()
            data = resp.json()

        log_list = data.get("scenarioLogs", data.get("data", []))
        if not isinstance(log_list, list):
            log_list = []

        for log in log_list:
            status_raw = str(log.get("status", "")).lower()
            status = "completed" if status_raw == "success" else (
                "failed" if status_raw in ("error", "warning") else status_raw
            )
            runs.append({
                "external_id": str(log.get("id", log.get("imtId", ""))),
                "status": status,
                "started_at": log.get("timestamp", ""),
                "completed_at": None,
                "steps": log.get("operations", 0),
                "error": log.get("error", {}).get("message") if isinstance(log.get("error"), dict) else log.get("error"),
                "cost_estimate": log.get("operations", 0) * 0.001,  # Rough estimate based on Make ops pricing
                "metadata": {
                    "operations": log.get("operations", 0),
                    "transfer": log.get("transfer", 0),
                    "duration": log.get("duration", 0),
                },
            })
    except Exception as e:
        logger.error(f"Make logs API failed: {e}")

    return runs


# ── ElevenLabs ──────────────────────────────────────────────────────────────


async def elevenlabs_discover_agents(access_token: str, config: dict) -> list[dict]:
    """Discover voices and agents from ElevenLabs.

    ElevenLabs API: GET https://api.elevenlabs.io/v1/voices
    and GET https://api.elevenlabs.io/v1/convai/agents (conversational AI agents)
    Requires: xi-api-key header.
    Docs: https://elevenlabs.io/docs/api-reference
    """
    if not access_token:
        return []

    agents = []
    headers = {"xi-api-key": access_token, "Content-Type": "application/json"}

    # Pull conversational AI agents
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            resp = await client.get(
                "https://api.elevenlabs.io/v1/convai/agents",
                headers=headers,
            )
            if resp.status_code == 200:
                data = resp.json()
                agent_list = data.get("agents", data) if isinstance(data, dict) else data
                if isinstance(agent_list, list):
                    for ag in agent_list:
                        agents.append({
                            "external_id": str(ag.get("agent_id", ag.get("id", ""))),
                            "name": ag.get("name", "Unnamed Agent"),
                            "description": f"Conversational AI agent. "
                                           f"Language: {ag.get('language', 'en')}",
                            "status": "active",
                            "metadata": {
                                "type": "conversational_agent",
                                "language": ag.get("language", "en"),
                                "voice_id": ag.get("voice", {}).get("voice_id") if isinstance(ag.get("voice"), dict) else ag.get("voice_id"),
                            },
                        })
    except Exception as e:
        logger.error(f"ElevenLabs agents API failed: {e}")

    # Pull voices as secondary agents
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            resp = await client.get(
                "https://api.elevenlabs.io/v1/voices",
                headers=headers,
            )
            if resp.status_code == 200:
                data = resp.json()
                voices = data.get("voices", [])
                for voice in voices:
                    agents.append({
                        "external_id": f"voice_{voice.get('voice_id', '')}",
                        "name": f"Voice: {voice.get('name', 'Unknown')}",
                        "description": f"Category: {voice.get('category', 'unknown')}. "
                                       f"Labels: {voice.get('labels', {})}",
                        "status": "active",
                        "metadata": {
                            "type": "voice",
                            "voice_id": voice.get("voice_id", ""),
                            "category": voice.get("category", ""),
                            "labels": voice.get("labels", {}),
                        },
                    })
    except Exception as e:
        logger.error(f"ElevenLabs voices API failed: {e}")

    return agents


async def elevenlabs_pull_runs(
    access_token: str, agent_external_id: str, config: dict, since: Optional[datetime] = None,
) -> list[dict]:
    """Pull usage history from ElevenLabs.

    ElevenLabs API: GET https://api.elevenlabs.io/v1/history
    Returns generation history with character counts and status.
    """
    if not access_token:
        return []

    runs = []
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            params = {"page_size": 50}
            resp = await client.get(
                "https://api.elevenlabs.io/v1/history",
                headers={"xi-api-key": access_token},
                params=params,
            )
            if resp.status_code in (401, 403):
                return []
            resp.raise_for_status()
            data = resp.json()

        history = data.get("history", [])
        for item in history:
            # Filter by voice_id if agent is a voice
            voice_id = agent_external_id.replace("voice_", "") if agent_external_id.startswith("voice_") else None
            if voice_id and item.get("voice_id") != voice_id:
                continue

            if since and item.get("date_unix"):
                item_time = datetime.fromtimestamp(item["date_unix"], tz=timezone.utc)
                if item_time < since:
                    continue

            chars = item.get("character_count_change_from", 0)
            # Rough cost estimate: ~$0.30 per 1000 chars at starter tier
            cost = abs(chars) * 0.0003

            runs.append({
                "external_id": str(item.get("history_item_id", "")),
                "status": "completed" if item.get("state", {}).get("status") == "created" else "completed",
                "started_at": datetime.fromtimestamp(item["date_unix"], tz=timezone.utc).isoformat() if item.get("date_unix") else "",
                "completed_at": None,
                "steps": 1,
                "error": None,
                "cost_estimate": round(cost, 4),
                "metadata": {
                    "voice_id": item.get("voice_id", ""),
                    "voice_name": item.get("voice_name", ""),
                    "model_id": item.get("model_id", ""),
                    "character_count": abs(chars),
                    "text_preview": (item.get("text", "") or "")[:200],
                },
            })
    except Exception as e:
        logger.error(f"ElevenLabs history API failed: {e}")

    return runs


# ── Gumloop ─────────────────────────────────────────────────────────────────


async def gumloop_discover_agents(access_token: str, config: dict) -> list[dict]:
    """Discover flows from Gumloop.

    Gumloop API: GET https://api.gumloop.com/api/v1/flows
    Requires: Bearer token.
    Note: Gumloop is a newer platform — API may vary. This uses the documented endpoints.
    """
    if not access_token:
        return []

    agents = []
    # Normalize: accept either root (https://api.gumloop.com) or API-prefixed
    # (https://api.gumloop.com/api/v1) URLs so later endpoint joins work.
    raw_base = (config.get("base_url") or "https://api.gumloop.com").rstrip("/")
    base_url = raw_base if raw_base.endswith("/api/v1") else f"{raw_base}/api/v1"

    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            resp = await client.get(
                f"{base_url}/list_saved_items",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if resp.status_code == 401:
                logger.warning("Gumloop API: invalid token")
                return []
            if resp.status_code == 404:
                # API endpoint may not exist yet — Gumloop evolves quickly
                logger.info("Gumloop flows endpoint not found — platform may require different API version")
                return []
            resp.raise_for_status()
            data = resp.json()

        flows = data.get("flows", data.get("data", data)) if isinstance(data, dict) else data
        if not isinstance(flows, list):
            flows = []

        for flow in flows:
            agents.append({
                "external_id": str(flow.get("id", flow.get("flow_id", ""))),
                "name": flow.get("name", flow.get("title", "Untitled Flow")),
                "description": flow.get("description", ""),
                "status": "active" if flow.get("is_active", flow.get("status") == "active") else "paused",
                "metadata": {
                    "node_count": len(flow.get("nodes", [])),
                    "created_at": flow.get("created_at", ""),
                    "updated_at": flow.get("updated_at", ""),
                },
            })
    except httpx.HTTPStatusError as e:
        logger.error(f"Gumloop API error: {e.response.status_code}")
    except Exception as e:
        logger.error(f"Gumloop API failed: {e}")

    return agents


async def gumloop_pull_runs(
    access_token: str, agent_external_id: str, config: dict, since: Optional[datetime] = None,
) -> list[dict]:
    """Pull run history from Gumloop.

    Gumloop API: GET https://api.gumloop.com/api/v1/flows/{flow_id}/runs
    """
    if not access_token:
        return []

    raw_base = (config.get("base_url") or "https://api.gumloop.com").rstrip("/")
    base_url = raw_base if raw_base.endswith("/api/v1") else f"{raw_base}/api/v1"
    runs = []

    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            resp = await client.get(
                f"{base_url}/get_run_history",
                headers={"Authorization": f"Bearer {access_token}"},
                params={"saved_item_id": agent_external_id, "limit": 50},
            )
            if resp.status_code in (401, 403, 404):
                return []
            resp.raise_for_status()
            data = resp.json()

        run_list = data.get("runs", data.get("data", data)) if isinstance(data, dict) else data
        if not isinstance(run_list, list):
            run_list = []

        for run in run_list:
            runs.append({
                "external_id": str(run.get("id", run.get("run_id", ""))),
                "status": run.get("status", "completed"),
                "started_at": run.get("started_at", run.get("created_at", "")),
                "completed_at": run.get("completed_at", run.get("finished_at")),
                "steps": run.get("step_count", 0),
                "error": run.get("error"),
                "cost_estimate": run.get("cost", 0.0),
                "metadata": run.get("metadata", {}),
            })
    except Exception as e:
        logger.error(f"Gumloop runs API failed: {e}")

    return runs


# ── Dispatcher ──────────────────────────────────────────────────────────────


PLATFORM_CLIENTS = {
    "zapier": {"discover": zapier_discover_agents, "runs": zapier_pull_runs},
    "n8n": {"discover": n8n_discover_agents, "runs": n8n_pull_runs},
    "make": {"discover": make_discover_agents, "runs": make_pull_runs},
    "elevenlabs": {"discover": elevenlabs_discover_agents, "runs": elevenlabs_pull_runs},
    "gumloop": {"discover": gumloop_discover_agents, "runs": gumloop_pull_runs},
}


async def discover_agents(platform: str, access_token: str, config: dict) -> list[dict]:
    """Discover agents/workflows from any supported platform."""
    client = PLATFORM_CLIENTS.get(platform)
    if not client:
        return []
    return await client["discover"](access_token, config)


async def pull_runs(
    platform: str, access_token: str, agent_external_id: str,
    config: dict, since: Optional[datetime] = None,
) -> list[dict]:
    """Pull run history for an agent from any supported platform."""
    client = PLATFORM_CLIENTS.get(platform)
    if not client:
        return []
    return await client["runs"](access_token, agent_external_id, config, since)
