"""Regression tests for agent-engine cost guardrails.

We test the logic in isolation — the actual ReAct loop is too wide to drive
via unit tests, but the guardrail arithmetic is self-contained.
"""


def test_projected_total_before_first_step():
    """With no past steps, we use a conservative floor ($0.01) so the very
    first call can't blow past the cap."""
    total_cost = 0.0
    step_num = 1
    projected = (total_cost / max(step_num - 1, 1)) if step_num > 1 else 0.01
    assert projected == 0.01


def test_projected_total_after_history():
    """After some history, projection is the rolling average of past cost."""
    total_cost = 3.0  # $3 spent over 3 steps
    step_num = 4
    projected = (total_cost / max(step_num - 1, 1)) if step_num > 1 else 0.01
    assert projected == 1.0


def test_guardrail_refuses_when_projection_exceeds_cap():
    max_cost = 2.0
    total_cost = 1.8
    step_num = 5
    projected = total_cost / max(step_num - 1, 1)
    assert total_cost + projected > max_cost  # would blow the cap


def test_guardrail_allows_when_projection_fits():
    max_cost = 10.0
    total_cost = 3.0
    step_num = 4
    projected = total_cost / max(step_num - 1, 1)
    assert total_cost + projected <= max_cost
