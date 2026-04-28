/**
 * ClientSetupGuide — per-client step-by-step setup instructions.
 *
 * The bare config snippet on its own ("Paste this into your MCP client")
 * leaves a lot of users stuck:
 *   - "where do I paste it?"
 *   - "I pasted it, now what?"
 *   - "I'm getting a 401, what's wrong?"
 *
 * This component covers the gap: for every supported client kind we render
 * (1) where the config file lives, (2) how to apply the snippet,
 * (3) how to verify the connection works, (4) common error patterns +
 * fixes. The snippet itself is rendered next to this guide on the page.
 */

import type { ReactNode } from 'react';
import { ChevronRight, Terminal, FileText, CheckCircle2, AlertTriangle } from 'lucide-react';

export type ClientKind =
  | 'claude_desktop' | 'cursor' | 'curl' | 'custom'
  | 'zapier' | 'n8n' | 'make' | 'gumloop' | 'elevenlabs';

interface SetupGuide {
  /** Three-line summary surfaced as the lede above the steps. */
  lede: ReactNode;
  /** Where the config lives — usually a path. Rendered as code. */
  configPath?: string;
  /** Numbered steps the user follows after pasting the snippet. */
  steps: ReactNode[];
  /** Curl command (or instruction) to confirm the connection works. */
  verify: ReactNode;
  /** Common "I'm stuck on X" entries. */
  troubleshoot: { symptom: string; fix: ReactNode }[];
}

const macConfig = {
  claude_desktop: '~/Library/Application Support/Claude/claude_desktop_config.json',
  cursor: '~/.cursor/mcp.json',
};
const winConfig = {
  claude_desktop: '%APPDATA%\\Claude\\claude_desktop_config.json',
  cursor: '%USERPROFILE%\\.cursor\\mcp.json',
};

