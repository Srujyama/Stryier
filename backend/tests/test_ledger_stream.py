"""SSE tail for the accountability ledger.

We drive ``ledger_stream_generator`` directly rather than through an HTTP
transport — ASGITransport buffers streaming responses and hangs the test
before the server's first yield escapes. The generator itself is the
unit of work we care about; the thin FastAPI wrapper just plumbs it into
``StreamingResponse``.

Contract pinned:

* Fresh subscriber on an empty chain → first frame is ``event: cursor``
  with ``last_id=None``.
* Row inserted after subscribe → arrives on the stream within a couple of
  poll cycles, with ``action_detail`` redacted so sensitive args never
  reach the wire.
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone

import pytest

import routes_ledger
from models import AccountabilityLedger, new_id
from tests.harness.fixtures import make_user


pytestmark = pytest.mark.asyncio


async def _never_disconnected() -> bool:
    return False


async def _collect(gen, *, max_frames: int, timeout: float) -> list[str]:
    """Pull up to ``max_frames`` frames from an SSE generator, bounded by
    ``timeout``. Closes the generator at the end so the underlying session
    is released deterministically."""
    frames: list[str] = []
    try:
        deadline = asyncio.get_event_loop().time() + timeout
        while len(frames) < max_frames:
            remaining = deadline - asyncio.get_event_loop().time()
            if remaining <= 0:
                break
            try:
                frame = await asyncio.wait_for(gen.__anext__(), timeout=remaining)
            except (asyncio.TimeoutError, StopAsyncIteration):
                break
            if frame.startswith(":"):
                continue  # keepalive comment — skip for counting.
            frames.append(frame)
    finally:
        await gen.aclose()
    return frames


async def test_stream_emits_cursor_on_empty_chain(db_session, monkeypatch):
    """A fresh subscriber on a user with zero ledger rows should get a
    cursor event carrying ``last_id=None`` — lets the client know the tail
    is ready and the baseline is empty.

    F25: the first frame on the wire is a 2KB padding comment that
    forces upstream LBs (CloudFront/ALB) to flush their buffers; the
    cursor event is the FIRST DATA event after that padding.
    """
    monkeypatch.setattr(routes_ledger, "_LEDGER_POLL_SECONDS", 0.05)

    user = await make_user(db_session)

    gen = routes_ledger.ledger_stream_generator(user.id, _never_disconnected)
    frames = await _collect(gen, max_frames=2, timeout=2.0)

    assert frames, "stream did not emit a cursor event"
    cursor_frame = next((f for f in frames if f.startswith("event: cursor")), None)
    assert cursor_frame is not None, f"no cursor event in {frames}"
    data_line = [ln for ln in cursor_frame.splitlines() if ln.startswith("data:")][0]
    payload = json.loads(data_line[len("data:"):].strip())
    assert payload == {"last_id": None}


async def test_stream_emits_new_ledger_rows(db_session, monkeypatch):
    """A row inserted after subscribe must arrive on the stream with
    redaction applied to ``action_detail``."""
    monkeypatch.setattr(routes_ledger, "_LEDGER_POLL_SECONDS", 0.05)

    user = await make_user(db_session)
    gen = routes_ledger.ledger_stream_generator(user.id, _never_disconnected)

    # Kick off a writer that lands a row shortly after subscribe.
    async def _insert_row():
        await asyncio.sleep(0.15)
        db_session.add(AccountabilityLedger(
            id=new_id(),
            user_id=user.id,
            agent_id="mcp:test",
            action_type="payments.refund",
            action_detail={
                "tool": "stripe.Refund.create",
                # A bearer-shaped value — redaction must scrub it.
                "authorization": "Bearer sk_live_deadbeefdeadbeefdeadbeef",
                "amount": 42,
            },
            authorization_result="authorized",
            authorization_reason="Action approved by scope rule",
            cost_usd=0.0,
            integrity_hash="x" * 64,
            previous_hash="0" * 64,
            created_at=datetime.now(timezone.utc),
        ))
        await db_session.commit()

    writer = asyncio.create_task(_insert_row())
    # First frame = cursor, second = the row we inserted.
    frames = await _collect(gen, max_frames=2, timeout=5.0)
    await writer

    assert len(frames) >= 2, f"expected >=2 frames, got {frames}"

    ledger_frame = next((f for f in frames if f.startswith("event: ledger")), None)
    assert ledger_frame, f"no ledger event seen in {frames}"
    data_line = [ln for ln in ledger_frame.splitlines() if ln.startswith("data:")][0]
    payload = json.loads(data_line[len("data:"):].strip())
    assert payload["action_type"] == "payments.refund"
    # Redaction must scrub the bearer-looking value — the stream is a live
    # debugging surface, not a secrets sink.
    detail_blob = json.dumps(payload["action_detail"])
    assert "sk_live_deadbeefdeadbeefdeadbeef" not in detail_blob, (
        f"stream leaked a sensitive value: {detail_blob}"
    )


async def test_stream_exits_when_client_disconnects(db_session, monkeypatch):
    """When ``is_disconnected`` flips to True the generator must return —
    otherwise every connection leaks a loop forever."""
    monkeypatch.setattr(routes_ledger, "_LEDGER_POLL_SECONDS", 0.02)
    user = await make_user(db_session)

    disconnected = {"flag": False}

    async def _check_disconnected() -> bool:
        return disconnected["flag"]

    gen = routes_ledger.ledger_stream_generator(user.id, _check_disconnected)
    # Burn the LB-flush padding (F25), then the cursor frame.
    padding = await gen.__anext__()
    assert padding.startswith(": ")  # SSE comment line
    cursor = await gen.__anext__()
    assert cursor.startswith("event: cursor")

    disconnected["flag"] = True

    # After disconnect flips, the next loop iteration must exit cleanly.
    with pytest.raises(StopAsyncIteration):
        # Give the loop one poll cycle to notice. 0.5s is comfortably more
        # than the 0.02s poll we monkeypatched above.
        await asyncio.wait_for(gen.__anext__(), timeout=1.0)
