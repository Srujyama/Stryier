"""Comprehensive validation tests for all workflow templates.

Tests that every template in seed.py is structurally valid, uses only
supported node types, has correct edge references, starts with a trigger,
ends with an output, has no orphaned nodes, and has realistic field values.

Run with:  python3 -m pytest backend/test_templates.py -v
"""

import sys
import os
import re
import pytest

# ── Import TEMPLATES without importing SQLAlchemy ──
# We parse the file to extract the TEMPLATES list without triggering
# the full import chain (which needs SQLAlchemy, database, etc.)

SEED_PATH = os.path.join(os.path.dirname(__file__), "seed.py")


def _load_templates():
    """Extract the TEMPLATES list from seed.py without importing it."""
    with open(SEED_PATH) as f:
        content = f.read()

    # Extract the TEMPLATES = [...] block
    # Find where TEMPLATES starts and the matching closing bracket
    match = re.search(r'^TEMPLATES\s*=\s*\[', content, re.MULTILINE)
    if not match:
        raise RuntimeError("Could not find TEMPLATES in seed.py")

    start = match.start()
    # Find the matching ] by counting brackets
    bracket_count = 0
    idx = match.end() - 1  # position of the opening [
    for i in range(idx, len(content)):
        if content[i] == '[':
            bracket_count += 1
        elif content[i] == ']':
            bracket_count -= 1
            if bracket_count == 0:
                end = i + 1
                break

    templates_source = content[start:end]
    # Replace True/False with Python-compatible literals for exec
    local_ns = {}
    exec(templates_source, {"__builtins__": {"True": True, "False": False, "None": None}}, local_ns)
    return local_ns["TEMPLATES"]


TEMPLATES = _load_templates()

# ── Supported node types (from engine.py) ──

SUPPORTED_NODE_TYPES = {
    "trigger", "ai_action", "ai_decision", "condition", "output",
    "email_send", "slack", "discord", "google_sheets", "code",
    "loop", "filter", "switch", "merge", "split",
    "set_variable", "json_parse", "text_template", "math",
    "formatter", "lookup_table", "sub_workflow", "error_handler",
    "logger", "database", "csv_parse", "delay",
    # Additional types used in templates
    "pdf_generate", "ai_extract", "ai_transform", "ai_summarize",
    "webhook", "http_request", "parallel", "wait",
}

VALID_CATEGORIES = {
    "customer-support", "content-moderation", "sales", "marketing",
    "engineering", "hr", "finance", "analytics", "legal", "product",
    "ecommerce", "education", "general", "operations", "it-ops",
    "data-analytics",
}

AI_NODE_TYPES = {"ai_action", "ai_decision", "ai_extract", "ai_transform", "ai_summarize"}

VALID_MODELS = {
    "claude-sonnet-4-20250514",
    "claude-3-haiku-20240307",
    "claude-3-5-sonnet-20241022",
    "claude-3-opus-20240229",
    "gpt-4o",
    "gpt-4o-mini",
    "gpt-3.5-turbo",
}


# ══════════════════════════════════════════════════════════════════════════════
# Template collection tests
# ══════════════════════════════════════════════════════════════════════════════


class TestTemplateCollection:
    """Tests about the template collection as a whole."""

    def test_templates_exist(self):
        """There should be a substantial number of templates."""
        assert len(TEMPLATES) >= 50, f"Expected at least 50 templates, got {len(TEMPLATES)}"

    def test_no_duplicate_names(self):
        """All template names should be unique."""
        names = [t["name"] for t in TEMPLATES]
        dupes = [n for n in names if names.count(n) > 1]
        assert len(dupes) == 0, f"Duplicate template names: {set(dupes)}"

    def test_multiple_categories_covered(self):
        """Templates should cover many different categories."""
        categories = {t["template_category"] for t in TEMPLATES}
        assert len(categories) >= 8, f"Expected at least 8 categories, got {len(categories)}: {categories}"

    def test_all_categories_valid(self):
        """Every template category should be a known valid category."""
        for t in TEMPLATES:
            assert t["template_category"] in VALID_CATEGORIES, \
                f"Template '{t['name']}' has invalid category '{t['template_category']}'"

    def test_diverse_node_types_used(self):
        """Templates collectively should use many different node types."""
        all_types = set()
        for t in TEMPLATES:
            for node in t["canvas_data"]["nodes"]:
                all_types.add(node["data"]["type"])
        assert len(all_types) >= 10, f"Expected at least 10 node types, got {len(all_types)}: {all_types}"

    def test_some_templates_have_hitl(self):
        """At least some templates should have human-in-the-loop approval gates."""
        hitl_count = 0
        for t in TEMPLATES:
            for node in t["canvas_data"]["nodes"]:
                if node["data"].get("requiresApproval"):
                    hitl_count += 1
                    break
        assert hitl_count >= 5, f"Expected at least 5 templates with HITL, got {hitl_count}"


