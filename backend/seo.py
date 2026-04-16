"""Server-side SEO content injection for public pages.

Provides route-specific meta tags and pre-rendered HTML content so that
crawlers, link previews, and `curl` see real page content without JavaScript.
"""

import json as _json

BASE_URL = "https://stryda.ai"
OG_IMAGE = f"{BASE_URL}/og-image.png"
SITE_NAME = "Stryda"

# ── Route → SEO metadata ──

_META = {
    "/": {
        "title": "Stryda — AI Governance Platform",
        "description": "Every AI action authorized, audited, defensible. Stryda is the accountability layer for AI agents — mid-execution approval gates, kill switches, cost governance, and compliance automation.",
    },
    "/features": {
        "title": "Features — Stryda",
        "description": "Mid-execution approval gates, kill switches, cost governance, policy engine, and compliance frameworks. Runtime enforcement for AI agents, not just documentation.",
    },
    "/how-it-works": {
        "title": "How It Works — Stryda",
        "description": "Define policies, register AI systems, enforce at runtime, audit everything. AI governance in four steps.",
    },
    "/pricing": {
        "title": "Pricing — Stryda",
        "description": "Start free. Professional at $299/month. Enterprise custom pricing. AI governance for every stage of growth.",
    },
    "/login": {
        "title": "Sign In — Stryda",
        "description": "Sign in to your Stryda AI governance dashboard. Manage policies, monitor AI systems, and enforce compliance.",
    },
    "/agencies": {
        "title": "For Agencies — Stryda",
        "description": "White-label AI governance for agencies. Manage client AI systems, enforce policies, and deliver compliance reports.",
    },
    "/docs": {
        "title": "Documentation — Stryda",
        "description": "Get started with Stryda. Workflows, chatbots, agents, tables, forms, memory — everything you need to govern AI systems.",
    },
    "/docs/workflow-builder": {
        "title": "Workflow Builder — Stryda Docs",
        "description": "Build AI workflows with 30+ node types, approval gates, and cost controls. Visual drag-and-drop builder.",
    },
    "/docs/human-in-the-loop": {
        "title": "Human-in-the-Loop — Stryda Docs",
        "description": "Configure approval gates that pause AI workflows for human review. Full context, configurable timeouts, Slack notifications.",
    },
    "/docs/cost-control": {
        "title": "Cost Control — Stryda Docs",
        "description": "Set per-run, per-agent, and per-team budgets. Real-time cost tracking with automatic kill switches on overspend.",
    },
    "/docs/memory": {
        "title": "Memory — Stryda Docs",
        "description": "Semantic memory that makes AI agents smarter over time. Past interactions automatically injected as context.",
    },
    "/docs/api": {
        "title": "API Reference — Stryda Docs",
        "description": "REST API for workflows, agents, chatbots, tables, and forms. Authentication, endpoints, and code examples.",
    },
    "/docs/integrations": {
        "title": "Integrations — Stryda Docs",
        "description": "228 integrations — Slack, GitHub, Gmail, Salesforce, Stripe, and more. Connect your apps and automate with AI.",
    },
    "/docs/templates": {
        "title": "Templates — Stryda Docs",
        "description": "Pre-built workflow templates for customer support, lead qualification, content pipelines, and more.",
    },
}

# ── Route → pre-rendered HTML content for crawlers ──

