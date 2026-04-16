"""
Honesty audit tests — verify marketing claims match backend reality.

These tests run offline (no server needed) and validate that:
1. SHA-256 tamper-evident ledger actually works
2. Encryption round-trip works
3. Integration catalog only marks working apps as available
4. Marketing text doesn't contain false claims
5. Model counts match between docs and backend
6. No HIPAA claims in user-facing pages
7. New features (evidence, discovery, search, anomaly) are structurally sound

Usage:
  cd /path/to/zapier
  python -m pytest tests/test_honesty.py -v
  # or without pytest:
  python tests/test_honesty.py
"""

import ast
import hashlib
import json
import os
import re
import sys
import unittest

# Add backend to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))


class TestSHA256TamperEvidentLedger(unittest.TestCase):
    """Verify the SHA-256 tamper-evident ledger claim is real."""

    def test_compute_integrity_hash_returns_sha256(self):
        from governance_engine import compute_integrity_hash
        entry = {
            "id": "test-123",
            "agent_id": "agent-456",
            "action_type": "api_call",
            "action_detail": {"key": "value"},
            "authorization_result": "authorized",
            "cost_usd": 0.05,
            "created_at": "2026-04-15T12:00:00",
        }
        h = compute_integrity_hash(entry)
        # Must be a 64-char hex string (SHA-256)
        self.assertEqual(len(h), 64)
        self.assertTrue(all(c in '0123456789abcdef' for c in h))

    def test_integrity_hash_is_deterministic(self):
        from governance_engine import compute_integrity_hash
        entry = {
            "id": "test-123",
            "agent_id": "agent-456",
            "action_type": "api_call",
            "action_detail": {"key": "value"},
            "authorization_result": "authorized",
            "cost_usd": 0.05,
            "created_at": "2026-04-15T12:00:00",
        }
        h1 = compute_integrity_hash(entry)
        h2 = compute_integrity_hash(entry)
        self.assertEqual(h1, h2, "Same input must produce same hash")

    def test_integrity_hash_detects_tampering(self):
        from governance_engine import compute_integrity_hash
        entry = {
            "id": "test-123",
            "agent_id": "agent-456",
            "action_type": "api_call",
            "action_detail": {"key": "value"},
            "authorization_result": "authorized",
            "cost_usd": 0.05,
            "created_at": "2026-04-15T12:00:00",
        }
        original_hash = compute_integrity_hash(entry)

        # Tamper with the result
        tampered = dict(entry)
        tampered["authorization_result"] = "denied"
        tampered_hash = compute_integrity_hash(tampered)

        self.assertNotEqual(original_hash, tampered_hash,
                            "Changing authorization_result must change the hash")

    def test_integrity_hash_detects_cost_tampering(self):
        from governance_engine import compute_integrity_hash
        entry = {
            "id": "test-123",
            "agent_id": "agent-456",
            "action_type": "api_call",
            "action_detail": {},
            "authorization_result": "authorized",
            "cost_usd": 0.05,
            "created_at": "2026-04-15T12:00:00",
        }
        original = compute_integrity_hash(entry)

        tampered = dict(entry)
        tampered["cost_usd"] = 500.00
        tampered_hash = compute_integrity_hash(tampered)

        self.assertNotEqual(original, tampered_hash,
                            "Changing cost must change the hash")

    def test_verify_integrity_function(self):
        from governance_engine import compute_integrity_hash, verify_integrity
        entry = {
            "id": "test-123",
            "agent_id": "agent-456",
            "action_type": "api_call",
            "action_detail": {},
            "authorization_result": "authorized",
            "cost_usd": 0.05,
            "created_at": "2026-04-15T12:00:00",
        }
        entry["integrity_hash"] = compute_integrity_hash(entry)
        self.assertTrue(verify_integrity(entry))

        # Tamper
        entry["cost_usd"] = 999.99
        self.assertFalse(verify_integrity(entry))

    def test_compute_input_hash(self):
        from governance_engine import compute_input_hash
        detail = {"action": "send_email", "to": "user@example.com"}
        h = compute_input_hash(detail)
        self.assertEqual(len(h), 64)
        # Same input = same hash
        self.assertEqual(h, compute_input_hash(detail))
        # Different input = different hash
        detail2 = {"action": "send_email", "to": "other@example.com"}
        self.assertNotEqual(h, compute_input_hash(detail2))


