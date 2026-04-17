/**
 * Firestore-backed API layer.
 * Drop-in replacement for client.ts / demoApi.ts — same interface,
 * but all data is persisted to Firebase Firestore under each user's uid.
 *
 * Firestore structure:
 *   users/{uid}                          — user profile
 *   users/{uid}/workflows/{id}           — workflow documents
 *   users/{uid}/runs/{id}                — workflow run documents
 *   users/{uid}/approvals/{id}           — approval documents
 *   users/{uid}/memories/{id}            — memory entries
 *   users/{uid}/webhooks/{id}            — webhook endpoints
 *   users/{uid}/platformKeys/{id}        — platform API keys
 *   users/{uid}/connections/{id}         — app connections
 *   users/{uid}/notifications/{id}       — notifications
 *   users/{uid}/budget/config            — single budget config doc
 *   users/{uid}/providerKeys/{id}        — AI provider keys
 */

import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  query, where, orderBy, Timestamp, writeBatch,
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { waitForAuth } from '../lib/authedFetch';
import type {
  DashboardStats, WorkflowOut, RunOut, ApprovalOut,
  SpendSummary, BudgetConfigOut, Budget, EnforcementAction,
  AnalyticsData, TemplateOut, MemoryOut,
  MemoryCreate, MemoryStats, MemoryInsights, MemoryImportResult, MemorySimilarResult,
  WebhookEndpointOut, PlatformKeyOut,
  CatalogApp, AppConnection, CategoryCount, NotificationOut,
  UserOut, ProviderKeyOut,
} from './types';

// ── Helpers ──

function getUid(): string {
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  return user.uid;
}

/** Get an auth token, waiting for Firebase to initialize first */
async function getToken(): Promise<string | undefined> {
  await waitForAuth();
  return auth.currentUser?.getIdToken();
}

/** Reference to a user-scoped collection */
function userCol(sub: string) {
  return collection(db, 'users', getUid(), sub);
}

/** Reference to a specific user-scoped document */
function userDoc(sub: string, id: string) {
  return doc(db, 'users', getUid(), sub, id);
}

/** Convert Firestore Timestamps to ISO strings in an object */
function normalizeDates<T extends Record<string, unknown>>(data: T): T {
  const result = { ...data };
  for (const key of Object.keys(result)) {
    const val = result[key];
    if (val instanceof Timestamp) {
      (result as Record<string, unknown>)[key] = val.toDate().toISOString();
    }
  }
  return result;
}

/** Get all docs from a user-scoped collection */
export async function getAllDocs<T>(sub: string): Promise<T[]> {
  const snap = await getDocs(userCol(sub));
  return snap.docs.map(d => normalizeDates({ id: d.id, ...d.data() }) as T);
}

// ── Static catalog data (not user-specific) ──