_CONTENT = {
    "/": """
<article>
  <h1>Every AI action. Authorized, audited, defensible.</h1>
  <p>Your AI agents send emails, modify CRM records, and touch payment data. Stryda ensures every action is within scope, every decision is logged, and every escalation reaches a human.</p>
  <h2>The accountability layer for AI agents</h2>
  <ul>
    <li>Mid-execution approval gates — pause AI workflows for human review with full context</li>
    <li>Kill switches — one-click emergency stop with full state capture</li>
    <li>Cost governance — per-run, per-agent, per-team budgets with automatic enforcement</li>
    <li>Policy engine — visual rule builder, no code required</li>
    <li>Compliance frameworks — EU AI Act, NIST AI RMF, ISO 42001, SOC 2, GDPR</li>
    <li>Runtime monitoring — real-time observability across all AI systems</li>
  </ul>
  <p>5 live integrations with 220+ planned. 25 AI models. Fast authorization checks. SHA-256 tamper-evident audit ledger.</p>
  <h2>Regulatory compliance</h2>
  <p>EU AI Act, NIST AI RMF, ISO 42001, Colorado SB24-205, NYC Local Law 144, GDPR, SOC 2 — compliance tracking with automated evidence collection and deadline tracking.</p>
</article>
""",
    "/features": """
<article>
  <h1>AI governance that actually governs</h1>
  <p>Runtime enforcement, not just compliance documentation. Five core systems that no other platform offers.</p>
  <h2>Mid-Execution Approval Gates</h2>
  <p>Pause AI workflows mid-run for human review. Reviewers see full context — inputs, AI reasoning, cost estimates. Configurable timeouts with auto-approve, auto-reject, or skip. Notifications via Slack, email, and in-app.</p>
  <h2>Kill Switches</h2>
  <p>One-click emergency stop for any AI system. Auto-kill on policy violation or cost overrun. Full state capture for post-mortem analysis. Instant propagation across all running instances.</p>
  <h2>Cost Governance</h2>
  <p>Set budgets per run, per agent, and per team. Real-time cost tracking across all AI providers. Automatic alerts and enforcement — workflows halt before overspending.</p>
  <h2>Policy Engine</h2>
  <p>Visual policy builder — no code required. Define rules for data access, action scope, cost limits, and compliance requirements. Version-controlled policies with audit trail.</p>
  <h2>Compliance Frameworks</h2>
  <p>Pre-built support for EU AI Act, NIST AI RMF, ISO 42001. Automated compliance scoring, gap analysis, and audit-ready report generation.</p>
</article>
""",
    "/how-it-works": """
<article>
  <h1>Governance in four steps</h1>
  <p>Define policies, register AI systems, enforce at runtime, audit everything.</p>
  <h2>Step 1: Define your policies</h2>
  <p>Set governance rules, approval chains, cost limits, and compliance requirements. Use pre-built templates or create custom policies with the visual builder.</p>
  <h2>Step 2: Register your AI systems</h2>
  <p>Catalog all AI systems in your organization. Classify by risk level, assign owners, and map to regulatory frameworks. Automatic discovery coming soon.</p>
  <h2>Step 3: Enforce at runtime</h2>
  <p>Policies automatically enforce during execution. Approval gates pause workflows for human review. Policy violations are blocked. Cost overruns trigger kill switches.</p>
  <h2>Step 4: Audit and report</h2>
  <p>Every AI decision logged with SHA-256 tamper-evident hashing. Generate compliance reports on demand. Export to PDF or CSV. Full API access for custom reporting.</p>
</article>
""",
    "/pricing": """
<article>
  <h1>Governance for every stage</h1>
  <p>Start free. Scale as your AI footprint grows.</p>
  <h2>Starter — Free</h2>
  <ul>
    <li>5 AI systems monitored</li>
    <li>3 governance policies</li>
    <li>Basic compliance dashboard</li>
    <li>30-day audit retention</li>
    <li>1 compliance framework</li>
    <li>Community support</li>
  </ul>
  <h2>Professional — $299/month</h2>
  <ul>
    <li>50 AI systems monitored</li>
    <li>Unlimited governance policies</li>
    <li>Full compliance suite</li>
    <li>1-year audit retention</li>
    <li>All compliance frameworks</li>
    <li>Runtime enforcement and kill switches</li>
    <li>Cost governance</li>
    <li>Priority support</li>
  </ul>
  <h2>Enterprise — Custom pricing</h2>
  <ul>
    <li>Unlimited AI systems and policies</li>
    <li>Custom compliance frameworks</li>
    <li>Unlimited audit retention</li>
    <li>SSO / SAML authentication</li>
    <li>Self-hosted deployment option</li>
    <li>Dedicated support with SLA</li>
    <li>SOC 2 and GDPR compliance tracking</li>
    <li>White-label option</li>
  </ul>
</article>
""",
    "/docs": """
<article>
  <h1>Stryda Documentation</h1>
  <p>AI governance with runtime enforcement. Define policies, enforce at execution, control costs, and maintain compliance across all your AI systems.</p>
  <h2>What is Stryda?</h2>
  <p>Stryda is an enforcement-focused AI governance platform. Policies enforce mid-run via approval gates, kill switches, cost controls, and compliance automation.</p>
  <h2>Quick Start</h2>
  <ol>
    <li>Create your account</li>
    <li>Add your AI provider API key</li>
    <li>Create your first workflow</li>
    <li>Configure AI nodes with governance rules</li>
    <li>Test your workflow</li>
    <li>Publish to production</li>
  </ol>
  <h2>Supported AI Models</h2>
  <p>22 models across 3 providers: Anthropic (Claude Opus 4, Sonnet 4, Sonnet 4.5, Haiku 4.5), OpenAI (GPT-4.1, GPT-4o, o3, o4-mini), Google (Gemini 2.5 Pro, 2.5 Flash, 2.0 Flash).</p>
</article>
""",
}