class TestEncryption(unittest.TestCase):
    """Verify encryption at rest claim is real."""

    def test_encrypt_decrypt_roundtrip(self):
        from encryption import encrypt_value, decrypt_value
        secret = "sk-ant-api03-very-secret-key-1234567890"
        encrypted = encrypt_value(secret)
        self.assertNotEqual(encrypted, secret, "Encrypted value must differ from plaintext")
        decrypted = decrypt_value(encrypted)
        self.assertEqual(decrypted, secret, "Decrypted value must match original")

    def test_encryption_uses_sha256_key_derivation(self):
        from encryption import _get_key
        key = _get_key()
        self.assertEqual(len(key), 32, "Key must be 32 bytes (SHA-256 output)")

    def test_encrypted_values_are_different_each_time(self):
        from encryption import encrypt_value
        secret = "test-secret"
        e1 = encrypt_value(secret)
        e2 = encrypt_value(secret)
        # Fernet uses random IV, so same plaintext gives different ciphertext
        self.assertNotEqual(e1, e2, "Fernet should produce unique ciphertexts")

    def test_cannot_decrypt_tampered_ciphertext(self):
        from encryption import encrypt_value, decrypt_value
        encrypted = encrypt_value("secret")
        # Tamper with ciphertext
        tampered = encrypted[:-4] + "XXXX"
        with self.assertRaises(Exception):
            decrypt_value(tampered)


class TestIntegrationCatalogHonesty(unittest.TestCase):
    """Verify integration catalog only marks working apps as available."""

    def test_default_is_unavailable(self):
        from integrations_catalog import AppDefinition
        app = AppDefinition(
            id="test", name="Test", description="Test",
            category="Test", icon_url="", color="#000",
            auth_type="api_key",
        )
        self.assertFalse(app.is_available, "Default is_available must be False")

    def test_available_apps_are_implemented(self):
        from integrations_catalog import APP_CATALOG
        available = [a for a in APP_CATALOG if a.is_available]
        available_ids = {a.id for a in available}

        # These are the apps with actual handlers in engine.py
        implemented = {"slack", "discord", "gmail", "outlook", "google_sheets"}

        self.assertEqual(available_ids, implemented,
                         f"Available apps must match implemented ones. "
                         f"Available: {available_ids}, Implemented: {implemented}")

    def test_most_apps_are_coming_soon(self):
        from integrations_catalog import APP_CATALOG
        total = len(APP_CATALOG)
        available = sum(1 for a in APP_CATALOG if a.is_available)
        coming_soon = total - available

        self.assertEqual(available, 5, "Exactly 5 apps should be available")
        self.assertGreater(coming_soon, 200, "Most apps should be coming soon")

    def test_all_apps_have_required_fields(self):
        from integrations_catalog import APP_CATALOG
        for app in APP_CATALOG:
            self.assertTrue(app.id, f"App missing id")
            self.assertTrue(app.name, f"App {app.id} missing name")
            self.assertTrue(app.category, f"App {app.id} missing category")
            self.assertIn(app.auth_type, ("oauth2", "api_key", "webhook", "none"),
                          f"App {app.id} has invalid auth_type: {app.auth_type}")


