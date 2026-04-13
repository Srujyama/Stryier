/**
 * Dynamic integration action configuration panel.
 *
 * Renders action selection + field form based on the catalog schema.
 * Used inside NodeConfigPanel for any node whose type matches an app in the catalog.
 */

import { useState, useEffect } from 'react';
import { ChevronDown, ExternalLink, AlertCircle } from 'lucide-react';
import type { CatalogApp, AppAction, ActionField } from '../../api/types';

interface Props {
  app: CatalogApp;
  selectedAction: string;
  actionData: Record<string, string>;
  onActionChange: (actionKey: string) => void;
  onFieldChange: (key: string, value: string) => void;
}

const inputClasses = 'w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none';

function FieldInput({ field, value, onChange }: { field: ActionField; value: string; onChange: (v: string) => void }) {
  if (field.type === 'select' && field.options.length > 0) {
    return (
      <select value={value} onChange={e => onChange(e.target.value)} className={inputClasses} aria-label={field.label}>
        <option value="">Select...</option>
        {field.options.map(opt => {
          // Options may be "value:label" format
          const [val, label] = opt.includes(':') ? opt.split(':') : [opt, opt];
          return <option key={val} value={val}>{label}</option>;
        })}
      </select>
    );
  }

  if (field.type === 'boolean') {
    return (
      <select value={value || field.default || 'false'} onChange={e => onChange(e.target.value)} className={inputClasses} aria-label={field.label}>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    );
  }

  if (field.type === 'text') {
    return (
      <textarea
        value={value}
        onChange={e => onChange(e.target.value)}
        rows={3}
        className={`${inputClasses} resize-none`}
        placeholder={field.description || field.label}
        aria-label={field.label}
      />
    );
  }

  return (
    <input
      type={field.type === 'number' ? 'number' : field.type === 'email' ? 'email' : field.type === 'url' ? 'url' : 'text'}
      value={value}
      onChange={e => onChange(e.target.value)}
      className={inputClasses}
      placeholder={field.description || field.label}
      aria-label={field.label}
    />
  );
}

export default function IntegrationActionConfig({ app, selectedAction, actionData, onActionChange, onFieldChange }: Props) {
  const actions = app.actions.filter(a => a.type === 'action');
  const currentAction = actions.find(a => a.key === selectedAction);

  // Auto-select first action if none selected
  useEffect(() => {
    if (!selectedAction && actions.length > 0) {
      onActionChange(actions[0].key);
    }
  }, [selectedAction, actions, onActionChange]);

  return (
    <div className="space-y-3">
      {/* App header */}
      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-400">
        <span style={{ color: app.color }}>{app.name}</span>
        <span className="text-zinc-600">Integration</span>
      </div>

      {/* Action selector */}
      <div>
        <label className="block text-[11px] text-zinc-500 mb-1">Action</label>
        <div className="relative">
          <select
            value={selectedAction}
            onChange={e => onActionChange(e.target.value)}
            className={`${inputClasses} appearance-none pr-7`}
            aria-label="Choose an action"
          >
            <option value="">Choose an action...</option>
            {actions.map(a => (
              <option key={a.key} value={a.key}>{a.label}</option>
            ))}
          </select>
          <ChevronDown size={12} className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" aria-hidden="true" />
        </div>
        {currentAction && (
          <p className="text-[10px] text-zinc-500 mt-1">{currentAction.description}</p>
        )}
      </div>

      {/* Dynamic fields */}
      {currentAction && currentAction.fields.length > 0 && (
        <div className="space-y-2.5 pt-1">
          <div className="text-[11px] text-zinc-500 font-medium">Parameters</div>
          {currentAction.fields.map(field => (
            <div key={field.key}>
              <label htmlFor={`field-${field.key}`} className="flex items-center gap-1 text-[11px] text-zinc-400 mb-1">
                {field.label}
                {field.required && <span className="text-red-400" aria-label="required">*</span>}
              </label>
              <FieldInput
                field={field}
                value={actionData[field.key] || field.default || ''}
                onChange={(v) => onFieldChange(field.key, v)}
              />
              {field.description && (
                <p className="text-[9px] text-zinc-600 mt-0.5">{field.description}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* No fields message */}
      {currentAction && currentAction.fields.length === 0 && (
        <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 py-2" role="status">
          <AlertCircle size={10} aria-hidden="true" />
          This action has no configurable fields. Data can be passed via context variables.
        </div>
      )}

      {/* Variable hint */}
      {currentAction && currentAction.fields.length > 0 && (
        <div className="text-[9px] text-zinc-600 bg-muted/30 rounded-md px-2 py-1.5 mt-2">
          Use <code className="bg-zinc-700/50 px-1 rounded">{'{{node-id.field}}'}</code> to reference data from previous nodes.
        </div>
      )}
    </div>
  );
}