def get_seo_meta(path: str) -> dict:
    """Return SEO metadata for a given route path."""
    meta = _META.get(path)
    if not meta:
        # Check for doc sub-pages
        for prefix in ["/docs/"]:
            if path.startswith(prefix):
                meta = _META.get(path)
                break
    if not meta:
        meta = {
            "title": "Stryda — AI Governance Platform",
            "description": "The accountability layer for AI agents. Every action authorized. Every run logged. Every cost capped.",
        }
    return {
        "title": meta["title"],
        "description": meta["description"],
        "canonical": f"{BASE_URL}{path}",
        "og_image": OG_IMAGE,
    }


def get_seo_content(path: str) -> str:
    """Return pre-rendered HTML content for a given route path."""
    return _CONTENT.get(path, "")


def inject_seo(html: str, path: str) -> str:
    """Inject SEO meta tags and content into the index.html string."""
    meta = get_seo_meta(path)
    content = get_seo_content(path)

    # Build meta tags
    meta_tags = f"""
    <meta name="description" content="{meta['description']}">
    <meta property="og:type" content="website">
    <meta property="og:url" content="{meta['canonical']}">
    <meta property="og:title" content="{meta['title']}">
    <meta property="og:description" content="{meta['description']}">
    <meta property="og:image" content="{meta['og_image']}">
    <meta property="og:site_name" content="{SITE_NAME}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="{meta['title']}">
    <meta name="twitter:description" content="{meta['description']}">
    <meta name="twitter:image" content="{meta['og_image']}">
    <link rel="canonical" href="{meta['canonical']}">"""

    # Build JSON-LD structured data
    jsonld = _json.dumps({
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": meta["title"],
        "description": meta["description"],
        "url": meta["canonical"],
        "publisher": {
            "@type": "Organization",
            "name": "Stryda",
            "url": BASE_URL,
        },
    })
    meta_tags += f'\n    <script type="application/ld+json">{jsonld}</script>'

    # Inject title
    html = html.replace(
        "<title>Stryda - AI Governance Platform</title>",
        f"<title>{meta['title']}</title>"
    )

    # Inject meta tags before </head>
    if "<!--SSR_META-->" in html:
        html = html.replace("<!--SSR_META-->", meta_tags)
    else:
        html = html.replace("</head>", f"{meta_tags}\n  </head>")

    # Inject content before <div id="root">
    if content:
        content_html = f'<div id="ssr-content" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">{content}</div>'
        if "<!--SSR_CONTENT-->" in html:
            html = html.replace("<!--SSR_CONTENT-->", content_html)
        else:
            html = html.replace('<div id="root">', f'{content_html}\n    <div id="root">')

    return html