const CATALOG: CatalogApp[] = [
  { id: 'slack', name: 'Slack', description: 'Send messages, create channels, manage notifications', category: 'Communication', icon_url: 'https://cdn.simpleicons.org/slack', color: '#4A154B', auth_type: 'oauth2', is_available: true, is_popular: true, api_key_url: 'https://api.slack.com/apps', action_count: 3, trigger_count: 1, actions: [
    { key: 'send_message', label: 'Send Message', description: 'Send a message to a channel or user', type: 'action', endpoint: '/chat.postMessage', method: 'POST', fields: [
      { key: 'channel', label: 'Channel', type: 'string', required: true, default: '', description: 'Channel ID or name (e.g., #general)', options: [] },
      { key: 'text', label: 'Message Text', type: 'text', required: true, default: '', description: 'The message content', options: [] },
    ]},
    { key: 'create_channel', label: 'Create Channel', description: 'Create a new Slack channel', type: 'action', endpoint: '/conversations.create', method: 'POST', fields: [
      { key: 'name', label: 'Channel Name', type: 'string', required: true, default: '', description: 'Name for the new channel', options: [] },
    ]},
    { key: 'new_message', label: 'New Message', description: 'Triggers when a new message is posted', type: 'trigger', endpoint: '', method: 'POST', fields: [] },
  ]},
  { id: 'gmail', name: 'Gmail', description: 'Send emails, read inbox, manage labels', category: 'Communication', icon_url: 'https://cdn.simpleicons.org/gmail', color: '#EA4335', auth_type: 'oauth2', is_available: true, is_popular: true, api_key_url: 'https://console.cloud.google.com/apis/credentials', action_count: 1, trigger_count: 1, actions: [
    { key: 'send_email', label: 'Send Email', description: 'Send an email', type: 'action', endpoint: '/users/me/messages/send', method: 'POST', fields: [
      { key: 'to', label: 'To', type: 'email', required: true, default: '', description: 'Recipient email address', options: [] },
      { key: 'subject', label: 'Subject', type: 'string', required: true, default: '', description: 'Email subject line', options: [] },
      { key: 'body', label: 'Body', type: 'text', required: true, default: '', description: 'Email body', options: [] },
    ]},
    { key: 'new_email', label: 'New Email', description: 'Triggers on new email', type: 'trigger', endpoint: '', method: 'POST', fields: [] },
  ]},
  { id: 'google_sheets', name: 'Google Sheets', description: 'Read, write, and update spreadsheet data', category: 'Productivity', icon_url: 'https://cdn.simpleicons.org/googlesheets', color: '#34A853', auth_type: 'oauth2', is_available: true, is_popular: true, api_key_url: 'https://console.cloud.google.com/apis/credentials', action_count: 3, trigger_count: 1, actions: [
    { key: 'append_row', label: 'Append Row', description: 'Add a row to a spreadsheet', type: 'action', endpoint: '/spreadsheets/{spreadsheet_id}/values/{range}:append', method: 'POST', fields: [
      { key: 'spreadsheet_id', label: 'Spreadsheet ID', type: 'string', required: true, default: '', description: 'The ID from the spreadsheet URL', options: [] },
      { key: 'range', label: 'Range', type: 'string', required: true, default: 'Sheet1', description: 'Sheet range (e.g., Sheet1!A:Z)', options: [] },
      { key: 'values', label: 'Row Values', type: 'text', required: true, default: '', description: 'Comma-separated values for the new row', options: [] },
    ]},
    { key: 'read_rows', label: 'Read Rows', description: 'Read rows from a sheet', type: 'action', endpoint: '/spreadsheets/{spreadsheet_id}/values/{range}', method: 'GET', fields: [
      { key: 'spreadsheet_id', label: 'Spreadsheet ID', type: 'string', required: true, default: '', description: 'The ID from the spreadsheet URL', options: [] },
      { key: 'range', label: 'Range', type: 'string', required: true, default: '', description: 'Range to read (e.g., Sheet1!A1:D10)', options: [] },
    ]},
    { key: 'new_row', label: 'New Row', description: 'Triggers when a row is added', type: 'trigger', endpoint: '', method: 'POST', fields: [] },
  ]},
  { id: 'openai_app', name: 'OpenAI', description: 'Generate text, images, embeddings, and more', category: 'AI & ML', icon_url: 'https://cdn.simpleicons.org/openai/white', color: '#412991', auth_type: 'api_key', is_available: true, is_popular: true, api_key_url: 'https://platform.openai.com/api-keys', action_count: 2, trigger_count: 0, actions: [
    { key: 'chat_completion', label: 'Chat Completion', description: 'Generate a chat response', type: 'action', endpoint: '/chat/completions', method: 'POST', fields: [
      { key: 'model', label: 'Model', type: 'string', required: true, default: 'gpt-4o', description: 'Model ID (e.g., gpt-4o, gpt-4o-mini)', options: [] },
      { key: 'messages', label: 'Messages', type: 'text', required: true, default: '', description: 'JSON array of messages [{role, content}]', options: [] },
      { key: 'temperature', label: 'Temperature', type: 'number', required: false, default: '0.7', description: 'Sampling temperature (0-2)', options: [] },
    ]},
    { key: 'create_embedding', label: 'Create Embedding', description: 'Create text embeddings', type: 'action', endpoint: '/embeddings', method: 'POST', fields: [
      { key: 'model', label: 'Model', type: 'string', required: true, default: 'text-embedding-3-small', description: 'Embedding model ID', options: [] },
      { key: 'input', label: 'Input Text', type: 'text', required: true, default: '', description: 'Text to embed', options: [] },
    ]},
  ]},
  { id: 'stripe', name: 'Stripe', description: 'Create charges, manage subscriptions, handle invoices', category: 'Payments', icon_url: 'https://cdn.simpleicons.org/stripe', color: '#635BFF', auth_type: 'api_key', is_available: true, is_popular: true, api_key_url: 'https://dashboard.stripe.com/apikeys', action_count: 2, trigger_count: 1, actions: [
    { key: 'create_charge', label: 'Create Charge', description: 'Create a one-time charge', type: 'action', endpoint: '/charges', method: 'POST', fields: [
      { key: 'amount', label: 'Amount (cents)', type: 'number', required: true, default: '', description: 'Charge amount in cents (e.g., 1000 = $10.00)', options: [] },
      { key: 'currency', label: 'Currency', type: 'string', required: true, default: 'usd', description: 'Three-letter currency code', options: [] },
      { key: 'source', label: 'Source/Token', type: 'string', required: true, default: '', description: 'Payment source token or card ID', options: [] },
    ]},
    { key: 'create_customer', label: 'Create Customer', description: 'Create a new customer', type: 'action', endpoint: '/customers', method: 'POST', fields: [
      { key: 'email', label: 'Email', type: 'email', required: true, default: '', description: 'Customer email address', options: [] },
      { key: 'name', label: 'Name', type: 'string', required: false, default: '', description: 'Customer full name', options: [] },
    ]},
    { key: 'new_payment', label: 'New Payment', description: 'Triggers on successful payment', type: 'trigger', endpoint: '', method: 'POST', fields: [] },
  ]},
  { id: 'notion', name: 'Notion', description: 'Create pages, update databases, manage workspace', category: 'Productivity', icon_url: 'https://cdn.simpleicons.org/notion', color: '#000000', auth_type: 'oauth2', is_available: true, is_popular: true, api_key_url: 'https://www.notion.so/my-integrations', action_count: 3, trigger_count: 1, actions: [
    { key: 'create_page', label: 'Create Page', description: 'Create a new Notion page', type: 'action', endpoint: '/pages', method: 'POST', fields: [
      { key: 'parent_id', label: 'Parent Page/DB ID', type: 'string', required: true, default: '', description: 'ID of the parent page or database', options: [] },
      { key: 'title', label: 'Title', type: 'string', required: true, default: '', description: 'Page title', options: [] },
      { key: 'content', label: 'Content', type: 'text', required: false, default: '', description: 'Page content (markdown)', options: [] },
    ]},
    { key: 'add_db_row', label: 'Add Database Row', description: 'Add a row to a Notion database', type: 'action', endpoint: '/pages', method: 'POST', fields: [
      { key: 'database_id', label: 'Database ID', type: 'string', required: true, default: '', description: 'The Notion database ID', options: [] },
      { key: 'properties', label: 'Properties', type: 'text', required: true, default: '', description: 'JSON object of row properties', options: [] },
    ]},
    { key: 'new_db_row', label: 'New Database Row', description: 'Triggers on new row', type: 'trigger', endpoint: '', method: 'POST', fields: [] },
  ]},
  { id: 'github', name: 'GitHub', description: 'Create issues, PRs, manage repos', category: 'Developer Tools', icon_url: 'https://cdn.simpleicons.org/github/white', color: '#181717', auth_type: 'oauth2', is_available: true, is_popular: true, api_key_url: 'https://github.com/settings/tokens', action_count: 2, trigger_count: 2, actions: [
    { key: 'create_issue', label: 'Create Issue', description: 'Create a new issue', type: 'action', endpoint: '/repos/{owner}/{repo}/issues', method: 'POST', fields: [
      { key: 'owner', label: 'Owner', type: 'string', required: true, default: '', description: 'Repository owner', options: [] },
      { key: 'repo', label: 'Repository', type: 'string', required: true, default: '', description: 'Repository name', options: [] },
      { key: 'title', label: 'Title', type: 'string', required: true, default: '', description: 'Issue title', options: [] },
      { key: 'body', label: 'Body', type: 'text', required: false, default: '', description: 'Issue description (Markdown)', options: [] },
    ]},
    { key: 'new_issue', label: 'New Issue', description: 'Triggers on new issue', type: 'trigger', endpoint: '', method: 'POST', fields: [] },
    { key: 'new_pr', label: 'New Pull Request', description: 'Triggers on new PR', type: 'trigger', endpoint: '', method: 'POST', fields: [] },
  ]},
  { id: 'hubspot', name: 'HubSpot', description: 'Manage contacts, deals, companies, and tickets', category: 'CRM & Sales', icon_url: 'https://cdn.simpleicons.org/hubspot', color: '#FF7A59', auth_type: 'oauth2', is_available: true, is_popular: true, api_key_url: 'https://developers.hubspot.com/docs/api/private-apps', action_count: 3, trigger_count: 1, actions: [
    { key: 'create_contact', label: 'Create Contact', description: 'Create a new contact', type: 'action', endpoint: '/crm/v3/objects/contacts', method: 'POST', fields: [
      { key: 'email', label: 'Email', type: 'email', required: true, default: '', description: 'Contact email address', options: [] },
      { key: 'firstname', label: 'First Name', type: 'string', required: false, default: '', description: 'Contact first name', options: [] },
      { key: 'lastname', label: 'Last Name', type: 'string', required: false, default: '', description: 'Contact last name', options: [] },
    ]},
    { key: 'create_deal', label: 'Create Deal', description: 'Create a new deal', type: 'action', endpoint: '/crm/v3/objects/deals', method: 'POST', fields: [
      { key: 'dealname', label: 'Deal Name', type: 'string', required: true, default: '', description: 'Name of the deal', options: [] },
      { key: 'amount', label: 'Amount', type: 'number', required: false, default: '', description: 'Deal amount', options: [] },
    ]},
    { key: 'new_contact', label: 'New Contact', description: 'Triggers on new contact', type: 'trigger', endpoint: '', method: 'POST', fields: [] },
  ]},
  { id: 'sendgrid', name: 'SendGrid', description: 'Send transactional and marketing emails', category: 'Email', icon_url: 'https://cdn.simpleicons.org/sendgrid', color: '#1A82E2', auth_type: 'api_key', is_available: true, is_popular: true, api_key_url: 'https://app.sendgrid.com/settings/api_keys', action_count: 1, trigger_count: 0, actions: [
    { key: 'send_email', label: 'Send Email', description: 'Send a transactional email', type: 'action', endpoint: '/mail/send', method: 'POST', fields: [
      { key: 'to', label: 'To Email', type: 'email', required: true, default: '', description: 'Recipient email address', options: [] },
      { key: 'subject', label: 'Subject', type: 'string', required: true, default: '', description: 'Email subject line', options: [] },
      { key: 'content', label: 'Content', type: 'text', required: true, default: '', description: 'Email body (HTML or plain text)', options: [] },
      { key: 'from', label: 'From Email', type: 'email', required: true, default: '', description: 'Verified sender email', options: [] },
    ]},
  ]},
  { id: 'twilio', name: 'Twilio', description: 'Send SMS, make calls, WhatsApp messaging', category: 'Communication', icon_url: 'https://cdn.simpleicons.org/twilio', color: '#F22F46', auth_type: 'api_key', is_available: true, is_popular: true, api_key_url: 'https://console.twilio.com', action_count: 2, trigger_count: 0, actions: [
    { key: 'send_sms', label: 'Send SMS', description: 'Send an SMS message', type: 'action', endpoint: '/Accounts/{account_sid}/Messages.json', method: 'POST', fields: [
      { key: 'To', label: 'To Phone Number', type: 'string', required: true, default: '', description: 'Recipient phone (E.164 format)', options: [] },
      { key: 'From', label: 'From Phone Number', type: 'string', required: true, default: '', description: 'Your Twilio phone number', options: [] },
      { key: 'Body', label: 'Message Body', type: 'text', required: true, default: '', description: 'The SMS message text', options: [] },
    ]},
  ]},
  { id: 'discord', name: 'Discord', description: 'Send messages, manage servers', category: 'Communication', icon_url: 'https://cdn.simpleicons.org/discord', color: '#5865F2', auth_type: 'oauth2', is_available: true, is_popular: true, api_key_url: 'https://discord.com/developers/applications', action_count: 2, trigger_count: 0, actions: [
    { key: 'send_message', label: 'Send Message', description: 'Send a message to a channel', type: 'action', endpoint: '/channels/{channel_id}/messages', method: 'POST', fields: [
      { key: 'channel_id', label: 'Channel ID', type: 'string', required: true, default: '', description: 'The Discord channel ID', options: [] },
      { key: 'content', label: 'Message Content', type: 'text', required: true, default: '', description: 'The message text', options: [] },
    ]},
  ]},
  { id: 'anthropic_app', name: 'Anthropic', description: 'Claude AI for text generation and analysis', category: 'AI & ML', icon_url: 'https://cdn.simpleicons.org/anthropic/white', color: '#191919', auth_type: 'api_key', is_available: true, is_popular: true, api_key_url: 'https://console.anthropic.com/settings/keys', action_count: 1, trigger_count: 0, actions: [
    { key: 'create_message', label: 'Create Message', description: 'Generate a response with Claude', type: 'action', endpoint: '/messages', method: 'POST', fields: [
      { key: 'model', label: 'Model', type: 'string', required: true, default: 'claude-sonnet-4-20250514', description: 'Model ID', options: [] },
      { key: 'messages', label: 'Messages', type: 'text', required: true, default: '', description: 'JSON array of messages [{role, content}]', options: [] },
      { key: 'max_tokens', label: 'Max Tokens', type: 'number', required: true, default: '1024', description: 'Maximum tokens to generate', options: [] },
    ]},
  ]},
  { id: 'airtable', name: 'Airtable', description: 'Create, read, update records in bases', category: 'Productivity', icon_url: 'https://cdn.simpleicons.org/airtable', color: '#18BFFF', auth_type: 'oauth2', is_available: true, is_popular: true, api_key_url: 'https://airtable.com/create/tokens', action_count: 2, trigger_count: 1, actions: [
    { key: 'create_record', label: 'Create Record', description: 'Create a new record', type: 'action', endpoint: '/{base_id}/{table_name}', method: 'POST', fields: [
      { key: 'base_id', label: 'Base ID', type: 'string', required: true, default: '', description: 'The Airtable base ID', options: [] },
      { key: 'table_name', label: 'Table Name', type: 'string', required: true, default: '', description: 'Name of the table', options: [] },
      { key: 'fields', label: 'Fields', type: 'text', required: true, default: '', description: 'JSON object of field name to value pairs', options: [] },
    ]},
    { key: 'new_record', label: 'New Record', description: 'Triggers on new record', type: 'trigger', endpoint: '', method: 'POST', fields: [] },
  ]},
  { id: 'jira', name: 'Jira', description: 'Create issues, manage sprints, track projects', category: 'Developer Tools', icon_url: 'https://cdn.simpleicons.org/jira', color: '#0052CC', auth_type: 'oauth2', is_available: true, is_popular: true, api_key_url: 'https://id.atlassian.com/manage-profile/security/api-tokens', action_count: 2, trigger_count: 1, actions: [
    { key: 'create_issue', label: 'Create Issue', description: 'Create a new Jira issue', type: 'action', endpoint: '/rest/api/3/issue', method: 'POST', fields: [
      { key: 'project_key', label: 'Project Key', type: 'string', required: true, default: '', description: 'Jira project key (e.g., PROJ)', options: [] },
      { key: 'summary', label: 'Summary', type: 'string', required: true, default: '', description: 'Issue title/summary', options: [] },
      { key: 'description', label: 'Description', type: 'text', required: false, default: '', description: 'Issue description', options: [] },
      { key: 'issuetype', label: 'Issue Type', type: 'select', required: true, default: 'Task', description: 'Type of issue', options: ['Task', 'Bug', 'Story', 'Epic'] },
    ]},
    { key: 'new_issue', label: 'New Issue', description: 'Triggers on new issue', type: 'trigger', endpoint: '', method: 'POST', fields: [] },
  ]},
  { id: 'salesforce', name: 'Salesforce', description: 'Manage leads, contacts, opportunities', category: 'CRM & Sales', icon_url: 'https://cdn.simpleicons.org/salesforce', color: '#00A1E0', auth_type: 'oauth2', is_available: true, is_popular: true, api_key_url: 'https://help.salesforce.com/s/articleView?id=sf.user_security_token.htm', action_count: 2, trigger_count: 0, actions: [
    { key: 'create_lead', label: 'Create Lead', description: 'Create a new lead', type: 'action', endpoint: '/sobjects/Lead', method: 'POST', fields: [
      { key: 'LastName', label: 'Last Name', type: 'string', required: true, default: '', description: 'Lead last name', options: [] },
      { key: 'Company', label: 'Company', type: 'string', required: true, default: '', description: 'Company name', options: [] },
      { key: 'Email', label: 'Email', type: 'email', required: false, default: '', description: 'Lead email', options: [] },
    ]},
    { key: 'create_opportunity', label: 'Create Opportunity', description: 'Create a new opportunity', type: 'action', endpoint: '/sobjects/Opportunity', method: 'POST', fields: [
      { key: 'Name', label: 'Opportunity Name', type: 'string', required: true, default: '', description: 'Name of the opportunity', options: [] },
      { key: 'StageName', label: 'Stage', type: 'string', required: true, default: '', description: 'Opportunity stage', options: [] },
      { key: 'CloseDate', label: 'Close Date', type: 'string', required: true, default: '', description: 'Expected close date (YYYY-MM-DD)', options: [] },
    ]},
  ]},
  { id: 'webhook', name: 'Webhooks', description: 'Send and receive HTTP webhooks to any URL', category: 'Automation', icon_url: 'https://cdn.simpleicons.org/webhook/white', color: '#000000', auth_type: 'none', is_available: true, is_popular: true, action_count: 1, trigger_count: 1, actions: [
    { key: 'send_request', label: 'Send HTTP Request', description: 'Make a custom HTTP request to any URL', type: 'action', endpoint: '', method: 'POST', fields: [
      { key: 'url', label: 'URL', type: 'url', required: true, default: '', description: 'The full URL to send the request to', options: [] },
      { key: 'method', label: 'HTTP Method', type: 'select', required: true, default: 'POST', description: 'HTTP method', options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
      { key: 'headers', label: 'Headers', type: 'text', required: false, default: '', description: 'JSON object of headers', options: [] },
      { key: 'body', label: 'Body', type: 'text', required: false, default: '', description: 'Request body (JSON)', options: [] },
    ]},
    { key: 'receive_webhook', label: 'Receive Webhook', description: 'Triggers on incoming webhook', type: 'trigger', endpoint: '', method: 'POST', fields: [] },
  ]},
];

// ══════════════════════════════════════════════════════════════
// ── Workflows ──
// ══════════════════════════════════════════════════════════════

export const firestoreWorkflows = {
  list: async (): Promise<WorkflowOut[]> => {
    const snap = await getDocs(
      query(userCol('workflows'), where('is_template', '==', false))
    );
    return snap.docs.map(d => normalizeDates({ id: d.id, ...d.data() }) as WorkflowOut);
  },

  get: async (id: string): Promise<WorkflowOut> => {
    const snap = await getDoc(userDoc('workflows', id));
    if (!snap.exists()) throw new Error('Workflow not found');
    return normalizeDates({ id: snap.id, ...snap.data() }) as WorkflowOut;
  },

  create: async (data: Partial<WorkflowOut>): Promise<WorkflowOut> => {
    const id = `wf-${Date.now()}`;
    const now = new Date().toISOString();
    const wf: WorkflowOut = {
      id,
      name: data.name || 'New Workflow',
      description: data.description || '',
      canvas_data: data.canvas_data || { nodes: [], edges: [] },
      budget_limit_per_run: data.budget_limit_per_run ?? 1.0,
      monthly_budget: data.monthly_budget ?? 50.0,
      is_active: data.is_active ?? false,
      is_template: false,
      template_category: '',
      trigger_type: data.trigger_type || 'manual',
      cron_expression: data.cron_expression || '',
      created_at: now,
      updated_at: now,
    };
    await setDoc(userDoc('workflows', id), wf);
    return wf;
  },

  update: async (id: string, data: Partial<WorkflowOut>): Promise<WorkflowOut> => {
    const ref = userDoc('workflows', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Workflow not found');
    // Deep-strip undefined values — Firestore rejects them even in nested objects
    const stripUndefined = (obj: unknown): unknown => {
      if (obj === undefined) return null;
      if (obj === null || typeof obj !== 'object') return obj;
      if (Array.isArray(obj)) return obj.map(stripUndefined);
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (v !== undefined) out[k] = stripUndefined(v);
      }
      return out;
    };
    const clean = stripUndefined({ ...data, updated_at: new Date().toISOString() }) as Record<string, unknown>;
    await updateDoc(ref, clean);
    return normalizeDates({ id: snap.id, ...snap.data(), ...clean }) as WorkflowOut;
  },

  delete: async (id: string): Promise<{ message: string }> => {
    await deleteDoc(userDoc('workflows', id));
    return { message: 'Deleted' };
  },

  run: async (id: string, input_data: Record<string, unknown> = {}): Promise<RunOut> => {
    const { backendWorkflows } = await import('./backendApi');
    // Sync the workflow canvas to the backend Postgres DB so the engine can read it
    const wfRef = userDoc('workflows', id);
    const wfSnap = await getDoc(wfRef);
    if (!wfSnap.exists()) throw new Error('Workflow not found');
    const wf = normalizeDates({ id: wfSnap.id, ...wfSnap.data() }) as WorkflowOut & { backend_workflow_id?: string };

    // Always upsert to ensure backend has latest canvas_data
    let backendId: string;
    try {
      backendId = await backendWorkflows.upsert(wf);
    } catch (e) {
      const msg = (e as Error).message || '';
      if (msg.includes('fetch') || msg.includes('NetworkError') || msg.includes('Cannot reach')) {
        throw new Error('Cannot connect to the backend server. Please check your internet connection and try again.');
      }
      throw new Error(`Failed to sync workflow before running: ${msg}`);
    }

    // Cache the backend ID back to Firestore (with error handling)
    if (backendId !== wf.backend_workflow_id) {
      try {
        await updateDoc(wfRef, { backend_workflow_id: backendId });
      } catch (e) {
        // Non-fatal: ID will be re-synced on next run, but log it
        if (import.meta.env.DEV) console.warn('[Run] Failed to cache backend ID:', e);
      }
    }

    try {
      return await backendWorkflows.run(backendId, input_data);
    } catch (e) {
      const msg = (e as Error).message || '';
      if (msg.includes('402') || msg.includes('budget')) {
        throw new Error('Budget limit exceeded. Increase your per-run or monthly budget in the workflow editor.');
      }
      if (msg.includes('403') || msg.includes('api key') || msg.includes('API key')) {
        throw new Error('AI API key required. Add your Anthropic, OpenAI, or Google key in Settings > API Keys.');
      }
      if (msg.includes('fetch') || msg.includes('NetworkError')) {
        throw new Error('Cannot reach the backend. Please check your connection and try again.');
      }
      throw e;
    }
  },

  listRuns: async (id: string): Promise<RunOut[]> => {
    const { backendWorkflows } = await import('./backendApi');
    // Resolve backend_workflow_id — if missing, sync the workflow first
    const wfRef = userDoc('workflows', id);
    const wfSnap = await getDoc(wfRef);
    if (!wfSnap.exists()) return [];

    const wfData = wfSnap.data() as WorkflowOut & { backend_workflow_id?: string };
    let backendId = wfData.backend_workflow_id;

    if (!backendId) {
      // No cached backend ID — try to sync the workflow to get one
      try {
        const wf = normalizeDates({ ...wfData, id: wfSnap.id }) as WorkflowOut & { backend_workflow_id?: string };
        backendId = await backendWorkflows.upsert(wf);
        await updateDoc(wfRef, { backend_workflow_id: backendId });
      } catch {
        // Backend might be unavailable — return empty runs
        return [];
      }
    }

    try {
      return await backendWorkflows.listRuns(backendId);
    } catch {
      // Backend workflow might not exist yet (never run) — return empty
      return [];
    }
  },

  getRun: async (wfId: string, runId: string): Promise<RunOut> => {
    const { backendWorkflows } = await import('./backendApi');
    const wfSnap = await getDoc(userDoc('workflows', wfId));
    if (!wfSnap.exists()) throw new Error('Workflow not found');
    const backendId = (wfSnap.data() as WorkflowOut & { backend_workflow_id?: string }).backend_workflow_id;
    if (!backendId) throw new Error('Workflow has not been run yet');
    return backendWorkflows.getRun(backendId, runId);
  },
};

// ══════════════════════════════════════════════════════════════
// ── Dashboard ──
// ══════════════════════════════════════════════════════════════

export const firestoreDashboard = {
  get: async (): Promise<DashboardStats> => {
    const [workflowsList, runsList, approvalsList] = await Promise.all([
      firestoreWorkflows.list(),
      getAllDocs<RunOut>('runs'),
      getAllDocs<ApprovalOut>('approvals'),
    ]);

    const today = new Date().toISOString().slice(0, 10);
    const runsToday = runsList.filter(r => r.started_at?.slice(0, 10) === today);
    const pendingApprovals = approvalsList.filter(a => a.status === 'pending');
    const totalSpend = runsList.reduce((sum, r) => sum + (r.total_cost || 0), 0);

    // Get budget config
    let budgetLimit = 100;
    try {
      const budgetSnap = await getDoc(doc(db, 'users', getUid(), 'budget', 'config'));
      if (budgetSnap.exists()) {
        budgetLimit = (budgetSnap.data() as BudgetConfigOut).global_monthly_budget || 100;
      }
    } catch (e) {
      if (import.meta.env.DEV) console.warn('[Dashboard] Budget config load fallback to $100:', e);
    }

    return {
      total_workflows: workflowsList.length,
      active_workflows: workflowsList.filter(w => w.is_active).length,
      total_runs: runsList.length,
      runs_today: runsToday.length,
      pending_approvals: pendingApprovals.length,
      total_spend_this_month: +totalSpend.toFixed(2),
      budget_remaining: +(budgetLimit - totalSpend).toFixed(2),
      budget_utilization_pct: budgetLimit > 0 ? +((totalSpend / budgetLimit) * 100).toFixed(1) : 0,
      recent_runs: runsList
        .sort((a, b) => (b.started_at || '').localeCompare(a.started_at || ''))
        .slice(0, 6),
      pending_approval_items: pendingApprovals,
    };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Approvals ──
// ══════════════════════════════════════════════════════════════

export const firestoreApprovals = {
  listPending: async (): Promise<ApprovalOut[]> => {
    const snap = await getDocs(
      query(userCol('approvals'), where('status', '==', 'pending'))
    );
    return snap.docs.map(d => normalizeDates({ id: d.id, ...d.data() }) as ApprovalOut);
  },

  listAll: async (): Promise<ApprovalOut[]> => {
    return getAllDocs<ApprovalOut>('approvals');
  },

  decide: async (id: string, action: 'approve' | 'reject', notes?: string): Promise<ApprovalOut> => {
    // Call the backend API which handles the approval AND resumes the workflow
    try {
      const { backendWorkflows } = await import('./backendApi');
      const token = await getToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const body: Record<string, unknown> = { action };
      if (notes) body.edited_output = { decision_notes: notes };
      const res = await fetch(`${backendUrl}/api/approvals/${id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const data = await res.json();
        // Also update Firestore for UI consistency
        try {
          const ref = userDoc('approvals', id);
          const update: Record<string, unknown> = { status: data.status, decided_by: data.decided_by, decided_at: data.decided_at };
          if (notes) update.decision_notes = notes;
          await updateDoc(ref, update);
        } catch { /* non-fatal */ }
        return data as ApprovalOut;
      }
    } catch (e) {
      if (import.meta.env.DEV) console.warn('[Approvals] Backend call failed, falling back to Firestore:', e);
    }

    // Fallback: update Firestore directly (won't resume workflow but at least updates UI)
    const ref = userDoc('approvals', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Approval not found');
    const now = new Date().toISOString();
    const newStatus = action === 'approve' ? 'approved' : 'rejected';
    const updateData: Record<string, unknown> = { status: newStatus, decided_by: auth.currentUser?.email || 'you', decided_at: now };
    if (notes) updateData.decision_notes = notes;
    await updateDoc(ref, updateData);

    return {
      ...normalizeDates({ id: snap.id, ...snap.data() }) as ApprovalOut,
      status: newStatus,
      decided_by: auth.currentUser?.email || 'you',
      decided_at: now,
      ...(notes ? { notes, decision_notes: notes } : {}),
    };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Budget ──
// ══════════════════════════════════════════════════════════════

// Per-workflow budget rows live at users/{uid}/budgets/{id}, with exactly
// one row whose scope === 'account' acting as the fallback for workflows
// that haven't been given their own budget. The legacy
// users/{uid}/budget/config doc is still written to on account-level
// updates so existing consumers keep working.

const LEGACY_BUDGET_DOC = () => doc(db, 'users', getUid(), 'budget', 'config');
const BUDGETS_COL = () => userCol('budgets');

/** Find (or lazily create) the single account-scope budget row.
 *  Uses a fixed document id so concurrent callers (e.g. React strict-mode
 *  double-mount) converge on the same doc instead of racing to create
 *  multiple account rows. */
const ACCOUNT_BUDGET_ID = 'account';

async function getOrCreateAccountBudget(): Promise<Budget> {
  // Prefer the fixed doc id. Falls back to scanning the collection so that
  // users who seeded under older ids (e.g. `account-<timestamp>`) still work.
  const fixedRef = doc(BUDGETS_COL(), ACCOUNT_BUDGET_ID);
  const fixed = await getDoc(fixedRef);
  if (fixed.exists()) {
    return { id: fixed.id, ...(fixed.data() as Omit<Budget, 'id'>) };
  }
  const snap = await getDocs(query(BUDGETS_COL(), where('scope', '==', 'account')));
  if (!snap.empty) {
    // Migrate an old id to the fixed one so future reads are single-doc.
    const d = snap.docs[0];
    return { id: d.id, ...(d.data() as Omit<Budget, 'id'>) };
  }
  // Seed from the legacy global config so we don't lose the user's existing cap.
  const legacy = await getDoc(LEGACY_BUDGET_DOC());
  const legacyData = legacy.exists() ? (legacy.data() as Partial<BudgetConfigOut>) : {};
  const seeded: Omit<Budget, 'id'> = {
    scope: 'account',
    scope_id: null,
    amount: typeof legacyData.global_monthly_budget === 'number' ? legacyData.global_monthly_budget : 100,
    alert_threshold_pct: typeof legacyData.alert_threshold_pct === 'number' ? legacyData.alert_threshold_pct : 80,
    enforcement_action: 'alert_only',
    reset_cadence: 'monthly',
    updated_at: new Date().toISOString(),
  };
  await setDoc(fixedRef, seeded);
  return { id: ACCOUNT_BUDGET_ID, ...seeded };
}

function validateBudgetFields(patch: Partial<Pick<Budget, 'amount' | 'alert_threshold_pct' | 'enforcement_action'>>) {
  if (patch.amount != null && (typeof patch.amount !== 'number' || patch.amount < 0)) {
    throw new Error('Budget amount must be a non-negative number');
  }
  if (patch.alert_threshold_pct != null && (typeof patch.alert_threshold_pct !== 'number' || patch.alert_threshold_pct < 1 || patch.alert_threshold_pct > 100)) {
    throw new Error('Alert threshold must be between 1 and 100');
  }
  if (patch.enforcement_action != null) {
    const valid: EnforcementAction[] = ['alert_only', 'pause_new_runs', 'require_approval', 'hard_stop'];
    if (!valid.includes(patch.enforcement_action as EnforcementAction)) {
      throw new Error(`enforcement_action must be one of: ${valid.join(', ')}`);
    }
  }
}

export const firestoreBudget = {
  // ── Legacy account-config shim (kept so old callers keep working) ──
  get: async (): Promise<BudgetConfigOut> => {
    const account = await getOrCreateAccountBudget();
    const legacy = await getDoc(LEGACY_BUDGET_DOC());
    const currentMonthSpend = legacy.exists() ? (legacy.data() as BudgetConfigOut).current_month_spend || 0 : 0;
    const out: BudgetConfigOut = {
      id: 'config',
      global_monthly_budget: account.amount,
      alert_threshold_pct: account.alert_threshold_pct,
      current_month_spend: currentMonthSpend,
    };
    // Mirror to the legacy doc so any direct reader (dashboard, analytics) stays in sync.
    await setDoc(LEGACY_BUDGET_DOC(), out);
    return out;
  },

  update: async (
    data: Partial<BudgetConfigOut> & { enforcement_action?: EnforcementAction },
  ): Promise<BudgetConfigOut> => {
    if (data.global_monthly_budget != null && (typeof data.global_monthly_budget !== 'number' || data.global_monthly_budget < 0)) {
      throw new Error('Monthly budget must be a non-negative number');
    }
    if (data.alert_threshold_pct != null && (typeof data.alert_threshold_pct !== 'number' || data.alert_threshold_pct < 0 || data.alert_threshold_pct > 100)) {
      throw new Error('Alert threshold must be between 0 and 100');
    }
    validateBudgetFields({ enforcement_action: data.enforcement_action });
    const account = await getOrCreateAccountBudget();
    const next: Omit<Budget, 'id'> = {
      scope: 'account',
      scope_id: null,
      amount: data.global_monthly_budget ?? account.amount,
      alert_threshold_pct: data.alert_threshold_pct ?? account.alert_threshold_pct,
      enforcement_action: data.enforcement_action ?? account.enforcement_action,
      reset_cadence: account.reset_cadence ?? 'monthly',
      updated_at: new Date().toISOString(),
    };
    await setDoc(doc(BUDGETS_COL(), account.id), next);
    // Mirror to legacy doc.
    const existingLegacy = await getDoc(LEGACY_BUDGET_DOC());
    const mirror: BudgetConfigOut = {
      id: 'config',
      global_monthly_budget: next.amount,
      alert_threshold_pct: next.alert_threshold_pct,
      current_month_spend: existingLegacy.exists() ? (existingLegacy.data() as BudgetConfigOut).current_month_spend || 0 : 0,
    };
    await setDoc(LEGACY_BUDGET_DOC(), mirror);
    return mirror;
  },

  // ── New per-workflow API ──
  listBudgets: async (): Promise<Budget[]> => {
    // Ensure the account row exists so callers can always render the fallback.
    await getOrCreateAccountBudget();
    const snap = await getDocs(BUDGETS_COL());
    const rows = snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<Budget, 'id'>) }));
    // Self-heal: collapse any extra account rows that earlier (racy)
    // versions may have left behind. Keep the fixed 'account' doc, delete
    // the rest. Safe because they all carry the same scope.
    const extraAccountRows = rows.filter(r => r.scope === 'account' && r.id !== ACCOUNT_BUDGET_ID);
    if (extraAccountRows.length > 0) {
      await Promise.all(extraAccountRows.map(r => deleteDoc(doc(BUDGETS_COL(), r.id))));
      return rows.filter(r => r.scope !== 'account' || r.id === ACCOUNT_BUDGET_ID);
    }
    return rows;
  },

  getWorkflowBudget: async (workflowId: string): Promise<Budget | null> => {
    const snap = await getDocs(
      query(BUDGETS_COL(), where('scope', '==', 'workflow'), where('scope_id', '==', workflowId))
    );
    if (snap.empty) return null;
    const d = snap.docs[0];
    return { id: d.id, ...(d.data() as Omit<Budget, 'id'>) };
  },

  /** Upsert a per-workflow override. Pass null/undefined amount to delete. */
  setWorkflowBudget: async (
    workflowId: string,
    patch: { amount: number; alert_threshold_pct?: number; enforcement_action?: EnforcementAction },
  ): Promise<Budget> => {
    validateBudgetFields(patch);
    const existing = await firestoreBudget.getWorkflowBudget(workflowId);
    const next: Omit<Budget, 'id'> = {
      scope: 'workflow',
      scope_id: workflowId,
      amount: patch.amount,
      alert_threshold_pct: patch.alert_threshold_pct ?? existing?.alert_threshold_pct ?? 80,
      enforcement_action: patch.enforcement_action ?? existing?.enforcement_action ?? 'alert_only',
      reset_cadence: 'monthly',
      updated_at: new Date().toISOString(),
    };
    const id = existing?.id ?? `wf-${workflowId}`;
    await setDoc(doc(BUDGETS_COL(), id), next);
    return { id, ...next };
  },

  deleteWorkflowBudget: async (workflowId: string): Promise<void> => {
    const existing = await firestoreBudget.getWorkflowBudget(workflowId);
    if (!existing) return;
    await deleteDoc(doc(BUDGETS_COL(), existing.id));
  },

  getRunBudget: async (workflowId: string): Promise<Budget | null> => {
    const snap = await getDocs(
      query(BUDGETS_COL(), where('scope', '==', 'run'), where('scope_id', '==', workflowId))
    );
    if (snap.empty) return null;
    const d = snap.docs[0];
    return { id: d.id, ...(d.data() as Omit<Budget, 'id'>) };
  },

  /** Upsert a per-task (per-run) override for a workflow. */
  setRunBudget: async (
    workflowId: string,
    patch: { amount: number; alert_threshold_pct?: number; enforcement_action?: EnforcementAction },
  ): Promise<Budget> => {
    validateBudgetFields(patch);
    const existing = await firestoreBudget.getRunBudget(workflowId);
    const next: Omit<Budget, 'id'> = {
      scope: 'run',
      scope_id: workflowId,
      amount: patch.amount,
      alert_threshold_pct: patch.alert_threshold_pct ?? existing?.alert_threshold_pct ?? 80,
      enforcement_action: patch.enforcement_action ?? existing?.enforcement_action ?? 'alert_only',
      reset_cadence: 'monthly',
      updated_at: new Date().toISOString(),
    };
    const id = existing?.id ?? `run-${workflowId}`;
    await setDoc(doc(BUDGETS_COL(), id), next);
    return { id, ...next };
  },

  deleteRunBudget: async (workflowId: string): Promise<void> => {
    const existing = await firestoreBudget.getRunBudget(workflowId);
    if (!existing) return;
    await deleteDoc(doc(BUDGETS_COL(), existing.id));
  },

  spend: async (): Promise<SpendSummary> => {
    const runs = await getAllDocs<RunOut>('runs');
    const budgetConfig = await firestoreBudget.get();
    const allBudgets = await firestoreBudget.listBudgets();
    const account = allBudgets.find(b => b.scope === 'account')
      ?? { id: 'account', scope: 'account' as const, scope_id: null, amount: budgetConfig.global_monthly_budget || 100, alert_threshold_pct: budgetConfig.alert_threshold_pct || 80, enforcement_action: 'alert_only' as const, reset_cadence: 'monthly' as const };
    const wfBudgetById = new Map<string, Budget>();
    const runBudgetById = new Map<string, Budget>();
    for (const b of allBudgets) {
      if (b.scope === 'workflow' && b.scope_id) wfBudgetById.set(b.scope_id, b);
      if (b.scope === 'run' && b.scope_id) runBudgetById.set(b.scope_id, b);
    }

    const totalSpend = runs.reduce((sum, r) => sum + (r.total_cost || 0), 0);
    const budgetLimit = budgetConfig.global_monthly_budget || 100;

    // Aggregate per-workflow spend
    const wfMap: Record<string, { name: string; spend: number; count: number }> = {};
    for (const run of runs) {
      if (!wfMap[run.workflow_id]) {
        wfMap[run.workflow_id] = { name: run.workflow_name, spend: 0, count: 0 };
      }
      wfMap[run.workflow_id].spend += run.total_cost || 0;
      wfMap[run.workflow_id].count += 1;
    }

    // Aggregate daily spend (last 7 days)
    const dailyMap: Record<string, number> = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      dailyMap[d] = 0;
    }
    for (const run of runs) {
      const day = run.started_at?.slice(0, 10);
      if (day && dailyMap[day] !== undefined) {
        dailyMap[day] += run.total_cost || 0;
      }
    }

    return {
      total_month_spend: +totalSpend.toFixed(2),
      budget_limit: budgetLimit,
      budget_remaining: +(budgetLimit - totalSpend).toFixed(2),
      utilization_pct: budgetLimit > 0 ? +((totalSpend / budgetLimit) * 100).toFixed(1) : 0,
      alert_triggered: budgetLimit > 0 ? (totalSpend / budgetLimit) * 100 >= (budgetConfig.alert_threshold_pct || 80) : false,
      per_workflow: Object.entries(wfMap).map(([wid, v]) => {
        const wfBudget = wfBudgetById.get(wid);
        const effective = wfBudget ?? account;
        const inherited = !wfBudget;
        const util = effective.amount > 0 ? (v.spend / effective.amount) * 100 : 0;
        return {
          workflow_id: wid,
          workflow_name: v.name,
          spend: +v.spend.toFixed(4),
          run_count: v.count,
          budget_amount: effective.amount,
          budget_inherited: inherited,
          utilization_pct: +util.toFixed(1),
          alert_threshold_pct: effective.alert_threshold_pct,
          alert_triggered: effective.amount > 0 && util >= effective.alert_threshold_pct,
          enforcement_action: effective.enforcement_action,
        };
      }),
      per_model: (() => {
        // Aggregate model usage from actual run node_results
        const modelMap: Record<string, { provider: string; model: string; spend: number; input_tokens: number; output_tokens: number }> = {};
        for (const run of runs) {
          if (run.node_results && typeof run.node_results === 'object') {
            for (const nodeResult of Object.values(run.node_results)) {
              const nr = nodeResult as { result?: { model?: string; cost?: number; input_tokens?: number; output_tokens?: number } };
              if (nr.result?.model) {
                const model = nr.result.model;
                const provider = model.startsWith('gpt') ? 'openai' : 'anthropic';
                if (!modelMap[model]) {
                  modelMap[model] = { provider, model, spend: 0, input_tokens: 0, output_tokens: 0 };
                }
                modelMap[model].spend += nr.result.cost || 0;
                modelMap[model].input_tokens += nr.result.input_tokens || 0;
                modelMap[model].output_tokens += nr.result.output_tokens || 0;
              }
            }
          }
        }
        const models = Object.values(modelMap).map(m => ({
          ...m,
          spend: +m.spend.toFixed(4),
        }));
        // If no model data available, show total as unknown
        if (models.length === 0 && totalSpend > 0) {
          return [{ provider: 'unknown', model: 'Unknown', spend: +totalSpend.toFixed(2), input_tokens: 0, output_tokens: 0 }];
        }
        return models;
      })(),
      daily_spend: Object.entries(dailyMap).map(([date, spend]) => ({ date, spend: +spend.toFixed(4) })),
      account_budget: {
        id: account.id,
        amount: account.amount,
        alert_threshold_pct: account.alert_threshold_pct,
        enforcement_action: account.enforcement_action,
        reset_cadence: (account as Budget).reset_cadence ?? 'monthly',
      },
      per_run: Object.entries(wfMap).map(([wid, v]) => {
        // Per-task stats: avg/max cost of the workflow's runs + the run-scope
        // override (if any). Inherited when no run-scope row exists.
        const runs_wf = runs.filter(r => r.workflow_id === wid);
        const costs = runs_wf.map(r => r.total_cost || 0);
        const avg = costs.length > 0 ? costs.reduce((s, c) => s + c, 0) / costs.length : 0;
        const max = costs.length > 0 ? Math.max(...costs) : 0;
        const override = runBudgetById.get(wid);
        return {
          workflow_id: wid,
          workflow_name: v.name,
          amount: override?.amount ?? 0,
          alert_threshold_pct: override?.alert_threshold_pct ?? 80,
          enforcement_action: override?.enforcement_action ?? ('alert_only' as const),
          inherited: !override,
          avg_run_cost: +avg.toFixed(4),
          max_run_cost: +max.toFixed(4),
          run_count: v.count,
        };
      }),
    };
  },

  analytics: async (): Promise<AnalyticsData> => {
    const runs = await getAllDocs<RunOut>('runs');
    const budgetConfig = await firestoreBudget.get();
    const budgetLimit = budgetConfig.global_monthly_budget || 100;

    const now = new Date();
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const daysElapsed = now.getDate();
    const daysRemaining = daysInMonth - daysElapsed;

    const totalSpend = runs.reduce((sum, r) => sum + (r.total_cost || 0), 0);
    const dailyAvg = daysElapsed > 0 ? totalSpend / daysElapsed : 0;
    const projectedMonthEnd = dailyAvg * daysInMonth;

    // Daily trend (last 30 days)
    const dailyTrendMap: Record<string, { spend: number; runs: number }> = {};
    for (let i = 29; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      dailyTrendMap[d] = { spend: 0, runs: 0 };
    }
    for (const run of runs) {
      const day = run.started_at?.slice(0, 10);
      if (day && dailyTrendMap[day] !== undefined) {
        dailyTrendMap[day].spend += run.total_cost || 0;
        dailyTrendMap[day].runs += 1;
      }
    }

    // Week-over-week
    const thisWeekStart = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    const lastWeekStart = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    let thisWeekSpend = 0, lastWeekSpend = 0;
    for (const run of runs) {
      const day = run.started_at?.slice(0, 10);
      if (day && day >= thisWeekStart) thisWeekSpend += run.total_cost || 0;
      else if (day && day >= lastWeekStart && day < thisWeekStart) lastWeekSpend += run.total_cost || 0;
    }
    const wowChange = lastWeekSpend > 0 ? ((thisWeekSpend - lastWeekSpend) / lastWeekSpend) * 100 : 0;
    const direction: 'up' | 'down' | 'flat' = wowChange > 5 ? 'up' : wowChange < -5 ? 'down' : 'flat';

    // Model comparison
    const modelMap: Record<string, { model: string; spend: number; runs: number; tokens: number; outputTokens: number }> = {};
    for (const run of runs) {
      if (run.node_results && typeof run.node_results === 'object') {
        for (const nodeResult of Object.values(run.node_results)) {
          const nr = nodeResult as { result?: { model?: string; cost?: number; input_tokens?: number; output_tokens?: number } };
          if (nr.result?.model) {
            const m = nr.result.model;
            if (!modelMap[m]) modelMap[m] = { model: m, spend: 0, runs: 0, tokens: 0, outputTokens: 0 };
            modelMap[m].spend += nr.result.cost || 0;
            modelMap[m].runs += 1;
            modelMap[m].tokens += (nr.result.input_tokens || 0) + (nr.result.output_tokens || 0);
            modelMap[m].outputTokens += nr.result.output_tokens || 0;
          }
        }
      }
    }

    // Workflow ROI
    const wfMap: Record<string, { name: string; spend: number; runs: number; completed: number }> = {};
    for (const run of runs) {
      if (!wfMap[run.workflow_id]) wfMap[run.workflow_id] = { name: run.workflow_name, spend: 0, runs: 0, completed: 0 };
      wfMap[run.workflow_id].spend += run.total_cost || 0;
      wfMap[run.workflow_id].runs += 1;
      if (run.status === 'completed') wfMap[run.workflow_id].completed += 1;
    }

    const totalAll = totalSpend || 1;

    const workflowRoi = Object.entries(wfMap)
      .map(([wid, v]) => ({
        workflow_id: wid,
        workflow_name: v.name,
        total_spend: +v.spend.toFixed(4),
        total_runs: v.runs,
        avg_cost_per_run: v.runs > 0 ? +(v.spend / v.runs).toFixed(6) : 0,
        success_rate: v.runs > 0 ? +(v.completed / v.runs).toFixed(2) : 0,
        cost_trend: 'flat' as const,
      }))
      .sort((a, b) => b.total_spend - a.total_spend);

    const modelComparison = Object.values(modelMap)
      .map(m => ({
        model: m.model,
        total_spend: +m.spend.toFixed(4),
        total_runs: m.runs,
        avg_cost_per_run: m.runs > 0 ? +(m.spend / m.runs).toFixed(6) : 0,
        avg_tokens_per_run: m.runs > 0 ? Math.round(m.tokens / m.runs) : 0,
        avg_latency_ms: 0,
        cost_efficiency: m.spend > 0 ? Math.round(m.outputTokens / m.spend) : 0,
      }))
      .sort((a, b) => b.total_spend - a.total_spend);

    // Top cost drivers
    const drivers: AnalyticsData['top_cost_drivers'] = [
      ...workflowRoi.slice(0, 3).map(w => ({ name: w.workflow_name, type: 'workflow' as const, spend: w.total_spend, pct_of_total: +(w.total_spend / totalAll * 100).toFixed(1) })),
      ...modelComparison.slice(0, 3).map(m => ({ name: m.model, type: 'model' as const, spend: m.total_spend, pct_of_total: +(m.total_spend / totalAll * 100).toFixed(1) })),
    ].sort((a, b) => b.spend - a.spend).slice(0, 5);

    return {
      forecast: {
        projected_month_end: +projectedMonthEnd.toFixed(2),
        daily_avg: +dailyAvg.toFixed(4),
        days_remaining: daysRemaining,
        projected_over_budget: projectedMonthEnd > budgetLimit,
        confidence: +Math.min(daysElapsed / daysInMonth, 0.95).toFixed(2),
      },
      trends: {
        week_over_week_change: +wowChange.toFixed(1),
        month_over_month_change: 0, // simplified for Firestore layer
        direction,
        daily_trend: Object.entries(dailyTrendMap).map(([date, v]) => ({ date, spend: +v.spend.toFixed(4), runs: v.runs })),
      },
      model_comparison: modelComparison,
      workflow_roi: workflowRoi,
      top_cost_drivers: drivers,
    };
  },

  exportCsv: async (days: number = 30): Promise<string> => {
    const runs = await getAllDocs<RunOut>('runs');
    const cutoff = new Date(Date.now() - days * 86400000).toISOString();
    const filtered = runs.filter(r => (r.started_at || '') >= cutoff);

    const rows = ['workflow_id,workflow_name,run_id,status,cost,input_tokens,output_tokens,started_at'];
    for (const run of filtered) {
      rows.push([
        run.workflow_id, `"${run.workflow_name}"`, run.id, run.status,
        (run.total_cost || 0).toFixed(4),
        run.total_input_tokens || 0, run.total_output_tokens || 0,
        run.started_at || '',
      ].join(','));
    }
    return rows.join('\n');
  },
};

// ══════════════════════════════════════════════════════════════
// ── Templates ──
// ══════════════════════════════════════════════════════════════

export const firestoreTemplates = {
  list: async (_category?: string): Promise<TemplateOut[]> => {
    // Templates are stored in a global collection
    const snap = await getDocs(collection(db, 'templates'));
    let items = snap.docs.map(d => normalizeDates({ id: d.id, ...d.data() }) as TemplateOut);
    if (_category) {
      items = items.filter(t => t.template_category === _category);
    }
    return items;
  },

  clone: async (id: string): Promise<WorkflowOut> => {
    const snap = await getDoc(doc(db, 'templates', id));
    if (!snap.exists()) throw new Error('Template not found');
    const t = snap.data() as TemplateOut;
    return firestoreWorkflows.create({
      name: `${t.name} (copy)`,
      description: t.description,
      canvas_data: t.canvas_data,
    });
  },

  categories: async (): Promise<string[]> => {
    const temps = await firestoreTemplates.list();
    const cats = [...new Set(temps.map(t => t.template_category).filter(Boolean))];
    return cats.length > 0 ? cats : ['customer-support', 'content-moderation', 'sales'];
  },
};

// ══════════════════════════════════════════════════════════════
// ── Memory ──
// ══════════════════════════════════════════════════════════════

export const firestoreMemory = {
  list: async (params?: { type?: string; search?: string; workflow_id?: string }): Promise<MemoryOut[]> => {
    let items = await getAllDocs<MemoryOut>('memories');

    if (params?.type && params.type !== 'all') {
      items = items.filter(m => m.type === params.type);
    }
    if (params?.search) {
      const q = params.search.toLowerCase();
      items = items.filter(m =>
        m.content.toLowerCase().includes(q) || m.tags?.some(t => t.includes(q))
      );
    }
    if (params?.workflow_id) {
      items = items.filter(m => m.workflow_id === params.workflow_id);
    }

    return items.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  },

  create: async (data: MemoryCreate): Promise<MemoryOut> => {
    const id = `m-${Date.now()}`;
    const entry: MemoryOut = {
      id,
      type: (data.type as MemoryOut['type']) || 'user',
      content: data.content,
      tags: data.tags || [],
      workflow_id: data.workflow_id || null,
      workflow_name: data.workflow_name || 'Manual',
      relevance: 1.0,
      created_at: new Date().toISOString(),
    };
    await setDoc(userDoc('memories', id), entry);
    return entry;
  },

  delete: async (id: string): Promise<{ message: string }> => {
    await deleteDoc(userDoc('memories', id));
    return { message: 'Deleted' };
  },

  stats: async (): Promise<MemoryStats> => {
    const items = await getAllDocs<MemoryOut>('memories');
    return {
      total: items.length,
      user: items.filter(m => m.type === 'user').length,
      agent: items.filter(m => m.type === 'agent').length,
      system: items.filter(m => m.type === 'system').length,
      limit: 99999,
      semantic_search: true,
    };
  },

  insights: async (): Promise<MemoryInsights> => {
    const items = await getAllDocs<MemoryOut>('memories');
    const now = Date.now();
    const DAY = 86400000;

    // Tag frequency
    const tagCounter: Record<string, number> = {};
    items.forEach(m => (m.tags || []).forEach(t => { tagCounter[t] = (tagCounter[t] || 0) + 1; }));
    const most_common_tags = Object.entries(tagCounter)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([tag, count]) => ({ tag, count }));

    // Workflow counts
    const wfCounter: Record<string, number> = {};
    items.forEach(m => {
      const wf = m.workflow_name || 'Unknown';
      wfCounter[wf] = (wfCounter[wf] || 0) + 1;
    });
    const memories_by_workflow = Object.entries(wfCounter)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([workflow_name, count]) => ({ workflow_name, count }));

    // Age distribution
    const ages = { last_24h: 0, last_7d: 0, last_30d: 0, older: 0 };
    items.forEach(m => {
      const age = now - new Date(m.created_at).getTime();
      if (age < DAY) ages.last_24h++;
      else if (age < 7 * DAY) ages.last_7d++;
      else if (age < 30 * DAY) ages.last_30d++;
      else ages.older++;
    });

    // Recent activity
    const created_last_7d = items.filter(m => now - new Date(m.created_at).getTime() < 7 * DAY).length;

    // Storage estimate
    const storage_used_bytes = items.reduce((sum, m) => sum + (m.content?.length || 0) * 4, 0);

    // Average relevance
    const avg_relevance_score = items.length > 0
      ? Math.round((items.reduce((s, m) => s + (m.relevance || 0), 0) / items.length) * 1000) / 1000
      : 0;

    return {
      total_memories: items.length,
      total_by_type: {
        user: items.filter(m => m.type === 'user').length,
        agent: items.filter(m => m.type === 'agent').length,
        system: items.filter(m => m.type === 'system').length,
      },
      storage_used_bytes,
      most_common_tags,
      memories_by_workflow,
      recent_activity: { created_last_7d, searched_last_7d: 0, deleted_last_7d: 0 },
      avg_relevance_score,
      memory_age_distribution: ages,
    };
  },

  bulkImport: async (memories: MemoryCreate[]): Promise<MemoryImportResult> => {
    const existingMemories = await getAllDocs<MemoryOut>('memories');
    const existingCount = existingMemories.length;
    let imported = 0;
    const batchTimestamp = Date.now();
    const batchSuffix = Math.random().toString(36).slice(2, 9);
    for (const data of memories.slice(0, 1000)) {
      const id = `m-${batchTimestamp}-${imported}-${batchSuffix}`;
      const entry: MemoryOut = {
        id,
        type: (data.type as MemoryOut['type']) || 'user',
        content: data.content,
        tags: data.tags || [],
        workflow_id: data.workflow_id || null,
        workflow_name: data.workflow_name || 'Import',
        relevance: 1.0,
        created_at: new Date().toISOString(),
      };
      await setDoc(userDoc('memories', id), entry);
      imported++;
    }
    return { imported, skipped: Math.max(0, memories.length - 1000), total_after_import: existingCount + imported };
  },

  export: async (format: 'json' | 'csv' = 'json', type?: string): Promise<string> => {
    let items = await getAllDocs<MemoryOut>('memories');
    if (type && type !== 'all') {
      items = items.filter(m => m.type === type);
    }
    if (format === 'csv') {
      const header = 'id,type,content,tags,workflow_name,relevance,created_at';
      const rows = items.map(m =>
        [m.id, m.type, `"${(m.content || '').replace(/"/g, '""')}"`, (m.tags || []).join(';'), m.workflow_name, m.relevance, m.created_at].join(',')
      );
      return [header, ...rows].join('\n');
    }
    return JSON.stringify(items, null, 2);
  },

  findSimilar: async (memoryId: string, _topK = 5): Promise<MemorySimilarResult> => {
    // Client-side similarity: simple keyword overlap scoring
    const items = await getAllDocs<MemoryOut>('memories');
    const source = items.find(m => m.id === memoryId);
    if (!source) return { source_id: memoryId, similar: [] };

    const sourceWords = new Set(source.content.toLowerCase().split(/\s+/).filter(w => w.length > 3));
    const scored = items
      .filter(m => m.id !== memoryId)
      .map(m => {
        const words = m.content.toLowerCase().split(/\s+/).filter(w => w.length > 3);
        const overlap = words.filter(w => sourceWords.has(w)).length;
        const score = words.length > 0 ? Math.min(1, overlap / Math.max(sourceWords.size, 1)) : 0;
        return { id: m.id, content: m.content, score: Math.round(score * 100) / 100, type: m.type };
      })
      .filter(m => m.score > 0.05)
      .sort((a, b) => b.score - a.score)
      .slice(0, _topK);

    return { source_id: memoryId, similar: scored };
  },

  semanticSearch: async (queryText: string, _topK = 10): Promise<{ results: { id: string; content: string; score: number; type: string }[] }> => {
    // Client-side: keyword matching as fallback for Firestore mode
    const items = await getAllDocs<MemoryOut>('memories');
    const queryWords = new Set(queryText.toLowerCase().split(/\s+/).filter(w => w.length > 2));
    const scored = items.map(m => {
      const words = m.content.toLowerCase().split(/\s+/);
      const overlap = words.filter(w => queryWords.has(w)).length;
      const score = words.length > 0 ? Math.min(1, overlap / Math.max(queryWords.size, 1)) : 0;
      return { id: m.id, content: m.content, score: Math.round(score * 100) / 100, type: m.type };
    })
    .filter(m => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, _topK);
    return { results: scored };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Webhooks ──
// ══════════════════════════════════════════════════════════════

export const firestoreWebhooks = {
  list: async (): Promise<WebhookEndpointOut[]> => {
    return getAllDocs<WebhookEndpointOut>('webhooks');
  },

  create: async (name: string, _workflow_id?: string): Promise<WebhookEndpointOut> => {
    const id = `wh-${Date.now()}`;
    const slugBytes = new Uint8Array(12);
    crypto.getRandomValues(slugBytes);
    const slug = `wh_${Array.from(slugBytes, b => b.toString(36).padStart(2, '0')).join('').slice(0, 16)}`;
    const secretBytes = new Uint8Array(32);
    crypto.getRandomValues(secretBytes);
    const endpoint: WebhookEndpointOut = {
      id,
      name,
      slug,
      url: `/hooks/${slug}`,
      secret: Array.from(secretBytes, b => b.toString(16).padStart(2, '0')).join(''),
      is_active: true,
      events_count: 0,
      last_triggered_at: null,
      created_at: new Date().toISOString(),
    };
    await setDoc(userDoc('webhooks', id), endpoint);
    return endpoint;
  },

  delete: async (id: string): Promise<{ status: string }> => {
    await deleteDoc(userDoc('webhooks', id));
    return { status: 'deleted' };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Platform Keys ──
// ══════════════════════════════════════════════════════════════

export const firestorePlatformKeys = {
  list: async (): Promise<PlatformKeyOut[]> => {
    return getAllDocs<PlatformKeyOut>('platformKeys');
  },

  create: async (name: string = 'Default'): Promise<PlatformKeyOut> => {
    const id = `pk-${Date.now()}`;
    const keyBytes = new Uint8Array(32);
    crypto.getRandomValues(keyBytes);
    const rawKeySuffix = Array.from(keyBytes, b => b.toString(36).padStart(2, '0')).join('').slice(0, 40);
    const key: PlatformKeyOut = {
      id,
      name,
      key_prefix: `stryda_live_${rawKeySuffix.slice(0, 4)}`,
      raw_key: `stryda_live_${rawKeySuffix}`,
      last_used_at: null,
      created_at: new Date().toISOString(),
    };
    await setDoc(userDoc('platformKeys', id), key);
    return key;
  },

  revoke: async (id: string): Promise<{ status: string }> => {
    await deleteDoc(userDoc('platformKeys', id));
    return { status: 'revoked' };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Integrations ──
// ══════════════════════════════════════════════════════════════

export const firestoreIntegrations = {
  catalog: async (params?: { category?: string; search?: string; popular_only?: boolean }): Promise<CatalogApp[]> => {
    // Try backend first (has 200+ integrations)
    try {
      const token = await getToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const qp = new URLSearchParams();
      if (params?.category) qp.set('category', params.category);
      if (params?.search) qp.set('search', params.search);
      const res = await fetch(`${backendUrl}/api/integrations/catalog?${qp}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        let items: CatalogApp[] = await res.json();
        if (params?.popular_only) items = items.filter(a => a.is_popular);
        return items;
      }
    } catch {
      // Backend unavailable — fall through to static catalog
    }
    // Fallback to static catalog
    let items = [...CATALOG];
    if (params?.category) items = items.filter(a => a.category === params.category);
    if (params?.search) {
      const q = params.search.toLowerCase();
      items = items.filter(a => a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q));
    }
    if (params?.popular_only) items = items.filter(a => a.is_popular);
    return items;
  },

  categories: async (): Promise<CategoryCount[]> => {
    // Try backend first
    try {
      const token = await getToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const res = await fetch(`${backendUrl}/api/integrations/categories`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) return res.json();
    } catch {
      // Fall through
    }
    const cats: Record<string, number> = {};
    CATALOG.forEach(a => { cats[a.category] = (cats[a.category] || 0) + 1; });
    return Object.entries(cats).map(([name, count]) => ({ name, count }));
  },

  connections: async (): Promise<AppConnection[]> => {
    // Try backend first — it has the encrypted credentials and real token status
    try {
      const token = await getToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const res = await fetch(`${backendUrl}/api/integrations/connections`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const data = await res.json();
        return Array.isArray(data) ? data : data.items ?? [];
      }
    } catch {
      // Backend unavailable — fall through to Firestore
    }
    return getAllDocs<AppConnection>('connections');
  },

  connectApiKey: async (app_id: string, _api_key?: string, _metadata?: Record<string, unknown>): Promise<{ status: string; app_id: string }> => {
    // Send API key to backend for encrypted storage + execution
    try {
      const token = await getToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const res = await fetch(`${backendUrl}/api/integrations/connect/api-key`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ app_id, api_key: _api_key || '', metadata: _metadata || {} }),
      });
      if (res.ok) {
        // Also store locally for fast UI reads
        const id = `conn-${Date.now()}`;
        const conn: AppConnection = {
          id,
          provider: app_id,
          status: 'connected',
          scopes: 'read,write',
          metadata: _metadata || {},
          connected_at: new Date().toISOString(),
          token_expires_at: null,
        };
        await setDoc(userDoc('connections', id), conn);
        return { status: 'connected', app_id };
      }
      const err = await res.json().catch(() => ({ detail: 'Connection failed' }));
      throw new Error(err.detail || `Failed to connect ${app_id}`);
    } catch (e) {
      if (e instanceof Error && !e.message.includes('fetch')) throw e;
      // Backend unavailable — store locally only (won't work for execution)
      const id = `conn-${Date.now()}`;
      const conn: AppConnection = {
        id,
        provider: app_id,
        status: 'connected',
        scopes: 'read,write',
        metadata: _metadata || {},
        connected_at: new Date().toISOString(),
        token_expires_at: null,
      };
      await setDoc(userDoc('connections', id), conn);
      return { status: 'connected', app_id };
    }
  },

  getOAuthUrl: async (app_id: string, redirect_uri: string): Promise<{ authorize_url: string }> => {
    // Get OAuth URL from backend
    try {
      const token = await getToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const res = await fetch(`${backendUrl}/api/integrations/oauth/authorize-url/${app_id}?redirect_uri=${encodeURIComponent(redirect_uri)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        return await res.json();
      }
      const err = await res.json().catch(() => ({ detail: 'Unknown error' }));
      throw new Error(err.detail || `OAuth URL request failed (${res.status})`);
    } catch (e) {
      if (e instanceof Error && !e.message.includes('fetch')) throw e;
      throw new Error(`OAuth for ${app_id} is not yet configured. Please connect using an API key instead, or contact support.`);
    }
  },

  oauthCallback: async (app_id: string, code: string, redirect_uri: string): Promise<{ status: string; app_id: string }> => {
    // Forward callback to backend for token exchange
    const token = await getToken();
    const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
    const res = await fetch(`${backendUrl}/api/integrations/connect/oauth/callback`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id, code, redirect_uri }),
    });
    if (res.ok) {
      const result = await res.json();
      // Store connection locally too
      const id = `conn-${Date.now()}`;
      const conn: AppConnection = {
        id,
        provider: app_id,
        status: 'connected',
        scopes: result.scopes || 'read,write',
        metadata: {},
        connected_at: new Date().toISOString(),
        token_expires_at: result.token_expires_at || null,
      };
      await setDoc(userDoc('connections', id), conn);
      return { status: 'connected', app_id };
    }
    const err = await res.json().catch(() => ({ detail: 'OAuth callback failed' }));
    throw new Error(err.detail || `OAuth connection for ${app_id} failed`);
  },

  refresh: async (app_id: string): Promise<{ status: string; app_id: string }> => {
    const token = await getToken();
    const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
    const res = await fetch(`${backendUrl}/api/integrations/connections/${app_id}/refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      // Update local connection status
      const conns = await getAllDocs<AppConnection>('connections');
      const conn = conns.find(c => c.provider === app_id);
      if (conn) {
        await setDoc(userDoc('connections', conn.id), { ...conn, status: 'connected', token_expires_at: null });
      }
      return res.json();
    }
    const err = await res.json().catch(() => ({ detail: 'Refresh failed' }));
    throw new Error(err.detail || `Token refresh for ${app_id} failed. Please reconnect.`);
  },

  disconnect: async (app_id: string): Promise<{ status: string; app_id: string }> => {
    const conns = await getAllDocs<AppConnection>('connections');
    const conn = conns.find(c => c.provider === app_id);
    if (conn) await deleteDoc(userDoc('connections', conn.id));
    // Also disconnect on backend
    try {
      const token = await getToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      await fetch(`${backendUrl}/api/integrations/connections/${app_id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch { /* Backend disconnect is best-effort */ }
    return { status: 'disconnected', app_id };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Notifications ──
// ══════════════════════════════════════════════════════════════

export const firestoreNotifications = {
  list: async (unreadOnly = false): Promise<NotificationOut[]> => {
    let items = await getAllDocs<NotificationOut>('notifications');
    if (unreadOnly) items = items.filter(n => !n.is_read);
    return items.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  },

  unreadCount: async (): Promise<{ count: number }> => {
    const items = await getAllDocs<NotificationOut>('notifications');
    return { count: items.filter(n => !n.is_read).length };
  },

  markRead: async (id: string): Promise<{ status: string }> => {
    await updateDoc(userDoc('notifications', id), { is_read: true });
    return { status: 'ok' };
  },

  markAllRead: async (): Promise<{ status: string }> => {
    const items = await getAllDocs<NotificationOut>('notifications');
    const batch = writeBatch(db);
    items.filter(n => !n.is_read).forEach(n => {
      batch.update(userDoc('notifications', n.id), { is_read: true });
    });
    await batch.commit();
    return { status: 'ok' };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Settings ──
// ══════════════════════════════════════════════════════════════

export const firestoreSettings = {
  updateProfile: async (data: { name?: string; email?: string }): Promise<UserOut> => {
    const uid = getUid();
    const ref = doc(db, 'users', uid);
    await setDoc(ref, data, { merge: true });
    const snap = await getDoc(ref);
    const userData = snap.data() || {};
    return { id: uid, email: userData.email || '', name: userData.name || '' };
  },

  setProviderKey: async (provider: string, _api_key: string): Promise<ProviderKeyOut> => {
    // Save to backend (Postgres) so the execution engine and test endpoint can use it
    try {
      const token = await getToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const res = await fetch(`${backendUrl}/api/auth/provider-keys`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, api_key: _api_key }),
      });
      if (res.ok) {
        const backendResult = await res.json();
        // Also cache in Firestore for display
        const entry: ProviderKeyOut = {
          id: backendResult.id || `pk-${provider}-${Date.now()}`,
          provider,
          key_prefix: _api_key.slice(0, 8) + '...',
          is_valid: true,
          last_tested_at: new Date().toISOString(),
          created_at: backendResult.created_at || new Date().toISOString(),
        };
        await setDoc(userDoc('providerKeys', entry.id), entry);
        return entry;
      }
    } catch {
      // Backend unavailable — save to Firestore only (key won't be testable)
    }

    // Fallback: save to Firestore only
    const id = `pk-${provider}-${Date.now()}`;
    const entry: ProviderKeyOut = {
      id,
      provider,
      key_prefix: _api_key.slice(0, 8) + '...',
      is_valid: true,
      last_tested_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    await setDoc(userDoc('providerKeys', id), entry);
    return entry;
  },

  testProviderKey: async (provider: string): Promise<{ valid: boolean; error?: string }> => {
    // Try to validate via the backend first
    try {
      const token = await getToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const res = await fetch(`${backendUrl}/api/auth/provider-keys/${provider}/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        return await res.json();
      }
      const data = await res.json().catch(() => ({ detail: `Validation failed (HTTP ${res.status})` }));
      return { valid: false, error: data.detail || 'Validation failed' };
    } catch {
      // Backend unavailable — validate key format locally
      const keys = await getAllDocs<ProviderKeyOut>('providerKeys');
      const key = keys.find(k => k.provider === provider);
      if (!key) return { valid: false, error: 'No key found for this provider' };

      // Basic format validation
      if (provider === 'anthropic' && !key.key_prefix.startsWith('sk-ant')) {
        return { valid: false, error: 'Invalid Anthropic key format (should start with sk-ant)' };
      }
      if (provider === 'openai' && !key.key_prefix.startsWith('sk-')) {
        return { valid: false, error: 'Invalid OpenAI key format (should start with sk-)' };
      }
      return { valid: true };
    }
  },

  getProviderKeys: async (): Promise<ProviderKeyOut[]> => {
    return getAllDocs<ProviderKeyOut>('providerKeys');
  },

  sendTeamInvite: async (email: string): Promise<void> => {
    const uid = getUid();
    const id = `invite-${Date.now()}`;
    await setDoc(doc(db, 'users', uid, 'teamInvites', id), {
      id,
      email,
      status: 'pending',
      invited_at: new Date().toISOString(),
      invited_by: auth.currentUser?.email || 'unknown',
    });
  },

  getTeamInvites: async (): Promise<string[]> => {
    const snap = await getDocs(collection(db, 'users', getUid(), 'teamInvites'));
    return snap.docs
      .map(d => d.data() as { email: string; status: string })
      .filter(inv => inv.status === 'pending')
      .map(inv => inv.email);
  },

  exportData: async (): Promise<Record<string, unknown>> => {
    const [wfs, runs, apprs, mems] = await Promise.all([
      firestoreWorkflows.list(),
      getAllDocs<RunOut>('runs'),
      getAllDocs<ApprovalOut>('approvals'),
      getAllDocs<MemoryOut>('memories'),
    ]);
    return { workflows: wfs, runs, approvals: apprs, memories: mems };
  },

  deleteAccount: async (): Promise<{ message: string }> => {
    const uid = getUid();
    // Delete all user subcollections before removing the user doc
    const subcollections = ['workflows', 'runs', 'approvals', 'memories', 'webhooks', 'platformKeys', 'connections', 'notifications', 'providerKeys'];
    for (const sub of subcollections) {
      const snap = await getDocs(collection(db, 'users', uid, sub));
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach(d => batch.delete(d.ref));
        await batch.commit();
      }
    }
    // Delete budget config
    try { await deleteDoc(doc(db, 'users', uid, 'budget', 'config')); } catch { /* may not exist */ }
    // Delete user doc
    await deleteDoc(doc(db, 'users', uid));
    return { message: 'Account and all associated data deleted' };
  },
};

// ══════════════════════════════════════════════════════════════
// ── User profile for authenticated (non-guest) users ──
// ══════════════════════════════════════════════════════════════

export async function createUserProfile(): Promise<void> {
  const uid = getUid();
  const userRef = doc(db, 'users', uid);

  // Step 1: Check if profile already exists
  let exists = false;
  try {
    const userSnap = await getDoc(userRef);
    exists = userSnap.exists();
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[Firestore] Could not read user profile (will create):', e);
  }

  if (exists) {
    if (import.meta.env.DEV) console.log('[Firestore] User profile already exists for', uid);
    return;
  }

  // Step 2: Create user profile doc
  if (import.meta.env.DEV) console.log('[Firestore] Creating user profile for', uid);
  await setDoc(userRef, {
    uid,
    email: auth.currentUser?.email || null,
    name: auth.currentUser?.displayName || 'User',
    isGuest: false,
    hasCompletedOnboarding: false,
    dataSeeded: false,
    createdAt: new Date().toISOString(),
  });
  if (import.meta.env.DEV) console.log('[Firestore] User profile doc written successfully');

  // Step 3: Seed default budget config
  await setDoc(doc(db, 'users', uid, 'budget', 'config'), {
    id: 'config',
    global_monthly_budget: 100.0,
    alert_threshold_pct: 80,
    current_month_spend: 0,
  });
  if (import.meta.env.DEV) console.log('[Firestore] Budget config seeded');

  // Step 4: Seed global templates if empty
  try {
    const templatesSnap = await getDocs(collection(db, 'templates'));
    if (templatesSnap.empty) {
      const { DEMO_TEMPLATES } = await import('../stores/demoData');
      const batch = writeBatch(db);
      for (const t of DEMO_TEMPLATES) {
        batch.set(doc(db, 'templates', t.id), { ...t });
      }
      await batch.commit();
      if (import.meta.env.DEV) console.log('[Firestore] Templates seeded');
    }
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[Firestore] Template seeding failed (non-fatal):', e);
  }

  if (import.meta.env.DEV) console.log('[Firestore] User profile created for', uid);
}

// ══════════════════════════════════════════════════════════════
// ── Onboarding helpers ──
// ══════════════════════════════════════════════════════════════

export async function getOnboardingStatus(): Promise<boolean> {
  const uid = getUid();
  const userRef = doc(db, 'users', uid);
  const userSnap = await getDoc(userRef);
  if (!userSnap.exists()) return false;
  return userSnap.data()?.hasCompletedOnboarding === true;
}

export async function completeOnboarding(): Promise<void> {
  const uid = getUid();
  const userRef = doc(db, 'users', uid);
  await updateDoc(userRef, { hasCompletedOnboarding: true });
}

// ══════════════════════════════════════════════════════════════
// ── Seed demo data for guest users only ──
// ══════════════════════════════════════════════════════════════

export async function seedDemoDataIfNeeded(): Promise<void> {
  const uid = getUid();
  const userRef = doc(db, 'users', uid);

  // Step 1: Write user profile doc FIRST (separate from batch)
  // This must succeed before we can write subcollections
  let userSnap;
  try {
    userSnap = await getDoc(userRef);
  } catch (e) {
    // If we can't even read the user doc, create it first
    if (import.meta.env.DEV) console.warn('[Firestore] Could not read user doc, creating it:', e);
    await setDoc(userRef, {
      uid,
      email: auth.currentUser?.email || null,
      name: auth.currentUser?.displayName || 'User',
      isGuest: auth.currentUser?.isAnonymous ?? true,
      dataSeeded: false,
      createdAt: new Date().toISOString(),
    });
    userSnap = await getDoc(userRef);
  }

  // Check if this user already has data seeded
  if (userSnap.exists() && userSnap.data()?.dataSeeded) return;

  // Step 2: Mark user as seeded (separate write, not in batch)
  await setDoc(userRef, {
    uid,
    email: auth.currentUser?.email || null,
    name: auth.currentUser?.displayName || 'User',
    isGuest: auth.currentUser?.isAnonymous ?? true,
    dataSeeded: true,
    createdAt: new Date().toISOString(),
  }, { merge: true });

  // Step 3: Import demo data
  const {
    DEMO_WORKFLOWS, DEMO_RUNS, DEMO_APPROVALS,
    DEMO_BUDGET, DEMO_MEMORIES,
    DEMO_CHATBOTS, DEMO_AGENTS, DEMO_TABLES, DEMO_FORMS,
    DEMO_CONTACTS, DEMO_COMPANIES,
  } = await import('../stores/demoData');

  // Step 4: Seed subcollection data in a batch (no user profile doc in here)
  const batch = writeBatch(db);

  for (const wf of DEMO_WORKFLOWS) {
    batch.set(doc(db, 'users', uid, 'workflows', wf.id), { ...wf });
  }
  for (const run of DEMO_RUNS) {
    batch.set(doc(db, 'users', uid, 'runs', run.id), { ...run });
  }
  for (const appr of DEMO_APPROVALS) {
    batch.set(doc(db, 'users', uid, 'approvals', appr.id), { ...appr });
  }
  batch.set(doc(db, 'users', uid, 'budget', 'config'), { ...DEMO_BUDGET });
  for (const mem of DEMO_MEMORIES) {
    batch.set(doc(db, 'users', uid, 'memories', mem.id), { ...mem });
  }
  // No fake demo data is seeded — users see real empty states

  await batch.commit();
  if (import.meta.env.DEV) console.log('[Firestore] Demo data seeded for guest user', uid);

  // Step 5: Seed templates into user's own collection (not global — avoids permission issues)
  try {
    const { DEMO_TEMPLATES } = await import('../stores/demoData');
    const tBatch = writeBatch(db);
    for (const t of DEMO_TEMPLATES) {
      tBatch.set(doc(db, 'users', uid, 'templates', t.id), { ...t });
    }
    await tBatch.commit();
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[Firestore] Template seeding failed (non-fatal):', e);
  }
}
