"""Stryda SDK quickstart — runnable in 30 seconds.

Reads STRYDA_API_KEY from the environment, makes one governed tool call
against the live Stryda control plane, prints the decision + signed
attestation, and exits.

Usage::

    pip install stryda-sdk
    export STRYDA_API_KEY=stryda_live_...   # from /developers in the app
    python -m stryda_sdk.examples.quickstart
    # or:
    python packages/stryda-sdk-python/examples/quickstart.py

Override the host with STRYDA_BASE_URL when targeting self-hosted or a
preview deployment.

This script does NOT call any third-party API (no Stripe key, no OpenAI
key needed). It uses an ``example.demo`` tool name that any policy lets
through by default — the goal is to prove your key works end-to-end and
that you can read the attestation Stryda returns.
"""

from __future__ import annotations

import json
import os
import sys

from stryda_sdk import (
    DeniedError,
    PendingApprovalError,
    StrydaClient,
    StrydaError,
    governed,
)


def main() -> int:
    if not os.environ.get("STRYDA_API_KEY"):
        print(
            "STRYDA_API_KEY is not set. Get a key at "
            "https://stryda.ai/developers, then:\n\n"
            "  export STRYDA_API_KEY=stryda_live_...\n"
            "  python packages/stryda-sdk-python/examples/quickstart.py\n",
            file=sys.stderr,
        )
        return 2

    base_url = os.environ.get("STRYDA_BASE_URL", "https://mcp.stryda.ai")
    print(f"→ Stryda base URL: {base_url}")
    print("→ Calling check_action(tool='example.demo')…\n")

    try:
        with StrydaClient() as stryda:
            with governed(
                stryda,
                tool="example.demo",
                action_type="example.demo",
                args={"hello": "world"},
                cost_estimate=0.0,
                agent_id="quickstart",
            ) as decision:
                print(f"  decision.allowed = {decision.allowed}")
                print(f"  decision.reason  = {decision.reason or '(none)'}")
                print(f"  decision.check_id = {decision.check_id}")

                # Pretend we did the work.
                outcome = decision.record_outcome(
                    status="succeeded",
                    cost_usd=0.0,
                    provider_ref="demo-1",
                )

        print("\n✓ Authorized + recorded.\n")
        attestation = outcome.get("attestation") or ""
        print(f"  audit_id     = {outcome.get('audit_id')}")
        print(f"  recorded_at  = {outcome.get('recorded_at')}")
        print(f"  attestation  = {attestation[:60]}…" if attestation else "  attestation  = (none)")
        if outcome.get("attestation_claims"):
            claims = outcome["attestation_claims"]
            print("  attestation_claims:")
            print("   ", json.dumps(claims, indent=2).replace("\n", "\n    "))
        return 0

    except DeniedError as e:
        print(f"\n✗ Denied — {e.reason}", file=sys.stderr)
        print("  This usually means a policy in your account denies 'example.demo'.")
        print("  Loosen the policy at /policies, or use a tool name your policy allows.")
        return 1
    except PendingApprovalError as e:
        print(f"\n⏸ Escalated — escalation_id={e.escalation_id}", file=sys.stderr)
        print("  Approve at the URL in your account, then re-run with the same idempotency_key.")
        return 1
    except StrydaError as e:
        print(f"\n✗ Stryda error — {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