class TestModelCounts(unittest.TestCase):
    """Verify model counts match between marketing and backend."""

    def test_model_count_matches_docs_claim(self):
        from ai_service import PRICING
        # Docs claim "25 models" — verify
        self.assertEqual(len(PRICING), 25,
                         f"Backend has {len(PRICING)} models but docs claim 25")

    def test_all_advertised_models_exist(self):
        from ai_service import PRICING
        # Models listed on GettingStarted.tsx
        advertised = [
            "claude-opus-4-20250514", "claude-sonnet-4-20250514",
            "claude-sonnet-4.5-20260301", "claude-haiku-4.5-20260301",
            "gpt-4.1", "gpt-4.1-mini", "gpt-4o", "gpt-4o-mini", "o3", "o4-mini",
            "gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash",
        ]
        for model in advertised:
            self.assertIn(model, PRICING,
                          f"Advertised model '{model}' not found in PRICING dict")

    def test_all_models_have_valid_pricing(self):
        from ai_service import PRICING
        for model, prices in PRICING.items():
            self.assertIn("input", prices, f"{model} missing input price")
            self.assertIn("output", prices, f"{model} missing output price")
            self.assertGreater(prices["input"], 0, f"{model} input price must be positive")
            self.assertGreater(prices["output"], 0, f"{model} output price must be positive")


class TestNoHIPAAClaims(unittest.TestCase):
    """Verify HIPAA is not claimed in any user-facing marketing pages."""

    MARKETING_FILES = [
        "src/pages/LandingPage.tsx",
        "src/pages/landing/FeaturesPage.tsx",
        "src/pages/landing/PricingPage.tsx",
        "src/pages/landing/HowItWorksPage.tsx",
        "src/components/common/Footer.tsx",
        "src/pages/docs/GettingStarted.tsx",
        "src/pages/docs/Integrations.tsx",
        "src/pages/docs/CostControl.tsx",
        "src/pages/docs/WorkflowBuilder.tsx",
        "src/pages/CompliancePage.tsx",
        "backend/seo.py",
    ]

    def test_no_hipaa_in_marketing(self):
        root = os.path.join(os.path.dirname(__file__), '..')
        for rel_path in self.MARKETING_FILES:
            path = os.path.join(root, rel_path)
            if not os.path.exists(path):
                continue
            with open(path, 'r') as f:
                content = f.read()
            # Allow HIPAA in code comments or variable names, but not in strings
            # Simple check: look for HIPAA in string literals
            matches = re.findall(r'["\']([^"\']*HIPAA[^"\']*)["\']', content, re.IGNORECASE)
            self.assertEqual(len(matches), 0,
                             f"HIPAA found in {rel_path}: {matches}")


class TestNoImmutableClaims(unittest.TestCase):
    """Verify 'immutable' is not used (should be 'tamper-evident')."""

    MARKETING_FILES = [
        "src/pages/LandingPage.tsx",
        "src/pages/landing/FeaturesPage.tsx",
        "src/pages/landing/HowItWorksPage.tsx",
    ]

    def test_no_immutable_claims(self):
        root = os.path.join(os.path.dirname(__file__), '..')
        for rel_path in self.MARKETING_FILES:
            path = os.path.join(root, rel_path)
            if not os.path.exists(path):
                continue
            with open(path, 'r') as f:
                content = f.read()
            matches = re.findall(r'["\']([^"\']*[Ii]mmutable[^"\']*)["\']', content)
            self.assertEqual(len(matches), 0,
                             f"'Immutable' found in {rel_path}: {matches}")


