import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowLeft,
  Brain,
  User,
  Bot,
  Shield,
  Search,
  Database,
  Lightbulb,
  AlertTriangle,
  Zap,
  MessageSquare,
  Workflow,
  Tag,
  Lock,
  Clock,
  Trash2,
  Eye,
} from 'lucide-react';

function CodeBlock({ code, language = 'json' }: { code: string; language?: string }) {
  return (
    <div className="relative rounded-xl border border-border overflow-hidden bg-zinc-900 dark:bg-zinc-950">
      <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-muted/30">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{language}</span>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Callout({ type = 'info', title, children }: { type?: 'info' | 'warning' | 'tip'; title: string; children: React.ReactNode }) {
  const config = {
    info: { icon: Lightbulb, bg: 'bg-blue-500/5', border: 'border-blue-500/20', iconColor: 'text-blue-500' },
    warning: { icon: AlertTriangle, bg: 'bg-amber-500/5', border: 'border-amber-500/20', iconColor: 'text-amber-500' },
    tip: { icon: Zap, bg: 'bg-emerald-500/5', border: 'border-emerald-500/20', iconColor: 'text-emerald-500' },
  };
  const c = config[type];
  return (
    <div className={`rounded-xl border ${c.border} ${c.bg} p-4`}>
      <div className="flex items-center gap-2 mb-2">
        <c.icon size={16} className={c.iconColor} />
        <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      </div>
      <div className="text-sm text-muted-foreground leading-relaxed">{children}</div>
    </div>
  );
}

export default function MemoryDocs() {
  return (
    <div className="space-y-12">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">
          Agent Memory
        </h1>
        <p className="mt-3 text-lg text-muted-foreground leading-relaxed max-w-2xl">
          Give your AI agents persistent memory that spans across workflow runs, chatbot
          conversations, and agent sessions. Memory lets agents learn, personalize
          responses, and build context over time.
        </p>
      </div>

      {/* Why Memory Matters */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Why Agent Memory Matters</h2>
        <p className="text-muted-foreground leading-relaxed">
          Without memory, every AI interaction starts from zero. The agent has no knowledge
          of past conversations, user preferences, or lessons learned. Memory bridges this
          gap by storing and retrieving relevant context automatically.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          {[
            {
              icon: User,
              title: 'Personalization',
              desc: 'Agents remember user preferences, past interactions, and context to deliver tailored responses.',
            },
            {
              icon: Brain,
              title: 'Continuous learning',
              desc: 'Agents accumulate knowledge from every run, getting smarter and more accurate over time.',
            },
            {
              icon: Workflow,
              title: 'Cross-workflow context',
              desc: 'Memories created in one workflow are available in others, enabling shared knowledge.',
            },
            {
              icon: MessageSquare,
              title: 'Conversation continuity',
              desc: 'Chatbots maintain context across sessions so users never have to repeat themselves.',
            },
          ].map(item => (
            <div key={item.title} className="border border-border rounded-xl p-4 space-y-2">
              <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center">
                <item.icon size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Three Types of Memory */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Three Types of Memory</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda organizes memories into three distinct types, each serving a different purpose:
        </p>

        <div className="space-y-4 mt-4">
          {[
            {
              icon: User,
              color: 'bg-blue-500/10 text-blue-500',
              title: 'User Memory',
              desc: 'Facts, preferences, and context provided by humans. These are created manually via the Memory page or through chatbot interactions when a user shares information.',
              examples: ['Customer prefers email communication', 'Budget ceiling is $50,000', 'Timezone is PST'],
            },
            {
              icon: Bot,
              color: 'bg-violet-500/10 text-violet-500',
              title: 'Agent Memory',
              desc: 'Learnings and observations that agents discover during workflow execution. These are created automatically when an AI node identifies important information worth remembering.',
              examples: ['API rate limit is 100 req/min for this endpoint', 'Customer complaint resolved with 20% discount', 'Model X performs better for legal text'],
            },
            {
              icon: Shield,
              color: 'bg-amber-500/10 text-amber-500',
              title: 'System Memory',
              desc: 'Platform-level rules, guardrails, and configuration that apply across all agents. These are typically created by admins to enforce policies.',
              examples: ['Never disclose internal pricing to customers', 'Always cc legal@company.com on contract emails', 'Maximum refund without approval is $100'],
            },
          ].map(item => (
            <div key={item.title} className="border border-border rounded-xl p-5">
              <div className="flex items-start gap-4">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${item.color.split(' ')[0]}`}>
                  <item.icon size={20} className={item.color.split(' ')[1]} />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
                  <p className="text-sm text-muted-foreground mt-1">{item.desc}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {item.examples.map(ex => (
                      <span key={ex} className="text-[11px] px-2 py-1 rounded-md bg-muted text-muted-foreground">
                        {ex}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* How Memories Are Stored */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">How Memories Are Stored & Retrieved</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda uses a dual storage approach for memories: structured metadata in Firestore
          and vector embeddings in Pinecone for semantic search.
        </p>

        <div className="border border-border rounded-xl p-6 bg-muted/30">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Database size={16} className="text-muted-foreground" />
                <h3 className="text-sm font-semibold text-foreground">Firestore (Primary Store)</h3>
              </div>
              <ul className="space-y-1.5 text-sm text-muted-foreground">
                <li className="flex items-start gap-2"><span className="w-1 h-1 rounded-full bg-muted-foreground mt-2 shrink-0" /> Memory content, tags, and metadata</li>
                <li className="flex items-start gap-2"><span className="w-1 h-1 rounded-full bg-muted-foreground mt-2 shrink-0" /> Type classification (user/agent/system)</li>
                <li className="flex items-start gap-2"><span className="w-1 h-1 rounded-full bg-muted-foreground mt-2 shrink-0" /> Source workflow and creation timestamp</li>
                <li className="flex items-start gap-2"><span className="w-1 h-1 rounded-full bg-muted-foreground mt-2 shrink-0" /> Access control and tenant isolation</li>
              </ul>
            </div>
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Search size={16} className="text-muted-foreground" />
                <h3 className="text-sm font-semibold text-foreground">Pinecone (Vector Index)</h3>
              </div>
              <ul className="space-y-1.5 text-sm text-muted-foreground">
                <li className="flex items-start gap-2"><span className="w-1 h-1 rounded-full bg-muted-foreground mt-2 shrink-0" /> Embedding vectors for semantic search</li>
                <li className="flex items-start gap-2"><span className="w-1 h-1 rounded-full bg-muted-foreground mt-2 shrink-0" /> Cosine similarity scoring</li>
                <li className="flex items-start gap-2"><span className="w-1 h-1 rounded-full bg-muted-foreground mt-2 shrink-0" /> Sub-100ms retrieval at scale</li>
                <li className="flex items-start gap-2"><span className="w-1 h-1 rounded-full bg-muted-foreground mt-2 shrink-0" /> Automatic re-indexing on updates</li>
              </ul>
            </div>
          </div>
        </div>

        <Callout type="info" title="Vector search is optional">
          Pinecone-based semantic search is available on Pro and Enterprise plans. On the
          free plan, memories are searchable via keyword matching in Firestore.
        </Callout>
      </section>

      {/* Semantic Search */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Semantic Search & Relevance Scoring</h2>
        <p className="text-muted-foreground leading-relaxed">
          When an AI node needs context, Stryda performs a semantic search across all
          memories. Instead of exact keyword matching, the system understands meaning --
          so a search for "customer budget" will find memories about "spending limits"
          and "financial constraints."
        </p>

        <h3 className="text-lg font-semibold text-foreground mt-6">How Relevance Works</h3>
        <div className="space-y-3">
          {[
            {
              icon: Zap,
              title: 'Embedding generation',
              desc: 'When a memory is created, its content is converted to a high-dimensional vector using an embedding model.',
            },
            {
              icon: Search,
              title: 'Query embedding',
              desc: 'At retrieval time, the search query (or AI node context) is embedded using the same model.',
            },
            {
              icon: Brain,
              title: 'Cosine similarity',
              desc: 'The system finds the closest memories by measuring the angle between vectors. Scores range from 0% (unrelated) to 100% (identical meaning).',
            },
            {
              icon: Tag,
              title: 'Boosting & filtering',
              desc: 'Results can be boosted by tags, recency, and type. System memories get a priority boost to ensure guardrails are always considered.',
            },
          ].map((step, i) => (
            <div key={i} className="flex gap-4 items-start">
              <div className="w-8 h-8 shrink-0 rounded-lg bg-muted border border-border flex items-center justify-center">
                <step.icon size={16} className="text-muted-foreground" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground">{step.title}</h3>
                <p className="text-sm text-muted-foreground mt-0.5">{step.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Memory in Workflows */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Memory in Workflows</h2>
        <p className="text-muted-foreground leading-relaxed">
          AI nodes in workflows automatically recall relevant memories. When an AI node
          executes, Stryda queries the memory store using the node's input as context
          and injects the top-K most relevant memories into the prompt.
        </p>

        <CodeBlock
          language="json"
          code={`// What the AI node sees (auto-injected context)
{
  "system_prompt": "You are a customer support agent...",
  "user_message": "I want to return my laptop",
  "recalled_memories": [
    {
      "content": "Customer prefers email communication over phone calls",
      "type": "user",
      "relevance": 0.89,
      "source": "Onboarding Workflow"
    },
    {
      "content": "Return policy: 30-day window, electronics require original packaging",
      "type": "system",
      "relevance": 0.95,
      "source": "Admin"
    },
    {
      "content": "This customer had a previous return approved for a monitor (order #8842)",
      "type": "agent",
      "relevance": 0.82,
      "source": "Returns Workflow"
    }
  ]
}`}
        />

        <Callout type="tip" title="Control memory injection">
          You can configure how many memories are injected (top-K), the minimum relevance
          threshold, and which memory types to include per AI node. Set these in the node
          configuration panel under "Memory Settings."
        </Callout>
      </section>

      {/* Memory in Chatbots */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Memory in Chatbots</h2>
        <p className="text-muted-foreground leading-relaxed">
          Chatbots use two layers of memory: conversation history (short-term) and
          persistent customer memory (long-term).
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="border border-border rounded-xl p-4 space-y-2">
            <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center">
              <Clock size={18} className="text-muted-foreground" />
            </div>
            <h3 className="text-sm font-semibold text-foreground">Conversation History</h3>
            <p className="text-sm text-muted-foreground">
              The last N messages in the current session. This provides immediate context
              but is lost when the session ends. Configurable window size (default: 20 messages).
            </p>
          </div>
          <div className="border border-border rounded-xl p-4 space-y-2">
            <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center">
              <Brain size={18} className="text-muted-foreground" />
            </div>
            <h3 className="text-sm font-semibold text-foreground">Persistent Memory</h3>
            <p className="text-sm text-muted-foreground">
              Long-term memories that survive across sessions. The chatbot automatically
              extracts and stores important facts (customer name, preferences, past issues).
            </p>
          </div>
        </div>
      </section>

      {/* Memory API Reference */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Memory API Reference</h2>
        <p className="text-muted-foreground leading-relaxed">
          Full CRUD operations for managing memories programmatically.
        </p>

        <h3 className="text-lg font-semibold text-foreground mt-6">List Memories</h3>
        <CodeBlock
          language="json"
          code={`GET /api/v1/memory?type=user&search=budget&limit=20

{
  "memories": [
    {
      "id": "mem_abc123",
      "content": "Customer budget ceiling is $50,000 for Q1",
      "type": "user",
      "tags": ["budget", "customer", "q1"],
      "workflow_name": "Sales Pipeline",
      "relevance": 0.92,
      "created_at": "2025-01-10T09:00:00Z"
    }
  ],
  "total": 1
}`}
        />

        <h3 className="text-lg font-semibold text-foreground mt-6">Create Memory</h3>
        <CodeBlock
          language="json"
          code={`POST /api/v1/memory

{
  "content": "Customer prefers detailed technical explanations",
  "type": "user",
  "tags": ["preference", "communication"],
  "workflow_name": "Manual"
}

// Response
{
  "id": "mem_def456",
  "content": "Customer prefers detailed technical explanations",
  "type": "user",
  "tags": ["preference", "communication"],
  "relevance": 1.0,
  "created_at": "2025-01-15T14:00:00Z"
}`}
        />

        <h3 className="text-lg font-semibold text-foreground mt-6">Python SDK</h3>
        <CodeBlock
          language="python"
          code={`from stryda import StrydaClient

client = StrydaClient(api_key="sk-...")

# Create a memory
memory = client.memory.create(
    content="Customer budget ceiling is $50,000",
    type="user",
    tags=["budget", "customer"],
)

# Search memories semantically
results = client.memory.search(
    query="what is the customer's spending limit?",
    type="user",  # optional filter
    limit=5,
)
for mem in results:
    print(f"[{mem.relevance:.0%}] {mem.content}")

# List all memories
all_memories = client.memory.list(type="agent", limit=50)

# Get memory stats
stats = client.memory.stats()
print(f"Total: {stats.total}, User: {stats.user}, Agent: {stats.agent}")

# Delete a memory
client.memory.delete(memory_id="mem_abc123")

# Bulk delete by tag
client.memory.delete_by_tag(tag="outdated")`}
        />

        <h3 className="text-lg font-semibold text-foreground mt-6">Delete Memory</h3>
        <CodeBlock
          language="json"
          code={`DELETE /api/v1/memory/:id

// Response: 204 No Content`}
        />
      </section>

      {/* Best Practices */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Best Practices</h2>
        <div className="space-y-3">
          {[
            {
              title: 'Keep memories atomic',
              desc: 'Store one fact per memory. "Customer prefers email and has a $50K budget" should be two separate memories for better retrieval accuracy.',
            },
            {
              title: 'Use meaningful tags',
              desc: 'Tags improve filtering and boost relevance. Use consistent naming (e.g. always "customer-preference" not sometimes "pref" or "preference").',
            },
            {
              title: 'Set up system memories for guardrails',
              desc: 'System memories are always prioritized. Use them for compliance rules, safety policies, and business rules that every agent must follow.',
            },
            {
              title: 'Regularly prune stale memories',
              desc: 'Outdated memories can confuse agents. Set up periodic reviews to delete or update memories that are no longer accurate.',
            },
            {
              title: 'Let agents create memories naturally',
              desc: 'Enable auto-memory on AI nodes for workflows that benefit from learning. Agents will store observations that improve future runs.',
            },
            {
              title: 'Monitor memory growth',
              desc: 'Use the stats API to track memory growth over time. Excessive memories can slow retrieval and increase noise in results.',
            },
          ].map((item, i) => (
            <div key={i} className="flex gap-3 items-start">
              <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground mt-2 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm text-muted-foreground mt-0.5">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Privacy & Data Retention */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Privacy & Data Retention</h2>
        <p className="text-muted-foreground leading-relaxed">
          Memory data is subject to the same privacy and security controls as all other
          Stryda data. Here are the key considerations:
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            {
              icon: Lock,
              title: 'Tenant isolation',
              desc: 'Memories are strictly isolated per workspace. No cross-tenant access is possible at the storage or vector index level.',
            },
            {
              icon: Eye,
              title: 'Access control',
              desc: 'Memory access follows your workspace permissions. Only users with "memory:read" or "memory:write" scopes can view or modify memories.',
            },
            {
              icon: Trash2,
              title: 'Data deletion',
              desc: 'Deleting a memory removes it from both Firestore and the Pinecone vector index. Deletion is permanent and irreversible.',
            },
            {
              icon: Clock,
              title: 'Retention policies',
              desc: 'Configure auto-expiration for memories. Set TTLs by type (e.g. agent memories expire after 90 days, system memories never expire).',
            },
          ].map(item => (
            <div key={item.title} className="border border-border rounded-xl p-4 space-y-2">
              <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center">
                <item.icon size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </div>

        <CodeBlock
          language="json"
          code={`// Configure memory retention policy
PATCH /api/v1/memory/settings

{
  "retention": {
    "user_memory_ttl_days": null,
    "agent_memory_ttl_days": 90,
    "system_memory_ttl_days": null,
    "auto_prune_low_relevance": true,
    "prune_threshold": 0.1
  },
  "search": {
    "default_top_k": 5,
    "min_relevance_threshold": 0.3,
    "boost_system_memories": true
  }
}`}
        />

        <Callout type="warning" title="GDPR compliance">
          If a user requests data deletion under GDPR or similar regulations, use the bulk
          delete API to remove all memories associated with that user. Vector embeddings are
          also purged when the source memory is deleted.
        </Callout>
      </section>

      {/* Navigation */}
      <div className="border-t border-border pt-6 flex justify-between items-center">
        <Link
          to="/docs/cost-control"
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={14} />
          Cost Control
        </Link>
        <Link
          to="/docs/api"
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          Next: API Reference
          <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
