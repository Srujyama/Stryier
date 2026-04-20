import { useState } from 'react';
import { Link } from 'react-router-dom';
import { docsPath } from '../../lib/docsHost';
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
  Download,
  Upload,
  Settings,
  Filter,
  Layers,
  Edit3,
  Plus,
  BarChart3,
  RefreshCw,
} from 'lucide-react';

function CodeBlock({ code, language = 'json' }: { code: string; language?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => { navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 2000); };
  return (
    <div className="relative rounded-xl border border-border overflow-hidden bg-zinc-950 dark:bg-zinc-950">
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06] bg-white/[0.03]">
        <span className="text-xs font-medium text-zinc-500 uppercase tracking-wide">{language}</span>
        <button onClick={handleCopy} className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors px-2 py-0.5 rounded hover:bg-white/[0.06]">
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed text-zinc-300">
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
              desc: 'Facts about specific users and customers -- their preferences, history, and context. These are created manually via the Memory page, through chatbot interactions when a user shares information, or programmatically via the API. User memories let agents personalize every interaction based on what they know about each individual.',
              examples: ['Prefers email over phone', 'Budget ceiling is $50,000', 'Timezone is PST', 'Speaks Spanish as primary language'],
            },
            {
              icon: Bot,
              color: 'bg-violet-500/10 text-violet-500',
              title: 'Agent Memory',
              desc: 'Patterns and lessons that agents learn from workflow execution. These are created automatically when an AI node identifies repeatable insights worth remembering. Over time, agent memories allow workflows to skip unnecessary steps, ask better questions, and handle edge cases they have seen before.',
              examples: ['Refund requests usually need order ID first', 'Shipping complaints spike on Mondays', 'Legal reviews take 3-5 business days', 'Always verify email before account changes'],
            },
            {
              icon: Shield,
              color: 'bg-amber-500/10 text-amber-500',
              title: 'System Memory',
              desc: 'Performance data, optimization hints, and platform-level rules that apply across all agents. System memories include model routing suggestions, guardrails, and configuration created by admins. They are always prioritized during retrieval to ensure compliance and optimal performance.',
              examples: ['Claude Sonnet handles summarization better than Haiku', 'Never disclose internal pricing', 'Max refund without approval is $100', 'Route legal queries to GPT-4o for compliance'],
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

      {/* Memory in Action: Learning Over Time */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Memory in Action: Learning Over Time</h2>
        <p className="text-muted-foreground leading-relaxed">
          The real power of memory is visible across multiple workflow runs. Here is a
          concrete example showing how an agent handling refund requests improves its
          behavior automatically.
        </p>

        <div className="space-y-4 mt-4">
          {/* Run 1 */}
          <div className="border border-border rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-muted border border-border flex items-center justify-center text-xs font-bold text-muted-foreground">1</div>
              <h3 className="text-sm font-semibold text-foreground">Run 1 -- No memory available</h3>
            </div>
            <div className="pl-9 space-y-2 text-sm text-muted-foreground">
              <p><span className="font-medium text-foreground">Customer:</span> "I want a refund for my order."</p>
              <p><span className="font-medium text-foreground">Agent:</span> "I'd be happy to help. Could you tell me what the issue is?"</p>
              <p><span className="font-medium text-foreground">Customer:</span> "The item arrived damaged."</p>
              <p><span className="font-medium text-foreground">Agent:</span> "I'm sorry to hear that. Could you provide your order ID so I can look this up?"</p>
              <p className="text-xs italic text-muted-foreground">The agent needed two back-and-forth exchanges before asking for the order ID.</p>
            </div>
          </div>

          {/* Memory stored */}
          <div className="flex items-center gap-3 px-5">
            <RefreshCw size={14} className="text-violet-500 shrink-0" />
            <div className="text-sm">
              <span className="font-medium text-violet-500">Memory stored:</span>
              <span className="ml-1.5 text-muted-foreground">"Always ask for order ID first when handling refund requests -- customers always need to provide it, so requesting it upfront saves time."</span>
            </div>
          </div>

          {/* Run 2 */}
          <div className="border border-border rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-muted border border-border flex items-center justify-center text-xs font-bold text-muted-foreground">2</div>
              <h3 className="text-sm font-semibold text-foreground">Run 2 -- Memory recalled automatically</h3>
            </div>
            <div className="pl-9 space-y-2 text-sm text-muted-foreground">
              <p><span className="font-medium text-foreground">Customer:</span> "I need to return something."</p>
              <p><span className="font-medium text-foreground">Agent:</span> "Of course! Could you share your order ID? I'll pull up your order details and get this started right away."</p>
              <p className="text-xs italic text-muted-foreground">The agent proactively asks for the order ID in its first response, saving a full round trip.</p>
            </div>
          </div>

          {/* Memory stored again */}
          <div className="flex items-center gap-3 px-5">
            <RefreshCw size={14} className="text-violet-500 shrink-0" />
            <div className="text-sm">
              <span className="font-medium text-violet-500">Memory stored:</span>
              <span className="ml-1.5 text-muted-foreground">"Damaged-item refunds are approved faster when the customer attaches a photo. Suggest photo upload early in the conversation."</span>
            </div>
          </div>

          {/* Run 3 */}
          <div className="border border-border rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-muted border border-border flex items-center justify-center text-xs font-bold text-muted-foreground">3</div>
              <h3 className="text-sm font-semibold text-foreground">Run 3 -- Compounding improvements</h3>
            </div>
            <div className="pl-9 space-y-2 text-sm text-muted-foreground">
              <p><span className="font-medium text-foreground">Customer:</span> "My package arrived broken."</p>
              <p><span className="font-medium text-foreground">Agent:</span> "I'm sorry about that. Could you share your order ID and a photo of the damage? That will help me process your refund as quickly as possible."</p>
              <p className="text-xs italic text-muted-foreground">The agent now combines both learned behaviors -- asking for order ID and suggesting a photo -- in a single response.</p>
            </div>
          </div>
        </div>

        <Callout type="tip" title="Memories compound over time">
          Each workflow run can produce new agent memories. Over weeks of operation, agents
          develop deep procedural knowledge specific to your business, handling edge cases
          and optimizing conversations without any manual prompt engineering.
        </Callout>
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
          Pinecone-based semantic search is available on Governance and Compliance plans. On the
          Starter plan, memories are searchable via keyword matching in Firestore.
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

      {/* Memory Management */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Memory Management</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda provides multiple ways to create, edit, search, and delete memories.
          You can manage memories through the dashboard UI, the REST API, or the Python SDK.
        </p>

        <h3 className="text-lg font-semibold text-foreground mt-6">Adding Memories Manually</h3>
        <p className="text-muted-foreground leading-relaxed">
          You can add memories through the dashboard or the API. Dashboard users can navigate
          to the Memory page, click "Add Memory," and fill in the content, type, and tags.
          Programmatic users can use the create endpoint.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
          <div className="border border-border rounded-xl p-4 space-y-2">
            <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center">
              <Plus size={18} className="text-muted-foreground" />
            </div>
            <h3 className="text-sm font-semibold text-foreground">Via Dashboard</h3>
            <p className="text-sm text-muted-foreground">
              Go to <span className="font-mono text-xs bg-muted px-1.5 py-0.5 rounded">Memory</span> in the sidebar, click <span className="font-mono text-xs bg-muted px-1.5 py-0.5 rounded">Add Memory</span>, select a type (user, agent, or system), enter the content, add tags, and save.
            </p>
          </div>
          <div className="border border-border rounded-xl p-4 space-y-2">
            <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center">
              <Settings size={18} className="text-muted-foreground" />
            </div>
            <h3 className="text-sm font-semibold text-foreground">Via API / SDK</h3>
            <p className="text-sm text-muted-foreground">
              Use <span className="font-mono text-xs bg-muted px-1.5 py-0.5 rounded">POST /api/v1/memory</span> or <span className="font-mono text-xs bg-muted px-1.5 py-0.5 rounded">client.memory.create()</span> in the Python SDK. See the API Reference section above for full examples.
            </p>
          </div>
        </div>

        <h3 className="text-lg font-semibold text-foreground mt-6">Editing and Deleting Memories</h3>
        <CodeBlock
          language="json"
          code={`// Update an existing memory
PATCH /api/v1/memory/:id

{
  "content": "Customer budget ceiling is $75,000 for Q2",
  "tags": ["budget", "customer", "q2"]
}

// Delete a single memory
DELETE /api/v1/memory/:id

// Bulk delete by tag
DELETE /api/v1/memory?tag=outdated

// Bulk delete by type and age
DELETE /api/v1/memory?type=agent&older_than=90d`}
        />
        <p className="text-sm text-muted-foreground">
          In the dashboard, click any memory to open the detail view where you can edit its
          content, update tags, or delete it. Bulk selection is available for batch operations.
        </p>

        <h3 className="text-lg font-semibold text-foreground mt-6">Searching Memories</h3>
        <p className="text-muted-foreground leading-relaxed">
          Stryda supports both keyword search and semantic (vector-based) search. Keyword
          search is available on all plans. Semantic search, which finds memories by meaning
          rather than exact words, requires Pro or Enterprise.
        </p>
        <CodeBlock
          language="python"
          code={`# Keyword search (all plans)
results = client.memory.search(
    query="refund policy",
    mode="keyword",        # exact and partial matches
    type="system",         # filter by memory type
    tags=["policy"],       # filter by tags
    limit=10,
)

# Semantic search (Pro and Enterprise)
results = client.memory.search(
    query="what is the customer's spending limit?",
    mode="semantic",       # finds "budget ceiling", "financial cap", etc.
    min_relevance=0.5,     # only return strong matches
    limit=5,
)

# Combined search (Pro and Enterprise)
results = client.memory.search(
    query="shipping delays",
    mode="hybrid",         # keyword + semantic, merged by relevance
    limit=10,
)`}
        />

        <h3 className="text-lg font-semibold text-foreground mt-6">Exporting and Importing Memories</h3>
        <p className="text-muted-foreground leading-relaxed">
          Export memories to JSON for backup, migration, or auditing. Import memories from
          JSON to seed a new workspace or restore from backup.
        </p>
        <CodeBlock
          language="python"
          code={`# Export all memories to a JSON file
all_memories = client.memory.export(format="json")
with open("memories_backup.json", "w") as f:
    json.dump(all_memories, f, indent=2)

# Export filtered subset
agent_memories = client.memory.export(
    type="agent",
    tags=["refund"],
    format="json",
)

# Import memories from JSON
with open("memories_backup.json") as f:
    data = json.load(f)

result = client.memory.import_memories(
    memories=data,
    on_conflict="skip",  # "skip", "overwrite", or "merge"
)
print(f"Imported {result.created}, skipped {result.skipped}")`}
        />
        <CodeBlock
          language="json"
          code={`// REST API equivalents
GET  /api/v1/memory/export?type=agent&format=json
POST /api/v1/memory/import  { "memories": [...], "on_conflict": "skip" }`}
        />

        <h3 className="text-lg font-semibold text-foreground mt-6">Memory Limits by Plan</h3>
        <div className="border border-border rounded-xl overflow-hidden mt-3">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/50">
                <th className="text-left px-4 py-3 font-semibold text-foreground">Feature</th>
                <th className="text-left px-4 py-3 font-semibold text-foreground">Free</th>
                <th className="text-left px-4 py-3 font-semibold text-foreground">Pro</th>
                <th className="text-left px-4 py-3 font-semibold text-foreground">Enterprise</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr>
                <td className="px-4 py-2.5 text-muted-foreground">Total memories</td>
                <td className="px-4 py-2.5 text-muted-foreground">500</td>
                <td className="px-4 py-2.5 text-muted-foreground">25,000</td>
                <td className="px-4 py-2.5 text-muted-foreground">Unlimited</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-muted-foreground">Search mode</td>
                <td className="px-4 py-2.5 text-muted-foreground">Keyword only</td>
                <td className="px-4 py-2.5 text-muted-foreground">Keyword + Semantic</td>
                <td className="px-4 py-2.5 text-muted-foreground">Keyword + Semantic</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-muted-foreground">Auto-memory (agent learning)</td>
                <td className="px-4 py-2.5 text-muted-foreground">5 per workflow run</td>
                <td className="px-4 py-2.5 text-muted-foreground">50 per workflow run</td>
                <td className="px-4 py-2.5 text-muted-foreground">Unlimited</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-muted-foreground">Export / Import</td>
                <td className="px-4 py-2.5 text-muted-foreground">JSON only</td>
                <td className="px-4 py-2.5 text-muted-foreground">JSON + CSV</td>
                <td className="px-4 py-2.5 text-muted-foreground">JSON + CSV + API streaming</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-muted-foreground">Retention policies</td>
                <td className="px-4 py-2.5 text-muted-foreground">Fixed (90 days)</td>
                <td className="px-4 py-2.5 text-muted-foreground">Configurable</td>
                <td className="px-4 py-2.5 text-muted-foreground">Configurable + custom rules</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Memory Scoping */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Memory Scoping</h2>
        <p className="text-muted-foreground leading-relaxed">
          Not every memory should be available everywhere. Stryda lets you scope memories
          to specific workflows or make them globally available, and organize them with
          tags for fine-grained control.
        </p>

        <h3 className="text-lg font-semibold text-foreground mt-6">Workflow-scoped vs. Global Memories</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
          <div className="border border-border rounded-xl p-4 space-y-2">
            <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center">
              <Workflow size={18} className="text-muted-foreground" />
            </div>
            <h3 className="text-sm font-semibold text-foreground">Workflow-scoped</h3>
            <p className="text-sm text-muted-foreground">
              Memories tied to a specific workflow. Only recalled when that workflow (or its
              nodes) executes. Use for process-specific knowledge like "this API requires
              pagination" or "the approval threshold for this workflow is $500."
            </p>
          </div>
          <div className="border border-border rounded-xl p-4 space-y-2">
            <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center">
              <Layers size={18} className="text-muted-foreground" />
            </div>
            <h3 className="text-sm font-semibold text-foreground">Global</h3>
            <p className="text-sm text-muted-foreground">
              Memories available to every workflow and chatbot in the workspace. Use for
              company-wide policies, customer profiles, and cross-cutting knowledge that
              any agent might need.
            </p>
          </div>
        </div>

        <CodeBlock
          language="json"
          code={`// Create a workflow-scoped memory
POST /api/v1/memory

{
  "content": "Always verify shipping address before processing returns",
  "type": "agent",
  "scope": "workflow",
  "workflow_id": "wf_returns_handling",
  "tags": ["returns", "verification"]
}

// Create a global memory
POST /api/v1/memory

{
  "content": "Company holiday schedule: closed Dec 24-Jan 1",
  "type": "system",
  "scope": "global",
  "tags": ["schedule", "holidays"]
}`}
        />

        <h3 className="text-lg font-semibold text-foreground mt-6">Tag-based Organization</h3>
        <p className="text-muted-foreground leading-relaxed">
          Tags provide a flexible layer of organization on top of scoping. Use tags to group
          related memories, filter search results, and set up retention policies. Tags are
          free-form strings, but consistent naming improves retrieval quality.
        </p>
        <div className="border border-border rounded-xl p-5 bg-muted/30 mt-3">
          <div className="space-y-3">
            {[
              { tag: 'customer:<id>', desc: 'Tie memories to a specific customer for personalized recall' },
              { tag: 'workflow:<name>', desc: 'Associate memories with a workflow for scoped retrieval' },
              { tag: 'policy', desc: 'Mark compliance and business rules for priority boosting' },
              { tag: 'temporary', desc: 'Flag memories for periodic cleanup via retention rules' },
              { tag: 'verified', desc: 'Mark memories reviewed by a human for higher trust scoring' },
            ].map(item => (
              <div key={item.tag} className="flex items-start gap-3">
                <span className="shrink-0 text-xs font-mono px-2 py-1 rounded-md bg-muted border border-border text-foreground">{item.tag}</span>
                <span className="text-sm text-muted-foreground">{item.desc}</span>
              </div>
            ))}
          </div>
        </div>

        <h3 className="text-lg font-semibold text-foreground mt-6">Relevance Scoring</h3>
        <p className="text-muted-foreground leading-relaxed">
          When memories are retrieved, each one receives a relevance score from 0 to 1
          based on multiple factors. Understanding these factors helps you structure
          memories for better recall.
        </p>
        <div className="space-y-3 mt-3">
          {[
            {
              icon: Search,
              title: 'Semantic similarity',
              desc: 'How closely the memory meaning matches the current query or context. This is the primary factor and is computed via cosine similarity of embedding vectors.',
            },
            {
              icon: Tag,
              title: 'Tag overlap',
              desc: 'Memories sharing tags with the current workflow or query context receive a relevance boost (configurable, default +0.1 per matching tag).',
            },
            {
              icon: Clock,
              title: 'Recency',
              desc: 'More recently created or accessed memories receive a slight boost. This prevents stale knowledge from outranking fresh observations.',
            },
            {
              icon: Shield,
              title: 'Type priority',
              desc: 'System memories receive a configurable priority boost (default +0.15) to ensure guardrails and policies are always surfaced in results.',
            },
            {
              icon: BarChart3,
              title: 'Access frequency',
              desc: 'Memories that are recalled often are considered more valuable and receive a minor boost, reinforcing useful knowledge.',
            },
          ].map((item, i) => (
            <div key={i} className="flex gap-4 items-start">
              <div className="w-8 h-8 shrink-0 rounded-lg bg-muted border border-border flex items-center justify-center">
                <item.icon size={16} className="text-muted-foreground" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm text-muted-foreground mt-0.5">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <Callout type="info" title="Tuning relevance">
          You can adjust the weight of each scoring factor in the memory settings. For most
          workspaces, the defaults work well. Increase the type priority boost if you need
          strict policy enforcement, or increase the recency weight if your domain changes
          rapidly.
        </Callout>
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
          to={docsPath('/docs/cost-control')}
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={14} />
          Cost Control
        </Link>
        <Link
          to={docsPath('/docs/api')}
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          Next: API Reference
          <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
