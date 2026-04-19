"""Phase 2 cross-cutting smoke test — skipped until S1–S5 merge.

This file exists in S6 so the coordinator has one obvious place to
flip the ``@pytest.mark.skip`` off once the other sessions have landed.
The scenarios here exercise the **intersection** between tracks; any
single-track regression test belongs in that track's own test file.

When the skip is removed, these scenarios should pass end-to-end:

1. **Happy path** — authenticated MCP client hits ``tools/list``,
   calls a read-only tool, sees the audit row, sees a ledger row with
   a valid ``previous_hash`` chain.
2. **Escalation replay** — a write tool with approval required fires
   once, creates an IdempotentExecution + Escalation, the approver
   clicks approve twice, only one execution + ledger row lands.
3. **Duplicate idempotency key** — same key twice returns the stored
   result with ``replayed: true`` on call two.
4. **Budget reservation** — N concurrent write tools against a tight
   cap; exactly ``floor(cap / cost)`` succeed.
5. **Callback SSRF** — registering ``http://169.254.169.254/`` is
   rejected with 400.
6. **Redaction** — a refund with a fake PAN lands in the ledger as
   ``[REDACTED:pan]``.

Every scenario leans on the harness fixtures in ``tests/harness``;
that's the whole point of S6 merging first.
"""

from __future__ import annotations

import pytest


pytestmark = pytest.mark.skip(reason="Phase 2 — unblocks after S1–S5 merge")


@pytest.mark.asyncio
async def test_phase2_happy_path_mcp_tool_call(db_session, harness_mcp_client):
    """Authenticated tool call lands audit + ledger rows with a valid chain."""
    # TODO(phase-2): call tools/list, then tools/call on a read-only
    # tool, assert the audit row + ledger row exist and the ledger's
    # previous_hash matches the prior row for the user.
    raise NotImplementedError("phase-2")


@pytest.mark.asyncio
async def test_phase2_escalation_replay_is_idempotent(db_session, harness_mcp_client):
    """Two rapid approvals on one escalation produce one execution."""
    # TODO(phase-2): create an escalation via a write-tool call,
    # call the approval endpoint twice concurrently, assert exactly
    # one IdempotentExecution flips to succeeded and one ledger row
    # lands.
    raise NotImplementedError("phase-2")


@pytest.mark.asyncio
async def test_phase2_duplicate_idempotency_key_replays(db_session, harness_mcp_client):
    """Same key + same args returns the stored result with replayed=true."""
    # TODO(phase-2): call a write tool with key "abc", observe success,
    # call it again with same key + args, assert result["replayed"] is
    # True and no second adapter invocation happened.
    raise NotImplementedError("phase-2")


@pytest.mark.asyncio
async def test_phase2_concurrent_budget_reservations(db_session, harness_mcp_client):
    """N concurrent refunds against a tight cap: exactly floor(cap/cost) win."""
    # TODO(phase-2): set budget cap = $10, fire 10 concurrent $1.20
    # refunds via adversarial.race(), assert exactly 8 succeed and 2
    # return "budget exceeded" without over-spend.
    raise NotImplementedError("phase-2")


@pytest.mark.asyncio
async def test_phase2_callback_ssrf_rejected(harness_mcp_client):
    """Registering an SSRF URL against the callback endpoint returns 400."""
    # TODO(phase-2): POST /api/callbacks with url="http://169.254.169.254/"
    # assert 400. Import SSRF_URLS from adversarial and parametrize.
    raise NotImplementedError("phase-2")


@pytest.mark.asyncio
async def test_phase2_redaction_covers_ledger_write(db_session, harness_mcp_client):
    """A refund with a card_number lands redacted in the ledger."""
    # TODO(phase-2): call payments.refund with args containing a fake
    # PAN, select the AccountabilityLedger row, assert the PAN is
    # "[REDACTED:pan]" and the original is nowhere in action_detail.
    raise NotImplementedError("phase-2")