export const SETUP_GUIDES: Record<ClientKind, SetupGuide> = {
  claude_desktop: {
    lede: (
      <>
        Claude Desktop reads MCP servers from a JSON config in your user
        directory. The snippet to the right uses <code className="font-mono text-xs">mcp-remote</code> (a tiny npm bridge) so it works on every Claude Desktop build, including the ones that don't support remote HTTP natively. Needs Node.js installed (any version ≥18). Drop it into <code className="font-mono text-xs">mcpServers.stryda</code>, restart the app, and Stryda's two governance tools become available in every conversation.
      </>
    ),
    configPath: macConfig.claude_desktop,
    steps: [
      <>Confirm Node.js is installed: <code className="font-mono">node --version</code> in your terminal. If not, install with <code>brew install node</code> (macOS) or grab the LTS from <a href="https://nodejs.org" target="_blank" rel="noreferrer">nodejs.org</a>.</>,
      <>Quit Claude Desktop completely (<code>⌘Q</code> on macOS, or right-click the tray icon → Quit on Windows). Closing the window is not enough — the menu-bar/tray process must exit.</>,
      <>Open the config file in your editor:
        <ul className="ml-6 mt-1 list-disc text-xs space-y-0.5">
          <li>macOS: <code className="font-mono">{macConfig.claude_desktop}</code></li>
          <li>Windows: <code className="font-mono">{winConfig.claude_desktop}</code></li>
        </ul>
        If the file doesn't exist, create it with <code>{`{ "mcpServers": {} }`}</code> as the starting content.
      </>,
      <>Paste the snippet to the right into <code className="font-mono">mcpServers.stryda</code>. If you already have other MCP servers, add Stryda alongside them as a sibling key — don't overwrite.</>,
      <>Save the file, then reopen Claude Desktop. <strong>First launch will be slow</strong> (~5-10s) — npx downloads <code>mcp-remote</code> to your npm cache. After that, launches are instant.</>,
      <>Open any chat and ask <em>"What tools do you have?"</em>. Claude should mention <code className="font-mono">stryda_check_action</code> and <code className="font-mono">stryda_record_outcome</code>. If it does, your agent is live under governance.</>,
    ],
    verify: (
      <>
        In a Claude conversation: <em>"Use stryda_check_action to test a fake refund of $50."</em>
        {' '}You should see the JSON-RPC request in Claude's tool-use UI and a response from Stryda with a <code className="font-mono">decision</code> + <code className="font-mono">ledger_entry_id</code>. If the call returns successfully, every Claude tool from this point onwards is governed.
      </>
    ),
    troubleshoot: [
      {
        symptom: '"Some MCP servers could not be loaded" alert — "skipped: stryda".',
        fix: (
          <>
            Either (1) your <code className="font-mono">claude_desktop_config.json</code> has a JSON syntax error — common when adding stryda alongside existing servers; check that <code>mcpServers</code> contains all entries inside one outer object with comma separators; or (2) Node isn't installed — the snippet uses <code className="font-mono">npx mcp-remote</code> which requires Node ≥18. Run <code>node --version</code> to confirm.
          </>
        ),
      },
      {
        symptom: 'Newest Claude Desktop build supports remote HTTP — can I skip mcp-remote?',
        fix: (
          <>
            Yes, on Claude Desktop ≥1.5 you can use the simpler shape (no Node.js needed):{' '}
            <code className="font-mono text-[10px] block mt-1 whitespace-pre-wrap">{`"stryda": {
  "type": "http",
  "url": "https://mcp.stryda.ai/api/mcp",
  "headers": { "Authorization": "Bearer stryda_..." }
}`}</code>
            If your build accepts it, this is faster on launch (no npx hop). If you get the "skipped" alert, your build doesn't support remote HTTP natively yet — stick with the snippet to the right.
          </>
        ),
      },
      {
        symptom: '"Stryda" doesn\'t appear in Claude\'s tools list after restart.',
        fix: (
          <>
            Three usual causes: (1) JSON syntax error in the config — open the file in an editor that highlights JSON parse errors. (2) The file isn't where Claude expects — check the exact path for your OS above. (3) You restarted but Claude was still running in the menu bar — fully quit (⌘Q) instead of just closing the window.
          </>
        ),
      },
      {
        symptom: '401 "Invalid bearer token" when Claude calls stryda_check_action.',
        fix: (
          <>
            The token in your config is wrong, expired, or revoked. Click <strong>Rotate</strong> on this client in the Registered clients list below to mint a fresh token, copy the new <code className="font-mono">stryda_…</code> value into your config, restart Claude Desktop. Old tokens stop working immediately.
          </>
        ),
      },
      {
        symptom: '"connection refused" or transport errors in Claude\'s logs.',
        fix: (
          <>
            Verify the URL in your config is exactly <code className="font-mono">https://mcp.stryda.ai/api/mcp</code> — no typos, https not http. If you're behind a corporate firewall, your network may block the MCP transport endpoint; reach support@stryda.ai with your IP and we'll help diagnose.
          </>
        ),
      },
    ],
  },

  cursor: {
    lede: (
      <>
        Cursor 1.0+ reads MCP servers from <code className="font-mono text-xs">~/.cursor/mcp.json</code>.
        Drop the snippet in, reload the window, and Stryda governs every tool call your agent makes from inside Cursor.
      </>
    ),
    configPath: macConfig.cursor,
    steps: [
      <>Open or create the Cursor MCP config file:
        <ul className="ml-6 mt-1 list-disc text-xs space-y-0.5">
          <li>macOS / Linux: <code className="font-mono">{macConfig.cursor}</code></li>
          <li>Windows: <code className="font-mono">{winConfig.cursor}</code></li>
        </ul>
      </>,
      <>Paste the snippet into the file. If the file already has <code>mcpServers</code> entries, merge — don't overwrite.</>,
      <>In Cursor: <code>⌘⇧P</code> → "Reload Window" (or <code>Ctrl+Shift+P</code> on Windows/Linux). MCP configs only re-read on window reload.</>,
      <>Open Cursor's MCP panel (Settings → Features → MCP). You should see <strong>stryda</strong> listed with a green dot and 2 tools.</>,
    ],
    verify: (
      <>
        In a Cursor agent task: <em>"Call stryda.check_action with action_type=test."</em> The agent will invoke the tool; if you see a decision come back, Stryda is live. Cursor's MCP UI shows the call in real time.
      </>
    ),
    troubleshoot: [
      {
        symptom: '"stryda" listed but red dot / "failed to connect."',
        fix: (
          <>
            Hover the red dot to see the error. Most common: token typo, missing https://, or a firewall blocking outbound HTTPS to mcp.stryda.ai. Check the token by clicking <strong>Rotate</strong> below and pasting the new value.
          </>
        ),
      },
      {
        symptom: 'Reload Window doesn\'t pick up the new config.',
        fix: <>Quit Cursor entirely (⌘Q) and relaunch. Some Cursor builds cache MCP configs and need a full restart, not just a reload.</>,
      },
    ],
  },

  curl: {
    lede: (
      <>
        curl is the lowest-level way to talk to Stryda — useful for testing the connection, scripting one-off governance checks, or sanity-checking that your token works before wiring it into an agent framework.
      </>
    ),
    steps: [
      <>Copy the curl command to the right. The token is already substituted in.</>,
      <>Paste it into your terminal and run it.</>,
      <>You'll get back a JSON-RPC response with a <code className="font-mono">decision</code>, a <code className="font-mono">ledger_entry_id</code>, and a signed attestation JWT. That receipt is your proof Stryda governed the call.</>,
    ],
    verify: <>If the curl returns HTTP 200 with a JSON body, you're live. HTTP 401 means the token is wrong; HTTP 4xx means the request shape is off.</>,
    troubleshoot: [
      {
        symptom: 'curl returns HTTP 401 "Invalid bearer token."',
        fix: <>Token is wrong or revoked. Mint a fresh one via the form above and re-copy.</>,
      },
      {
        symptom: 'HTTP 422 with a list of "missing field" errors.',
        fix: <>The JSON body is missing required fields. Copy the snippet exactly — every field shown is required.</>,
      },
      {
        symptom: 'I got a "decision: deny" — what do I do?',
        fix: <>That's Stryda working correctly: there's a policy or scope rule that blocked your action. Open the Decisions tab on the dashboard to see which rule fired and why.</>,
      },
    ],
  },

  custom: {
    lede: (
      <>
        Any MCP client speaking JSON-RPC 2.0 over HTTP can connect to Stryda. The snippet shows the canonical request shape; adapt it to your client's transport layer.
      </>
    ),
    steps: [
      <>Configure your MCP client to POST to <code className="font-mono">https://mcp.stryda.ai/api/mcp</code> with header <code className="font-mono">Authorization: Bearer &lt;your-token&gt;</code>.</>,
      <>Send a JSON-RPC 2.0 envelope with <code>method: "tools/list"</code> first to confirm the connection. You should see <code className="font-mono">stryda.check_action</code> and <code className="font-mono">stryda.record_outcome</code> in the result.</>,
      <>For every tool your agent runs, call <code className="font-mono">stryda.check_action</code> first; only execute the underlying tool if the decision is <code>allow</code>.</>,
      <>After execution, call <code className="font-mono">stryda.record_outcome</code> with the actual <code>cost_usd</code> and <code>provider_ref</code> so the ledger row is complete.</>,
    ],
    verify: <>Hit <code className="font-mono">tools/list</code> and confirm the response lists both stryda tools. That's the connection check.</>,
    troubleshoot: [
      {
        symptom: 'JSON-RPC error -32600 "Invalid Request."',
        fix: <>Your envelope is missing <code className="font-mono">jsonrpc: "2.0"</code> or <code className="font-mono">id</code>. Both are required by spec.</>,
      },
      {
        symptom: 'The two stryda tools aren\'t in tools/list.',
        fix: <>You're hitting the wrong endpoint. Confirm the URL is <code className="font-mono">/api/mcp</code> (not <code>/mcp</code>) and you're using POST, not GET.</>,
      },
    ],
  },

  // ── Webhook fallbacks (compatibility-only, not the hero motion) ───────────

  zapier: {
    lede: (
      <>
        Zapier doesn't speak MCP, but you can govern any Zap step by inserting a <strong>Webhook by Zapier → Custom Request</strong> action between the trigger and the action. That webhook hits Stryda's compatibility endpoint, which translates the call into a governed <code className="font-mono">stryda.check_action</code> internally.
      </>
    ),
    steps: [
      <>In your Zap, after the trigger, add a step → <strong>Webhooks by Zapier</strong> → <strong>Custom Request</strong>.</>,
      <>Set Method = POST, URL = <code className="font-mono">https://mcp.stryda.ai/api/mcp</code>, and add a Header <code className="font-mono">Authorization: Bearer &lt;your-token&gt;</code>.</>,
      <>Paste the JSON body from the snippet to the right, replacing <code className="font-mono">{'{{previous_step.tool_name}}'}</code> with the actual tool name from your trigger.</>,
      <>Add a <strong>Filter by Zapier</strong> step after the webhook: only continue if <code className="font-mono">result.decision = allow</code>. This gates downstream actions on Stryda's decision.</>,
      <>Test the Zap. The Stryda webhook should return a 200 with a decision body.</>,
    ],
    verify: <>Trigger the Zap manually. The webhook step's "View data sent" should show your governed payload, and "View response" should show a decision.</>,
    troubleshoot: [
      {
        symptom: 'Webhook returns 401 Missing X-Stryda-Signature.',
        fix: <>That endpoint is the L2 webhook compatibility path which requires HMAC signing. For Zapier the simpler path is to use <code className="font-mono">/api/mcp</code> directly (Bearer auth), which is what the snippet shows. Make sure you're hitting <code>/api/mcp</code> not <code>/api/governance/webhook/ingest</code>.</>,
      },
      {
        symptom: 'Filter step always fails — decision is never "allow."',
        fix: <>Either your scope rules are denying the action (check Decisions on the dashboard), or you're reading the wrong field. The decision is at <code className="font-mono">result.content[0].text</code> as a JSON string — Zapier's filter needs to parse it first.</>,
      },
    ],
  },

  n8n: {
    lede: (
      <>
        n8n's HTTP Request node can call Stryda's MCP endpoint directly. Drop the request between your trigger and your tool-execution node, then use an IF node to branch on the decision.
      </>
    ),
    steps: [
      <>Add an <strong>HTTP Request</strong> node. Method = POST. URL = <code className="font-mono">https://mcp.stryda.ai/api/mcp</code>.</>,
      <>Add a header <code className="font-mono">Authorization: Bearer &lt;your-token&gt;</code> and <code className="font-mono">Content-Type: application/json</code>.</>,
      <>Paste the JSON body from the snippet. Use n8n expressions <code className="font-mono">{'{{ $json.tool_name }}'}</code> to pull values from the previous node.</>,
      <>Add an <strong>IF</strong> node after: condition = <code className="font-mono">{`{{ $json.result.decision === "allow" }}`}</code>. True branch runs the tool; False branch logs the deny reason.</>,
    ],
    verify: <>Run the workflow once. The HTTP Request node's output panel should show the decision JSON. The IF node should branch correctly.</>,
    troubleshoot: [
      {
        symptom: 'Request times out.',
        fix: <>n8n's default HTTP timeout is short. In the HTTP Request node options, set timeout to 30 seconds. Stryda's policy + budget pipeline can take 200-500ms; with cold-start latency you want headroom.</>,
      },
    ],
  },

  make: {
    lede: <>Make's HTTP module ("Make a Request") talks to Stryda the same way every other webhook does — POST JSON-RPC 2.0 to <code className="font-mono">/api/mcp</code> with a Bearer header.</>,
    steps: [
      <>Add a <strong>HTTP → Make a Request</strong> module after your trigger.</>,
      <>URL = <code className="font-mono">https://mcp.stryda.ai/api/mcp</code>, Method = POST, Body = Raw, Content-Type = application/json.</>,
      <>Paste the snippet body. Map <code className="font-mono">{'{{previous_step.tool_name}}'}</code> to your bundle fields.</>,
      <>Add a Router with two routes: filter on <code className="font-mono">decision = allow</code> for the success path; filter on anything else for the deny/escalate path.</>,
    ],
    verify: <>Run once. The HTTP module should show 200 status and a decision body in the output bundle.</>,
    troubleshoot: [
      {
        symptom: 'Make returns the body as a string, not parsed JSON.',
        fix: <>In the HTTP module, set "Parse response" to "Yes". Otherwise downstream filters can't see the fields.</>,
      },
    ],
  },

  gumloop: {
    lede: <>Gumloop's HTTP Request node hits Stryda's MCP endpoint. The pattern is identical to n8n.</>,
    steps: [
      <>Add an <strong>HTTP Request</strong> node. Method=POST. URL=<code className="font-mono">https://mcp.stryda.ai/api/mcp</code>.</>,
      <>Headers: <code className="font-mono">Authorization: Bearer &lt;token&gt;</code>, <code className="font-mono">Content-Type: application/json</code>.</>,
      <>Paste the body. Use Gumloop's variable syntax to inject tool name + args from prior nodes.</>,
      <>Branch on the decision before calling the actual tool.</>,
    ],
    verify: <>Run with a sample input. Confirm you get a 200 + decision back before adding it to a production flow.</>,
    troubleshoot: [],
  },

  elevenlabs: {
    lede: <>ElevenLabs custom tools can be governed by inserting a Stryda check before the actual tool execution. Use a webhook tool that POSTs to <code className="font-mono">/api/mcp</code> first.</>,
    steps: [
      <>In the ElevenLabs agent UI, add a <strong>custom tool</strong> with method=POST, URL=<code className="font-mono">https://mcp.stryda.ai/api/mcp</code>.</>,
      <>Add the Authorization header with your bearer token.</>,
      <>Paste the body template. ElevenLabs tools receive args from the agent's tool-call; map them into the JSON body.</>,
      <>Configure the tool's response handling: only continue the conversation flow if decision=allow.</>,
    ],
    verify: <>Have your voice agent invoke the tool in a test conversation. The ElevenLabs UI shows the request + response inline.</>,
    troubleshoot: [],
  },
};

