"""Seed the database with starter workflow templates."""

from sqlalchemy import select
from database import async_session
from models import Workflow


TEMPLATES = [
    {
        "name": "Customer Refund Agent",
        "description": "Automatically processes customer refund requests. AI reads the ticket, decides validity, and processes the refund with human approval for amounts over $50.",
        "template_category": "customer-support",
        "budget_limit_per_run": 0.50,
        "monthly_budget": 25.0,
        "canvas_data": {
            "nodes": [
                {"id": "trigger-1", "type": "custom", "position": {"x": 250, "y": 50},
                 "data": {"type": "trigger", "label": "Refund Request Received", "description": "Triggered when a customer submits a refund request"}},
                {"id": "ai-1", "type": "custom", "position": {"x": 250, "y": 200},
                 "data": {"type": "ai_action", "label": "Read & Classify Ticket", "description": "AI reads the ticket and extracts key details",
                          "prompt": "Read this customer refund request and extract: customer name, order ID, refund amount, reason for refund, and whether the reason seems valid. Return a structured summary.",
                          "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a customer service AI agent. Be thorough and fair in evaluating refund requests.", "maxTokens": 1024}},
                {"id": "ai-2", "type": "custom", "position": {"x": 250, "y": 380},
                 "data": {"type": "ai_decision", "label": "Validate Refund", "description": "AI decides if refund is valid based on policy",
                          "prompt": "Based on the ticket analysis, decide if this refund should be approved. Our policy: refunds within 30 days for defective items are always approved. Refunds for 'changed mind' are approved if within 14 days. Otherwise, flag for human review.",
                          "model": "claude-3-haiku-20240307", "systemPrompt": "You are a refund policy evaluator. Be fair but follow policy strictly.", "maxTokens": 512}},
                {"id": "action-1", "type": "custom", "position": {"x": 250, "y": 560},
                 "data": {"type": "ai_action", "label": "Process Refund", "description": "Execute the refund in the system",
                          "prompt": "Generate a refund confirmation message for the customer including the refund amount and expected timeline (3-5 business days).",
                          "model": "claude-3-haiku-20240307", "requiresApproval": True, "approvalMessage": "Please review this refund before processing", "maxTokens": 512}},
                {"id": "output-1", "type": "custom", "position": {"x": 250, "y": 730},
                 "data": {"type": "output", "label": "Notify Customer", "description": "Send confirmation to the customer", "message": "Refund processed and customer notified"}},
            ],
            "edges": [
                {"id": "e1", "source": "trigger-1", "target": "ai-1"},
                {"id": "e2", "source": "ai-1", "target": "ai-2"},
                {"id": "e3", "source": "ai-2", "target": "action-1"},
                {"id": "e4", "source": "action-1", "target": "output-1"},
            ],
        },
    },
    {
        "name": "Content Moderation Pipeline",
        "description": "AI reviews user-generated content for policy violations. Flags borderline content for human review. Auto-approves safe content.",
        "template_category": "content-moderation",
        "budget_limit_per_run": 0.25,
        "monthly_budget": 50.0,
        "canvas_data": {
            "nodes": [
                {"id": "trigger-1", "type": "custom", "position": {"x": 250, "y": 50},
                 "data": {"type": "trigger", "label": "New Content Submitted", "description": "Triggered when user submits content"}},
                {"id": "ai-1", "type": "custom", "position": {"x": 250, "y": 200},
                 "data": {"type": "ai_action", "label": "Content Analysis", "description": "AI analyzes content for policy violations",
                          "prompt": "Analyze this content for policy violations: hate speech, harassment, spam, misinformation, or explicit content. Rate severity 1-10 and categorize the violation type if any.",
                          "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a content moderation AI. Be thorough and unbiased.", "maxTokens": 1024}},
                {"id": "ai-2", "type": "custom", "position": {"x": 250, "y": 380},
                 "data": {"type": "ai_decision", "label": "Decision Gate", "description": "Route based on severity: auto-approve (1-3), human review (4-7), auto-reject (8-10)",
                          "prompt": "Based on the content analysis, decide the action: APPROVE if severity 1-3, REVIEW if severity 4-7, REJECT if severity 8-10. Explain your reasoning.",
                          "model": "claude-3-haiku-20240307", "requiresApproval": True, "approvalMessage": "Content flagged for human review", "maxTokens": 512}},
                {"id": "output-1", "type": "custom", "position": {"x": 250, "y": 550},
                 "data": {"type": "output", "label": "Apply Decision", "description": "Apply the moderation decision", "message": "Content moderation complete"}},
            ],
            "edges": [
                {"id": "e1", "source": "trigger-1", "target": "ai-1"},
                {"id": "e2", "source": "ai-1", "target": "ai-2"},
                {"id": "e3", "source": "ai-2", "target": "output-1"},
            ],
        },
    },
    {
        "name": "Lead Qualification Agent",
        "description": "AI scores incoming leads, enriches data, and routes qualified leads to sales with human approval for high-value prospects.",
        "template_category": "sales",
        "budget_limit_per_run": 0.75,
        "monthly_budget": 100.0,
        "canvas_data": {
            "nodes": [
                {"id": "trigger-1", "type": "custom", "position": {"x": 250, "y": 50},
                 "data": {"type": "trigger", "label": "New Lead Submitted", "description": "Triggered when a new lead enters the system"}},
                {"id": "ai-1", "type": "custom", "position": {"x": 250, "y": 200},
                 "data": {"type": "ai_action", "label": "Enrich Lead Data", "description": "AI researches the lead and enriches with additional context",
                          "prompt": "Research this lead and provide: company size estimate, industry, likely budget range, potential use cases for our product, and any red flags.",
                          "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a sales intelligence AI. Provide actionable insights for the sales team.", "maxTokens": 1024}},
                {"id": "ai-2", "type": "custom", "position": {"x": 250, "y": 380},
                 "data": {"type": "ai_decision", "label": "Score & Qualify", "description": "Score the lead 1-100 and decide routing",
                          "prompt": "Score this lead from 1-100 based on: company fit, budget potential, timing signals, and engagement level. Leads 70+ are qualified. Provide a one-line summary for the sales team.",
                          "model": "claude-3-haiku-20240307", "maxTokens": 512}},
                {"id": "action-1", "type": "custom", "position": {"x": 250, "y": 560},
                 "data": {"type": "ai_action", "label": "Draft Outreach", "description": "AI drafts personalized outreach email",
                          "prompt": "Draft a personalized outreach email for this qualified lead. Reference their specific use case and company context. Keep it under 150 words.",
                          "model": "claude-sonnet-4-20250514", "requiresApproval": True, "approvalMessage": "Review outreach email before sending", "maxTokens": 1024}},
                {"id": "output-1", "type": "custom", "position": {"x": 250, "y": 730},
                 "data": {"type": "output", "label": "Route to CRM", "description": "Add to CRM and notify sales rep", "message": "Lead qualified and outreach ready"}},
            ],
            "edges": [
                {"id": "e1", "source": "trigger-1", "target": "ai-1"},
                {"id": "e2", "source": "ai-1", "target": "ai-2"},
                {"id": "e3", "source": "ai-2", "target": "action-1"},
                {"id": "e4", "source": "action-1", "target": "output-1"},
            ],
        },
    },
]


async def seed_templates():
    """Seed the database with starter templates if they don't exist."""
    async with async_session() as db:
        # Ensure system user exists for template ownership
        from models import User
        result = await db.execute(select(User).where(User.id == "system"))
        if not result.scalar_one_or_none():
            db.add(User(id="system", email="system@stryda.app", hashed_password="none", name="System"))
            await db.flush()

        for tmpl in TEMPLATES:
            result = await db.execute(
                select(Workflow).where(Workflow.name == tmpl["name"], Workflow.is_template == True)
            )
            if not result.scalar_one_or_none():
                wf = Workflow(
                    user_id="system",
                    name=tmpl["name"],
                    description=tmpl["description"],
                    canvas_data=tmpl["canvas_data"],
                    budget_limit_per_run=tmpl["budget_limit_per_run"],
                    monthly_budget=tmpl["monthly_budget"],
                    is_template=True,
                    template_category=tmpl["template_category"],
                )
                db.add(wf)
        await db.commit()