# ══════════════════════════════════════════════════════════════════════════════
# Per-template structural validation
# ══════════════════════════════════════════════════════════════════════════════


def template_ids():
    """Generate test IDs from template names."""
    return [t["name"] for t in TEMPLATES]


@pytest.fixture(params=TEMPLATES, ids=template_ids())
def template(request):
    return request.param


class TestTemplateStructure:
    """Structural validation for each individual template."""

    def test_has_required_fields(self, template):
        """Every template must have all required top-level fields."""
        required = {"name", "description", "template_category", "budget_limit_per_run", "monthly_budget", "canvas_data"}
        missing = required - set(template.keys())
        assert not missing, f"Template '{template['name']}' missing fields: {missing}"

    def test_name_not_empty(self, template):
        """Template name should not be empty."""
        assert len(template["name"].strip()) > 0

    def test_description_not_empty(self, template):
        """Template description should be meaningful."""
        assert len(template["description"].strip()) >= 20, \
            f"Template '{template['name']}' description too short: '{template['description']}'"

    def test_budget_limit_positive(self, template):
        """Budget limit per run should be a positive number."""
        assert template["budget_limit_per_run"] > 0, \
            f"Template '{template['name']}' has non-positive budget_limit_per_run"

    def test_monthly_budget_positive(self, template):
        """Monthly budget should be a positive number."""
        assert template["monthly_budget"] > 0, \
            f"Template '{template['name']}' has non-positive monthly_budget"

    def test_monthly_budget_greater_than_per_run(self, template):
        """Monthly budget should be greater than per-run limit (allows multiple runs)."""
        assert template["monthly_budget"] >= template["budget_limit_per_run"], \
            f"Template '{template['name']}': monthly_budget ({template['monthly_budget']}) < budget_limit_per_run ({template['budget_limit_per_run']})"

    def test_budget_limits_realistic(self, template):
        """Budget limits should be realistic (not excessively high)."""
        assert template["budget_limit_per_run"] <= 5.0, \
            f"Template '{template['name']}' has unrealistic budget_limit_per_run: {template['budget_limit_per_run']}"
        assert template["monthly_budget"] <= 500.0, \
            f"Template '{template['name']}' has unrealistic monthly_budget: {template['monthly_budget']}"


class TestCanvasData:
    """Validate the canvas_data structure for each template."""

    def test_has_nodes_and_edges(self, template):
        """Canvas data must have both nodes and edges arrays."""
        cd = template["canvas_data"]
        assert "nodes" in cd, f"Template '{template['name']}' missing nodes"
        assert "edges" in cd, f"Template '{template['name']}' missing edges"
        assert isinstance(cd["nodes"], list)
        assert isinstance(cd["edges"], list)

    def test_has_minimum_nodes(self, template):
        """Every template should have at least 2 nodes (trigger + output)."""
        nodes = template["canvas_data"]["nodes"]
        assert len(nodes) >= 2, \
            f"Template '{template['name']}' has only {len(nodes)} nodes"

    def test_has_at_least_one_edge(self, template):
        """Every template should have at least 1 edge."""
        edges = template["canvas_data"]["edges"]
        assert len(edges) >= 1, \
            f"Template '{template['name']}' has no edges"

    def test_edge_count_matches_flow(self, template):
        """Number of edges should be nodes-1 for linear flow (or more for branching)."""
        nodes = template["canvas_data"]["nodes"]
        edges = template["canvas_data"]["edges"]
        # Minimum edges needed is nodes-1 for a connected graph
        assert len(edges) >= len(nodes) - 1, \
            f"Template '{template['name']}': {len(edges)} edges for {len(nodes)} nodes (need at least {len(nodes)-1})"


