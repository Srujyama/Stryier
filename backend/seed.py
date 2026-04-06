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
    # ── Sales & CRM ──
    {
        "name": "Inbound Lead Router",
        "description": "When a new lead comes in via form or webhook, AI scores it, enriches company data, and routes to the right sales rep based on territory and deal size.",
        "template_category": "sales",
        "budget_limit_per_run": 0.30,
        "monthly_budget": 50.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "New Lead Received"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Score & Enrich Lead", "prompt": "Score this lead 1-100 based on company size, role seniority, and industry fit. Enrich with company revenue estimate and employee count.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a sales intelligence AI.", "maxTokens": 1024}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "condition", "label": "Score > 70?", "conditionField": "score", "conditionOperator": "greater_than", "conditionValue": "70"}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 550}, "data": {"type": "output", "label": "Route to Sales Rep", "message": "High-value lead routed"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
    },
    {
        "name": "CRM Data Enrichment",
        "description": "Periodically scan CRM contacts, use AI to research and update missing fields like company size, industry, and LinkedIn profile.",
        "template_category": "sales",
        "budget_limit_per_run": 0.50,
        "monthly_budget": 30.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Schedule: Daily 9am"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Research Contacts", "prompt": "For each contact missing company data, research their company and provide: industry, size, estimated revenue, and headquarters location.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a B2B research assistant.", "maxTokens": 2048}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Update CRM Records", "message": "Contacts enriched"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    {
        "name": "Deal Follow-Up Drafter",
        "description": "After a sales call, AI drafts a personalized follow-up email summarizing key points and next steps. Human reviews before sending.",
        "template_category": "sales",
        "budget_limit_per_run": 0.20,
        "monthly_budget": 25.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Post-Call Trigger"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Draft Follow-Up", "prompt": "Draft a professional follow-up email summarizing the call, key discussion points, agreed next steps, and a clear call-to-action. Keep under 200 words.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a sales communications expert. Be professional but warm.", "maxTokens": 1024, "requiresApproval": True}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "email_send", "label": "Send Email"}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 530}, "data": {"type": "output", "label": "Done", "message": "Follow-up sent"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
    },
    # ── Marketing ──
    {
        "name": "Blog Post Generator",
        "description": "Given a topic and target audience, AI generates a full blog post with SEO-optimized title, meta description, and structured content.",
        "template_category": "marketing",
        "budget_limit_per_run": 0.40,
        "monthly_budget": 40.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Topic Submitted"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Generate Outline", "prompt": "Create a detailed blog post outline with 5-7 sections, each with a heading and 2-3 bullet points. Include an SEO-optimized title and meta description.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are an expert content strategist and SEO specialist.", "maxTokens": 1024}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "ai_action", "label": "Write Full Post", "prompt": "Write the full blog post based on the outline. Use engaging language, include relevant examples, and optimize for readability. Target 1500 words.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a professional content writer.", "maxTokens": 4096}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 560}, "data": {"type": "output", "label": "Publish Draft", "message": "Blog post ready for review"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
    },
    {
        "name": "Social Media Post Creator",
        "description": "Takes a blog post or announcement and generates platform-specific social media posts for Twitter, LinkedIn, and Instagram.",
        "template_category": "marketing",
        "budget_limit_per_run": 0.15,
        "monthly_budget": 20.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "New Content Published"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Generate Posts", "prompt": "Create 3 social media posts from this content: 1) Twitter (max 280 chars, punchy), 2) LinkedIn (professional, 2-3 paragraphs), 3) Instagram caption (casual, with hashtag suggestions).", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a social media marketing expert.", "maxTokens": 1024}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Schedule Posts", "message": "Posts generated"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    {
        "name": "Email Campaign Writer",
        "description": "AI writes a multi-email nurture sequence based on your product, audience, and goal. Generates subject lines, body copy, and CTAs.",
        "template_category": "marketing",
        "budget_limit_per_run": 0.50,
        "monthly_budget": 30.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Campaign Brief Submitted"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Write Email Sequence", "prompt": "Write a 5-email nurture sequence. For each email: subject line, preview text, body copy (150 words max), and CTA button text. Emails should build on each other.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are an email marketing copywriter. Write compelling, conversion-focused emails.", "maxTokens": 4096}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Save Drafts", "message": "Email sequence ready"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    # ── Customer Support ──
    {
        "name": "Support Ticket Triage",
        "description": "Automatically classify incoming support tickets by urgency, category, and sentiment. Route to the right team.",
        "template_category": "customer-support",
        "budget_limit_per_run": 0.10,
        "monthly_budget": 30.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "New Ticket Created"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Classify Ticket", "prompt": "Classify this support ticket: 1) Category (billing, technical, feature-request, bug, account), 2) Urgency (low, medium, high, critical), 3) Sentiment (positive, neutral, frustrated, angry). Return structured JSON.", "model": "claude-3-haiku-20240307", "systemPrompt": "You are a support ticket classification system.", "maxTokens": 512}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Route Ticket", "message": "Ticket classified and routed"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    {
        "name": "Auto-Reply to Common Questions",
        "description": "AI checks if a support ticket matches a known FAQ. If yes, drafts a reply. If not, escalates to a human.",
        "template_category": "customer-support",
        "budget_limit_per_run": 0.15,
        "monthly_budget": 40.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "New Ticket"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_decision", "label": "Match FAQ?", "prompt": "Does this ticket match a common FAQ? If yes, draft a helpful reply. If no, say ESCALATE.", "model": "claude-3-haiku-20240307", "maxTokens": 1024}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "ai_action", "label": "Draft Reply", "prompt": "Write a friendly, helpful reply to this customer question. Include links to relevant docs if applicable.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a friendly customer support agent.", "maxTokens": 1024, "requiresApproval": True}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 550}, "data": {"type": "output", "label": "Send or Escalate", "message": "Ticket handled"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
    },
    {
        "name": "Customer Satisfaction Survey Analyzer",
        "description": "Collects CSAT/NPS survey responses, uses AI to analyze sentiment trends, and generates a weekly summary report.",
        "template_category": "customer-support",
        "budget_limit_per_run": 0.30,
        "monthly_budget": 20.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Weekly Schedule"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Analyze Feedback", "prompt": "Analyze this week's customer feedback. Identify: top 3 complaints, top 3 praises, overall sentiment trend, and 3 actionable recommendations.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a customer insights analyst.", "maxTokens": 2048}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "pdf_generate", "label": "Generate Report", "title": "Weekly CSAT Report"}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 530}, "data": {"type": "output", "label": "Send Report", "message": "CSAT report generated"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
    },
    # ── Engineering / DevOps ──
    {
        "name": "PR Review Assistant",
        "description": "When a new pull request is opened on GitHub, AI reviews the code changes and posts a summary comment with suggestions.",
        "template_category": "engineering",
        "budget_limit_per_run": 0.30,
        "monthly_budget": 50.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "New PR Opened"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Review Code", "prompt": "Review this pull request diff. Provide: 1) Summary of changes, 2) Potential issues or bugs, 3) Code quality suggestions, 4) Security concerns if any. Be constructive.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a senior software engineer doing a code review. Be thorough but constructive.", "maxTokens": 2048}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Post Comment", "message": "Review posted"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    {
        "name": "Incident Response Bot",
        "description": "When PagerDuty triggers an alert, AI analyzes the error, suggests fixes, and posts to the incident Slack channel.",
        "template_category": "engineering",
        "budget_limit_per_run": 0.25,
        "monthly_budget": 40.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "PagerDuty Alert"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Analyze Incident", "prompt": "Analyze this incident alert. Identify: likely root cause, affected services, severity assessment, and 3 recommended immediate actions.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are an SRE incident response assistant.", "maxTokens": 1024}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "slack", "label": "Post to Slack", "channel": "#incidents"}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 530}, "data": {"type": "output", "label": "Done", "message": "Incident analyzed"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
    },
    # ── HR / People Ops ──
    {
        "name": "Resume Screener",
        "description": "AI screens incoming resumes against job requirements, scores candidates, and flags top applicants for recruiter review.",
        "template_category": "hr",
        "budget_limit_per_run": 0.20,
        "monthly_budget": 30.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "New Application"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Screen Resume", "prompt": "Evaluate this resume against the job requirements. Score 1-100 on: skills match, experience level, education fit, and cultural indicators. Flag any red flags.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a talent acquisition specialist. Be fair and unbiased.", "maxTokens": 1024}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Route Candidate", "message": "Resume screened"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    {
        "name": "Employee Onboarding Checklist",
        "description": "When a new hire starts, automatically generate personalized onboarding tasks, send welcome emails, and set up accounts.",
        "template_category": "hr",
        "budget_limit_per_run": 0.15,
        "monthly_budget": 15.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "New Hire Added"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Generate Checklist", "prompt": "Create a personalized 30-day onboarding checklist for this new hire based on their role, department, and start date. Include week-by-week milestones.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are an HR onboarding specialist.", "maxTokens": 1024}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "email_send", "label": "Send Welcome Email"}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 530}, "data": {"type": "output", "label": "Done", "message": "Onboarding initiated"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
    },
    # ── Finance / Operations ──
    {
        "name": "Invoice Processor",
        "description": "Extract data from incoming invoices using AI, validate amounts, and route for approval based on amount thresholds.",
        "template_category": "finance",
        "budget_limit_per_run": 0.20,
        "monthly_budget": 25.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Invoice Received"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_extract", "label": "Extract Invoice Data", "prompt": "Extract from this invoice: vendor name, invoice number, date, line items with amounts, tax, total, payment terms, and due date. Return as JSON.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are an accounts payable data extraction system. Be precise.", "maxTokens": 1024}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "condition", "label": "Amount > $5000?"}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 550}, "data": {"type": "output", "label": "Route for Approval", "message": "Invoice processed"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
    },
    {
        "name": "Expense Report Auditor",
        "description": "AI reviews submitted expense reports for policy violations, duplicate charges, and missing receipts before approval.",
        "template_category": "finance",
        "budget_limit_per_run": 0.15,
        "monthly_budget": 20.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Expense Submitted"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Audit Expense", "prompt": "Review this expense report. Check for: policy violations (meals over $50, unapproved vendors), duplicate charges, missing receipts, incorrect categories. Flag issues.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a meticulous expense auditor.", "maxTokens": 1024}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Submit Review", "message": "Audit complete"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    # ── Data & Analytics ──
    {
        "name": "Weekly KPI Report Generator",
        "description": "Pull key metrics from various sources, have AI analyze trends and anomalies, and generate a PDF executive summary.",
        "template_category": "analytics",
        "budget_limit_per_run": 0.40,
        "monthly_budget": 20.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Weekly Schedule"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Analyze KPIs", "prompt": "Analyze this week's KPI data. Identify: top performers, underperformers, notable trends, anomalies, and 3 strategic recommendations for next week.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a business intelligence analyst.", "maxTokens": 2048}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "pdf_generate", "label": "Generate PDF Report", "title": "Weekly KPI Summary"}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 530}, "data": {"type": "email_send", "label": "Email to Leadership"}},
            {"id": "n5", "type": "custom", "position": {"x": 250, "y": 680}, "data": {"type": "output", "label": "Done", "message": "KPI report sent"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}, {"id": "e4", "source": "n4", "target": "n5"}]},
    },
    {
        "name": "Data Cleaner Pipeline",
        "description": "Takes a CSV of messy data, uses AI to standardize formats, fix typos, deduplicate, and output clean structured data.",
        "template_category": "analytics",
        "budget_limit_per_run": 0.30,
        "monthly_budget": 25.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Data File Uploaded"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_transform", "label": "Clean & Standardize", "prompt": "Clean this data: standardize date formats to YYYY-MM-DD, normalize phone numbers, fix obvious typos in company names, remove duplicates, fill missing fields where possible.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a data quality engineer.", "maxTokens": 4096}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Export Clean Data", "message": "Data cleaned"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    # ── Legal / Compliance ──
    {
        "name": "Contract Reviewer",
        "description": "AI reviews contracts for risky clauses, missing terms, and compliance issues. Flags concerns for legal team review.",
        "template_category": "legal",
        "budget_limit_per_run": 0.50,
        "monthly_budget": 30.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Contract Uploaded"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Review Contract", "prompt": "Review this contract and identify: 1) Non-standard or risky clauses, 2) Missing standard protections (liability caps, IP ownership, termination), 3) Compliance issues, 4) Ambiguous language. Rate overall risk 1-10.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a corporate legal analyst. Be thorough and precise.", "maxTokens": 4096, "requiresApproval": True}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Send to Legal", "message": "Contract reviewed"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    # ── Product / Research ──
    {
        "name": "Competitive Intelligence Monitor",
        "description": "Periodically research competitors, analyze their recent moves, and generate a briefing for the product team.",
        "template_category": "product",
        "budget_limit_per_run": 0.40,
        "monthly_budget": 25.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Weekly Schedule"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Research Competitors", "prompt": "Research our top 5 competitors. For each: recent product launches, pricing changes, notable hires, press coverage, and strategic moves. Highlight threats and opportunities.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a competitive intelligence analyst.", "maxTokens": 4096}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "slack", "label": "Post to #product", "channel": "#product"}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 530}, "data": {"type": "output", "label": "Done", "message": "Intel briefing posted"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
    },
    {
        "name": "User Feedback Synthesizer",
        "description": "Aggregate user feedback from multiple channels, use AI to identify themes and sentiment, and produce a product insights report.",
        "template_category": "product",
        "budget_limit_per_run": 0.30,
        "monthly_budget": 20.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Feedback Batch Ready"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Synthesize Feedback", "prompt": "Analyze this batch of user feedback. Identify: top 5 feature requests, top 5 pain points, sentiment distribution, and 3 quick wins the product team could implement.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a product insights researcher.", "maxTokens": 2048}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Create Report", "message": "Feedback synthesized"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    # ── E-commerce ──
    {
        "name": "Product Description Writer",
        "description": "Given product details and images, AI generates SEO-optimized product descriptions, bullet points, and meta tags.",
        "template_category": "ecommerce",
        "budget_limit_per_run": 0.15,
        "monthly_budget": 30.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "New Product Added"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Write Description", "prompt": "Write a compelling product description with: 1) SEO title (60 chars), 2) Meta description (155 chars), 3) Main description (200 words), 4) 5 bullet points highlighting key features, 5) 3 relevant tags.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are an e-commerce copywriter. Write descriptions that sell.", "maxTokens": 1024}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Update Product", "message": "Description written"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    {
        "name": "Order Fulfillment Tracker",
        "description": "Monitor new orders, check inventory, calculate shipping, and send confirmation emails with tracking info.",
        "template_category": "ecommerce",
        "budget_limit_per_run": 0.10,
        "monthly_budget": 20.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "New Order Placed"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Process Order", "prompt": "Verify this order: check item availability, calculate shipping cost and estimated delivery date, and generate a confirmation summary.", "model": "claude-3-haiku-20240307", "systemPrompt": "You are an order processing system.", "maxTokens": 512}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "email_send", "label": "Send Confirmation"}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 530}, "data": {"type": "output", "label": "Done", "message": "Order processed"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
    },
    # ── Education ──
    {
        "name": "Course Outline Generator",
        "description": "Given a topic and skill level, AI creates a structured course outline with modules, lessons, learning objectives, and assessments.",
        "template_category": "education",
        "budget_limit_per_run": 0.30,
        "monthly_budget": 15.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Course Request"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Generate Outline", "prompt": "Create a comprehensive course outline with: 6-8 modules, each with 3-4 lessons, learning objectives per module, suggested activities, and a final assessment. Include estimated time per module.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are an instructional designer. Create engaging, structured learning experiences.", "maxTokens": 4096}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "pdf_generate", "label": "Generate Syllabus PDF", "title": "Course Syllabus"}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 530}, "data": {"type": "output", "label": "Done", "message": "Course outline ready"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
    },
    # ── Utilities / General ──
    {
        "name": "Meeting Notes Summarizer",
        "description": "Paste meeting transcript, AI extracts action items, decisions made, and key discussion points into a clean summary.",
        "template_category": "general",
        "budget_limit_per_run": 0.20,
        "monthly_budget": 20.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Transcript Submitted"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_summarize", "label": "Summarize Meeting", "prompt": "Summarize this meeting transcript. Extract: 1) Key decisions made, 2) Action items with owners and deadlines, 3) Open questions, 4) 3-sentence executive summary.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are an executive assistant. Create clear, actionable meeting summaries.", "maxTokens": 2048}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Share Summary", "message": "Meeting summarized"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    {
        "name": "Document Translator",
        "description": "Translate documents between languages while preserving formatting, tone, and technical terminology.",
        "template_category": "general",
        "budget_limit_per_run": 0.30,
        "monthly_budget": 20.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Document Submitted"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Translate Document", "prompt": "Translate this document to the target language. Preserve: formatting, tone, technical terms, and cultural nuances. Flag any untranslatable terms.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a professional translator. Produce natural, accurate translations.", "maxTokens": 4096}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "output", "label": "Output Translation", "message": "Translation complete"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}]},
    },
    {
        "name": "Daily News Briefing",
        "description": "Every morning, AI curates top industry news, summarizes key stories, and delivers a personalized briefing via email or Slack.",
        "template_category": "general",
        "budget_limit_per_run": 0.20,
        "monthly_budget": 10.0,
        "canvas_data": {"nodes": [
            {"id": "n1", "type": "custom", "position": {"x": 250, "y": 50}, "data": {"type": "trigger", "label": "Daily 7am Schedule"}},
            {"id": "n2", "type": "custom", "position": {"x": 250, "y": 200}, "data": {"type": "ai_action", "label": "Curate News", "prompt": "Generate a morning news briefing with the top 5 stories relevant to our industry. For each: headline, 2-sentence summary, and why it matters to us.", "model": "claude-sonnet-4-20250514", "systemPrompt": "You are a business news curator.", "maxTokens": 1024}},
            {"id": "n3", "type": "custom", "position": {"x": 250, "y": 380}, "data": {"type": "slack", "label": "Post to #general", "channel": "#general"}},
            {"id": "n4", "type": "custom", "position": {"x": 250, "y": 530}, "data": {"type": "output", "label": "Done", "message": "Briefing sent"}},
        ], "edges": [{"id": "e1", "source": "n1", "target": "n2"}, {"id": "e2", "source": "n2", "target": "n3"}, {"id": "e3", "source": "n3", "target": "n4"}]},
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