class TestNewFeatureModules(unittest.TestCase):
    """Verify new feature modules are syntactically valid and have correct structure."""

    FEATURE_FILES = [
        "backend/routes_evidence.py",
        "backend/routes_discovery.py",
        "backend/routes_semantic_search.py",
        "backend/routes_anomaly.py",
    ]

    def test_all_files_parse(self):
        root = os.path.join(os.path.dirname(__file__), '..')
        for rel_path in self.FEATURE_FILES:
            path = os.path.join(root, rel_path)
            with open(path, 'r') as f:
                source = f.read()
            try:
                ast.parse(source)
            except SyntaxError as e:
                self.fail(f"Syntax error in {rel_path}: {e}")

    def test_all_files_have_router(self):
        root = os.path.join(os.path.dirname(__file__), '..')
        for rel_path in self.FEATURE_FILES:
            path = os.path.join(root, rel_path)
            with open(path, 'r') as f:
                source = f.read()
            self.assertIn("router = APIRouter(", source,
                          f"{rel_path} missing APIRouter")

    def test_all_routers_registered_in_main(self):
        root = os.path.join(os.path.dirname(__file__), '..')
        with open(os.path.join(root, 'backend', 'main.py'), 'r') as f:
            main_source = f.read()

        expected_imports = [
            "from routes_evidence import router as evidence_router",
            "from routes_discovery import router as discovery_router",
            "from routes_semantic_search import router as semantic_search_router",
            "from routes_anomaly import router as anomaly_router",
        ]
        expected_includes = [
            "app.include_router(evidence_router)",
            "app.include_router(discovery_router)",
            "app.include_router(semantic_search_router)",
            "app.include_router(anomaly_router)",
        ]
        for imp in expected_imports:
            self.assertIn(imp, main_source, f"Missing import in main.py: {imp}")
        for inc in expected_includes:
            self.assertIn(inc, main_source, f"Missing include_router in main.py: {inc}")

    def test_no_reference_to_nonexistent_model_fields(self):
        """Verify new files don't reference Agent.description, Agent.platform,
        Agent.scope_id, Integration.app_id, or Policy (should be GovernancePolicy)."""
        root = os.path.join(os.path.dirname(__file__), '..')
        bad_patterns = [
            (r'agent\.description', "Agent has no 'description' field (use 'goal')"),
            (r'agent\.platform', "Agent has no 'platform' field"),
            (r'Agent\.scope_id', "Agent has no 'scope_id' field"),
            (r'integ\.app_id', "Integration has no 'app_id' field (use 'provider')"),
            (r'integ\.app_name', "Integration has no 'app_name' field"),
            (r'from models import.*\bPolicy\b', "Model is 'GovernancePolicy', not 'Policy'"),
        ]
        for rel_path in self.FEATURE_FILES:
            path = os.path.join(root, rel_path)
            with open(path, 'r') as f:
                source = f.read()
            for pattern, msg in bad_patterns:
                matches = re.findall(pattern, source)
                self.assertEqual(len(matches), 0,
                                 f"{rel_path}: {msg} (found: {matches})")


class TestAnomalyDetectionMath(unittest.TestCase):
    """Verify anomaly detection statistical functions work correctly."""

    def test_mean(self):
        sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))
        from routes_anomaly import _mean
        self.assertAlmostEqual(_mean([1, 2, 3, 4, 5]), 3.0)
        self.assertAlmostEqual(_mean([10]), 10.0)
        self.assertAlmostEqual(_mean([]), 0.0)

    def test_stddev(self):
        from routes_anomaly import _stddev
        # Sample stddev (Bessel's correction, n-1 denominator)
        self.assertAlmostEqual(_stddev([2, 4, 4, 4, 5, 5, 7, 9]), 2.138, places=2)
        self.assertAlmostEqual(_stddev([1]), 0.0)
        self.assertAlmostEqual(_stddev([]), 0.0)

    def test_z_score(self):
        from routes_anomaly import _z_score
        # 2 standard deviations above mean
        self.assertAlmostEqual(_z_score(12.0, 10.0, 1.0), 2.0)
        # Exactly at mean
        self.assertAlmostEqual(_z_score(10.0, 10.0, 1.0), 0.0)
        # Zero stddev should return 0 (not divide by zero)
        self.assertAlmostEqual(_z_score(10.0, 5.0, 0.0), 0.0)

    def test_iqr_bounds(self):
        from routes_anomaly import _iqr_bounds
        values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
        lower, upper = _iqr_bounds(values)
        # Q1=3.5, Q3=9.5, IQR=6, lower=-5.5, upper=18.5
        self.assertLess(lower, 0)
        self.assertGreater(upper, 12)

    def test_iqr_bounds_small_sample(self):
        from routes_anomaly import _iqr_bounds
        lower, upper = _iqr_bounds([1, 2])
        self.assertEqual(lower, 0.0)
        self.assertEqual(upper, float('inf'))