class TestNodeValidation:
    """Validate each node within templates."""

    def test_all_node_ids_unique(self, template):
        """All node IDs within a template must be unique."""
        nodes = template["canvas_data"]["nodes"]
        ids = [n["id"] for n in nodes]
        dupes = [nid for nid in ids if ids.count(nid) > 1]
        assert not dupes, f"Template '{template['name']}' has duplicate node IDs: {set(dupes)}"

    def test_all_edge_ids_unique(self, template):
        """All edge IDs within a template must be unique."""
        edges = template["canvas_data"]["edges"]
        ids = [e["id"] for e in edges]
        dupes = [eid for eid in ids if ids.count(eid) > 1]
        assert not dupes, f"Template '{template['name']}' has duplicate edge IDs: {set(dupes)}"

    def test_nodes_have_required_fields(self, template):
        """Every node must have id, type, position, and data."""
        for node in template["canvas_data"]["nodes"]:
            assert "id" in node, f"Template '{template['name']}': node missing 'id'"
            assert "type" in node, f"Template '{template['name']}': node {node.get('id')} missing 'type'"
            assert "position" in node, f"Template '{template['name']}': node {node['id']} missing 'position'"
            assert "data" in node, f"Template '{template['name']}': node {node['id']} missing 'data'"

    def test_positions_are_valid(self, template):
        """Node positions must have numeric x and y."""
        for node in template["canvas_data"]["nodes"]:
            pos = node["position"]
            assert "x" in pos, f"Template '{template['name']}': node {node['id']} position missing 'x'"
            assert "y" in pos, f"Template '{template['name']}': node {node['id']} position missing 'y'"
            assert isinstance(pos["x"], (int, float))
            assert isinstance(pos["y"], (int, float))

    def test_node_data_has_type(self, template):
        """Every node's data must have a 'type' field."""
        for node in template["canvas_data"]["nodes"]:
            assert "type" in node["data"], \
                f"Template '{template['name']}': node {node['id']} data missing 'type'"

    def test_node_data_has_label(self, template):
        """Every node's data must have a 'label' field."""
        for node in template["canvas_data"]["nodes"]:
            assert "label" in node["data"], \
                f"Template '{template['name']}': node {node['id']} data missing 'label'"

    def test_node_types_are_supported(self, template):
        """All node types used must be supported by the engine."""
        for node in template["canvas_data"]["nodes"]:
            node_type = node["data"]["type"]
            assert node_type in SUPPORTED_NODE_TYPES, \
                f"Template '{template['name']}': node {node['id']} has unsupported type '{node_type}'"

    def test_react_flow_type_is_custom(self, template):
        """All nodes should have type='custom' for React Flow."""
        for node in template["canvas_data"]["nodes"]:
            assert node["type"] == "custom", \
                f"Template '{template['name']}': node {node['id']} has React Flow type '{node['type']}' instead of 'custom'"

    def test_starts_with_trigger(self, template):
        """First node in every template should be a trigger."""
        first_node = template["canvas_data"]["nodes"][0]
        assert first_node["data"]["type"] == "trigger", \
            f"Template '{template['name']}' starts with '{first_node['data']['type']}' instead of 'trigger'"

    def test_ends_with_output(self, template):
        """Last node in every template should be an output."""
        last_node = template["canvas_data"]["nodes"][-1]
        assert last_node["data"]["type"] == "output", \
            f"Template '{template['name']}' ends with '{last_node['data']['type']}' instead of 'output'"