export function ClientSetupGuide({ kind }: { kind: ClientKind }) {
  const guide = SETUP_GUIDES[kind];
  if (!guide) return null;

  return (
    <div className="space-y-6 text-sm">
      {/* Lede */}
      <p className="leading-relaxed text-muted-foreground">{guide.lede}</p>

      {/* Config path callout (only if applicable) */}
      {guide.configPath && (
        <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/30 p-3">
          <FileText size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="text-xs">
            <p className="font-medium mb-0.5">Config file path</p>
            <code className="font-mono">{guide.configPath}</code>
          </div>
        </div>
      )}

      {/* Steps */}
      <div>
        <p className="page-eyebrow mb-3 flex items-center gap-1.5">
          <Terminal size={11} aria-hidden="true" /> Steps
        </p>
        <ol className="space-y-3">
          {guide.steps.map((step, i) => (
            <li key={i} className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border text-[10px] font-mono">
                {i + 1}
              </span>
              <div className="flex-1 leading-relaxed">{step}</div>
            </li>
          ))}
        </ol>
      </div>

      {/* Verify */}
      <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-4">
        <p className="page-eyebrow mb-2 flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 size={11} aria-hidden="true" /> Verify it works
        </p>
        <div className="text-sm leading-relaxed">{guide.verify}</div>
      </div>

      {/* Troubleshoot */}
      {guide.troubleshoot.length > 0 && (
        <div>
          <p className="page-eyebrow mb-3 flex items-center gap-1.5">
            <AlertTriangle size={11} aria-hidden="true" /> Common issues
          </p>
          <ul className="space-y-3">
            {guide.troubleshoot.map((t, i) => (
              <li key={i} className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs font-medium mb-1.5 flex items-start gap-2">
                  <ChevronRight size={12} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span>{t.symptom}</span>
                </p>
                <div className="text-xs leading-relaxed text-muted-foreground pl-5">{t.fix}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