class TestEvidenceCollectionStructure(unittest.TestCase):
    """Verify evidence collection produces correctly structured output."""

    def test_evidence_module_has_all_collectors(self):
        import routes_evidence as ev
        collectors = [
            '_collect_audit_trail_evidence',
            '_collect_governance_ledger_evidence',
            '_collect_human_oversight_evidence',
            '_collect_access_control_evidence',
            '_collect_policy_enforcement_evidence',
            '_collect_risk_management_evidence',
            '_collect_encryption_evidence',
            '_collect_cost_governance_evidence',
        ]
        for name in collectors:
            self.assertTrue(hasattr(ev, name), f"Missing collector: {name}")

    def test_discovery_module_has_all_scanners(self):
        import routes_discovery as disc
        scanners = [
            '_scan_unregistered_agents',
            '_scan_ungoverned_agents',
            '_scan_ai_integrations',
            '_scan_byok_keys',
            '_scan_ai_workflows',
        ]
        for name in scanners:
            self.assertTrue(hasattr(disc, name), f"Missing scanner: {name}")

    def test_anomaly_module_has_all_detectors(self):
        import routes_anomaly as anom
        detectors = [
            '_detect_cost_anomalies',
            '_detect_volume_anomalies',
            '_detect_denial_anomalies',
            '_detect_off_hours_activity',
            '_detect_new_action_types',
        ]
        for name in detectors:
            self.assertTrue(hasattr(anom, name), f"Missing detector: {name}")


class TestSemanticSearchStructure(unittest.TestCase):
    """Verify semantic search has correct structure and fallback."""

    def test_search_module_has_endpoints(self):
        import routes_semantic_search as ss
        self.assertTrue(hasattr(ss, 'semantic_search'))
        self.assertTrue(hasattr(ss, 'rebuild_search_index'))
        self.assertTrue(hasattr(ss, '_keyword_fallback'))

    def test_search_module_has_indexers(self):
        import routes_semantic_search as ss
        indexers = [
            '_index_ledger_entries',
            '_index_audit_logs',
            '_index_agents',
            '_index_policies',
        ]
        for name in indexers:
            self.assertTrue(hasattr(ss, name), f"Missing indexer: {name}")


class TestComplianceFrameworks(unittest.TestCase):
    """Verify compliance frameworks match what's advertised."""

    def test_no_hipaa_framework(self):
        from routes_compliance import FRAMEWORK_DEFINITIONS
        self.assertNotIn("hipaa", FRAMEWORK_DEFINITIONS,
                         "HIPAA framework should not exist (we don't implement HIPAA)")

    def test_advertised_frameworks_exist(self):
        from routes_compliance import FRAMEWORK_DEFINITIONS
        expected = ["eu_ai_act", "nist_ai_rmf", "iso_42001", "colorado_sb24_205", "soc2", "gdpr"]
        for key in expected:
            self.assertIn(key, FRAMEWORK_DEFINITIONS,
                          f"Advertised framework '{key}' not in FRAMEWORK_DEFINITIONS")

    def test_frameworks_have_requirements(self):
        from routes_compliance import FRAMEWORK_DEFINITIONS
        for key, defn in FRAMEWORK_DEFINITIONS.items():
            self.assertIn("name", defn, f"{key} missing name")
            self.assertIn("requirements", defn, f"{key} missing requirements")
            self.assertGreater(len(defn["requirements"]), 0,
                               f"{key} has zero requirements")