class TestEdgeValidation:
    """Validate edges reference existing nodes."""

    def test_edges_reference_existing_nodes(self, template):
        """Every edge source and target must reference an existing node ID."""
        node_ids = {n["id"] for n in template["canvas_data"]["nodes"]}
        for edge in template["canvas_data"]["edges"]:
            assert edge["source"] in node_ids, \
                f"Template '{template['name']}': edge {edge['id']} source '{edge['source']}' not found in nodes"
            assert edge["target"] in node_ids, \
                f"Template '{template['name']}': edge {edge['id']} target '{edge['target']}' not found in nodes"

    def test_edges_have_required_fields(self, template):
        """Every edge must have id, source, and target."""
        for edge in template["canvas_data"]["edges"]:
            assert "id" in edge, f"Template '{template['name']}': edge missing 'id'"
            assert "source" in edge, f"Template '{template['name']}': edge {edge.get('id')} missing 'source'"
            assert "target" in edge, f"Template '{template['name']}': edge {edge.get('id')} missing 'target'"

    def test_no_self_loops(self, template):
        """No edge should connect a node to itself."""
        for edge in template["canvas_data"]["edges"]:
            assert edge["source"] != edge["target"], \
                f"Template '{template['name']}': edge {edge['id']} is a self-loop on '{edge['source']}'"

    def test_no_duplicate_edges(self, template):
        """No two edges should have the same source→target pair."""
        edges = template["canvas_data"]["edges"]
        pairs = [(e["source"], e["target"]) for e in edges]
        seen = set()
        for pair in pairs:
            assert pair not in seen, \
                f"Template '{template['name']}': duplicate edge {pair[0]} → {pair[1]}"
            seen.add(pair)

    def test_no_orphaned_nodes(self, template):
        """Every non-trigger node should be a target of at least one edge.
        Every non-output node should be a source of at least one edge."""
        nodes = template["canvas_data"]["nodes"]
        edges = template["canvas_data"]["edges"]

        sources = {e["source"] for e in edges}
        targets = {e["target"] for e in edges}

        for node in nodes:
            ntype = node["data"]["type"]
            nid = node["id"]

            if ntype != "trigger":
                assert nid in targets, \
                    f"Template '{template['name']}': node '{nid}' ({ntype}) has no incoming edge"

            if ntype != "output":
                assert nid in sources, \
                    f"Template '{template['name']}': node '{nid}' ({ntype}) has no outgoing edge"

    def test_trigger_has_no_incoming(self, template):
        """Trigger node should not have any incoming edges."""
        trigger_id = template["canvas_data"]["nodes"][0]["id"]
        targets = {e["target"] for e in template["canvas_data"]["edges"]}
        assert trigger_id not in targets, \
            f"Template '{template['name']}': trigger node has incoming edges"


class TestAINodeValidation:
    """Validate AI-specific node fields."""

    def test_ai_nodes_have_prompt(self, template):
        """AI action/decision nodes must have a prompt."""
        for node in template["canvas_data"]["nodes"]:
            if node["data"]["type"] in AI_NODE_TYPES:
                assert "prompt" in node["data"] and node["data"]["prompt"], \
                    f"Template '{template['name']}': AI node {node['id']} missing 'prompt'"

    def test_ai_nodes_have_model(self, template):
        """AI nodes must specify a model."""
        for node in template["canvas_data"]["nodes"]:
            if node["data"]["type"] in AI_NODE_TYPES:
                assert "model" in node["data"] and node["data"]["model"], \
                    f"Template '{template['name']}': AI node {node['id']} missing 'model'"

    def test_ai_nodes_use_valid_models(self, template):
        """AI nodes must use a known model identifier."""
        for node in template["canvas_data"]["nodes"]:
            if node["data"]["type"] in AI_NODE_TYPES and "model" in node["data"]:
                model = node["data"]["model"]
                assert model in VALID_MODELS, \
                    f"Template '{template['name']}': AI node {node['id']} uses unknown model '{model}'"

    def test_ai_nodes_have_max_tokens(self, template):
        """AI nodes should specify maxTokens."""
        for node in template["canvas_data"]["nodes"]:
            if node["data"]["type"] in AI_NODE_TYPES:
                assert "maxTokens" in node["data"], \
                    f"Template '{template['name']}': AI node {node['id']} missing 'maxTokens'"
                assert node["data"]["maxTokens"] > 0, \
                    f"Template '{template['name']}': AI node {node['id']} maxTokens must be positive"

    def test_ai_prompts_are_meaningful(self, template):
        """AI prompts should be substantial (>20 chars)."""
        for node in template["canvas_data"]["nodes"]:
            if node["data"]["type"] in AI_NODE_TYPES and "prompt" in node["data"]:
                prompt = node["data"]["prompt"]
                assert len(prompt) >= 20, \
                    f"Template '{template['name']}': AI node {node['id']} prompt too short: '{prompt}'"

    def test_hitl_nodes_have_approval_message(self, template):
        """Nodes with requiresApproval should have an approvalMessage."""
        for node in template["canvas_data"]["nodes"]:
            if node["data"].get("requiresApproval"):
                assert "approvalMessage" in node["data"] and node["data"]["approvalMessage"], \
                    f"Template '{template['name']}': HITL node {node['id']} missing 'approvalMessage'"