class TestPolicyPacks(unittest.TestCase):
    """Verify policy packs are comprehensive and correctly structured."""

    def test_all_packs_exist(self):
        from routes_policy_packs import POLICY_PACKS
        expected = ["eu_ai_act", "nist_ai_rmf", "iso_42001", "soc2", "gdpr", "runtime_safety", "agentic_governance"]
        for key in expected:
            self.assertIn(key, POLICY_PACKS, f"Missing policy pack: {key}")

    def test_pack_policy_counts(self):
        from routes_policy_packs import POLICY_PACKS
        total = sum(len(p["policies"]) for p in POLICY_PACKS.values())
        self.assertGreaterEqual(total, 30, f"Expected 30+ policies across all packs, got {total}")

    def test_each_policy_has_required_fields(self):
        from routes_policy_packs import POLICY_PACKS
        required = {"name", "description", "policy_type", "severity", "enforcement_action", "config", "scope"}
        for pack_key, pack in POLICY_PACKS.items():
            for i, policy in enumerate(pack["policies"]):
                for field in required:
                    self.assertIn(field, policy,
                                  f"Pack '{pack_key}' policy #{i} missing '{field}'")

    def test_enforcement_actions_are_valid(self):
        from routes_policy_packs import POLICY_PACKS
        valid = {"block", "pause", "alert", "log"}
        for pack_key, pack in POLICY_PACKS.items():
            for policy in pack["policies"]:
                self.assertIn(policy["enforcement_action"], valid,
                              f"Pack '{pack_key}' policy '{policy['name']}' has invalid enforcement: {policy['enforcement_action']}")

    def test_policy_types_are_handled_in_engine(self):
        """Verify every policy_type used in packs has a handler in evaluate_policies."""
        from routes_policy_packs import POLICY_PACKS
        root = os.path.join(os.path.dirname(__file__), '..', 'backend')
        with open(os.path.join(root, 'governance_engine.py'), 'r') as f:
            engine_source = f.read()

        all_types = set()
        for pack in POLICY_PACKS.values():
            for policy in pack["policies"]:
                all_types.add(policy["policy_type"])

        for ptype in all_types:
            self.assertIn(f'policy.policy_type == "{ptype}"', engine_source,
                          f"Policy type '{ptype}' is used in packs but has no handler in evaluate_policies()")

    def test_stryda_unique_packs_exist(self):
        """Verify Stryda has packs Credo AI cannot offer (runtime enforcement)."""
        from routes_policy_packs import POLICY_PACKS
        self.assertIn("runtime_safety", POLICY_PACKS)
        self.assertIn("agentic_governance", POLICY_PACKS)
        # These should have no framework (Stryda-unique)
        self.assertIsNone(POLICY_PACKS["runtime_safety"]["framework"])
        self.assertIsNone(POLICY_PACKS["agentic_governance"]["framework"])


class TestRiskAssessmentDimensions(unittest.TestCase):
    """Verify risk assessment covers all 8 dimensions."""

    def test_all_dimensions_in_scoring(self):
        from routes_risk import _compute_risk_score
        info = {
            "name": "Test",
            "has_guardrails": False,
            "has_approval": False,
            "has_budget": False,
            "has_scope": False,
            "has_kill_switch": False,
            "has_audit_trail": True,
            "has_compliance_tags": False,
            "customer_facing": True,
            "data_classification": "restricted",
            "autonomy_level": "high",
        }
        score, factors, recommendations = _compute_risk_score(info)

        expected_dimensions = [
            "bias_fairness", "privacy", "security", "transparency",
            "operational", "regulatory", "autonomy", "data_sensitivity",
        ]
        for dim in expected_dimensions:
            self.assertIn(dim, factors, f"Missing risk dimension: {dim}")

    def test_max_risk_scenario(self):
        from routes_risk import _compute_risk_score
        worst_case = {
            "name": "Worst Case",
            "has_guardrails": False,
            "has_approval": False,
            "has_budget": False,
            "has_scope": False,
            "has_kill_switch": False,
            "has_audit_trail": False,
            "has_compliance_tags": False,
            "customer_facing": True,
            "data_classification": "restricted",
            "autonomy_level": "high",
        }
        score, factors, recommendations = _compute_risk_score(worst_case)
        self.assertGreater(score, 70, "Worst-case scenario should be high risk")
        self.assertGreater(len(recommendations), 5, "Should have many recommendations")

    def test_low_risk_scenario(self):
        from routes_risk import _compute_risk_score
        best_case = {
            "name": "Best Case",
            "has_guardrails": True,
            "has_approval": True,
            "has_budget": True,
            "has_scope": True,
            "has_kill_switch": True,
            "has_audit_trail": True,
            "has_compliance_tags": True,
            "customer_facing": False,
            "data_classification": "public",
            "autonomy_level": "low",
        }
        score, factors, recommendations = _compute_risk_score(best_case)
        self.assertLess(score, 10, "Best-case scenario should be very low risk")