class TestGraphConnectivity:
    """Validate the workflow graph is properly connected."""

    def test_all_nodes_reachable_from_trigger(self, template):
        """All nodes should be reachable from the trigger node via edges."""
        nodes = template["canvas_data"]["nodes"]
        edges = template["canvas_data"]["edges"]

        # Build adjacency list
        adj = {}
        for node in nodes:
            adj[node["id"]] = []
        for edge in edges:
            adj[edge["source"]].append(edge["target"])

        # BFS from trigger
        trigger_id = nodes[0]["id"]
        visited = set()
        queue = [trigger_id]
        while queue:
            current = queue.pop(0)
            if current in visited:
                continue
            visited.add(current)
            for neighbor in adj.get(current, []):
                if neighbor not in visited:
                    queue.append(neighbor)

        all_ids = {n["id"] for n in nodes}
        unreachable = all_ids - visited
        assert not unreachable, \
            f"Template '{template['name']}': nodes not reachable from trigger: {unreachable}"

    def test_output_reachable_from_trigger(self, template):
        """There must be a path from the trigger to the output node."""
        nodes = template["canvas_data"]["nodes"]
        edges = template["canvas_data"]["edges"]

        trigger_id = nodes[0]["id"]
        output_id = nodes[-1]["id"]

        # BFS from trigger
        adj = {}
        for node in nodes:
            adj[node["id"]] = []
        for edge in edges:
            adj[edge["source"]].append(edge["target"])

        visited = set()
        queue = [trigger_id]
        while queue:
            current = queue.pop(0)
            if current == output_id:
                return  # found path
            if current in visited:
                continue
            visited.add(current)
            for neighbor in adj.get(current, []):
                queue.append(neighbor)

        pytest.fail(f"Template '{template['name']}': no path from trigger to output")


# ══════════════════════════════════════════════════════════════════════════════
# Template cloning simulation
# ══════════════════════════════════════════════════════════════════════════════


class TestTemplateCloning:
    """Test that templates can be cloned correctly."""

    def test_canvas_data_is_serializable(self, template):
        """Canvas data should be JSON-serializable (no special Python objects)."""
        import json
        try:
            serialized = json.dumps(template["canvas_data"])
            deserialized = json.loads(serialized)
            assert deserialized == template["canvas_data"]
        except (TypeError, ValueError) as e:
            pytest.fail(f"Template '{template['name']}' canvas_data not JSON-serializable: {e}")

    def test_canvas_data_deep_copy_safe(self, template):
        """Canvas data should be safely deep-copyable."""
        import copy
        clone = copy.deepcopy(template["canvas_data"])
        # Modify clone to ensure independence
        clone["nodes"][0]["id"] = "modified-id"
        assert template["canvas_data"]["nodes"][0]["id"] != "modified-id"