class TestGovernanceEnforcementCoverage(unittest.TestCase):
    """Verify governance enforcement covers workflows, not just agents."""

    def test_workflow_governance_integration(self):
        """Verify engine.py calls evaluate_policies for AI workflow nodes."""
        root = os.path.join(os.path.dirname(__file__), '..', 'backend')
        with open(os.path.join(root, 'engine.py'), 'r') as f:
            source = f.read()
        self.assertIn("evaluate_policies", source,
                       "engine.py must call evaluate_policies for workflow governance")
        self.assertIn('system_type="workflow"', source,
                       "engine.py must pass system_type='workflow' to evaluate_policies")

    def test_pii_detection_integration(self):
        """Verify governance engine uses real PII detection, not just substring matching."""
        root = os.path.join(os.path.dirname(__file__), '..', 'backend')
        with open(os.path.join(root, 'governance_engine.py'), 'r') as f:
            source = f.read()
        self.assertIn("from guardrails import detect_pii", source,
                       "governance_engine must import real PII detection from guardrails")

    def test_compliance_policy_handler_exists(self):
        """Verify compliance policy type has enforcement code."""
        root = os.path.join(os.path.dirname(__file__), '..', 'backend')
        with open(os.path.join(root, 'governance_engine.py'), 'r') as f:
            source = f.read()
        self.assertIn('policy.policy_type == "compliance"', source,
                       "governance_engine must handle compliance policy type")

    def test_auto_kill_switch_exists(self):
        """Verify auto-kill switch is implemented for repeated violations."""
        root = os.path.join(os.path.dirname(__file__), '..', 'backend')
        with open(os.path.join(root, 'governance_engine.py'), 'r') as f:
            source = f.read()
        self.assertIn("agent_obj.kill_switch = True", source,
                       "governance_engine must implement auto-kill switch")


class TestPIIDetection(unittest.TestCase):
    """Verify PII detection from guardrails actually works."""

    def test_detect_email(self):
        from guardrails import detect_pii
        matches = detect_pii("Send to john@example.com please")
        types = [m.type for m in matches]
        self.assertIn("email", types)

    def test_detect_ssn(self):
        from guardrails import detect_pii
        matches = detect_pii("SSN is 123-45-6789")
        types = [m.type for m in matches]
        self.assertIn("ssn", types)

    def test_detect_credit_card(self):
        from guardrails import detect_pii
        matches = detect_pii("Card number: 4111-1111-1111-1111")
        types = [m.type for m in matches]
        self.assertIn("credit_card", types)

    def test_detect_phone(self):
        from guardrails import detect_pii
        matches = detect_pii("Call me at (555) 123-4567")
        types = [m.type for m in matches]
        self.assertIn("phone", types)

    def test_redact_pii(self):
        from guardrails import redact_pii
        text = "Email: test@example.com, SSN: 123-45-6789"
        redacted = redact_pii(text)
        self.assertNotIn("test@example.com", redacted)
        self.assertNotIn("123-45-6789", redacted)
        self.assertIn("[REDACTED_EMAIL]", redacted)
        self.assertIn("[REDACTED_SSN]", redacted)

    def test_clean_text_no_matches(self):
        from guardrails import detect_pii
        matches = detect_pii("This is a clean sentence with no PII.")
        self.assertEqual(len(matches), 0)


if __name__ == '__main__':
    unittest.main(verbosity=2)
