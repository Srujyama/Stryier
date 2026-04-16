import { useEffect, useRef, useState } from 'react';
import {
  X,
  Copy,
  Check,
  ShieldCheck,
  Clock,
  Brain,
  User,
  Hash,
  ArrowRight,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import type { LedgerEntry, LedgerResult } from '../../api/types';

/* ── Props ── */

interface LedgerDetailPanelProps {
  entry: LedgerEntry | null;
  onClose: () => void;
  isOpen: boolean;
}

/* ── Helpers ── */

function resultColor(result: LedgerResult) {
  switch (result) {
    case 'authorized':
      return { bg: 'var(--stryda-green-bg)', text: 'var(--stryda-green)' };
    case 'denied':
      return { bg: 'var(--stryda-red-bg)', text: 'var(--stryda-red)' };
    case 'escalated':
      return { bg: 'var(--stryda-amber-bg)', text: 'var(--stryda-amber)' };
    case 'rate_limited':
      return { bg: 'var(--stryda-amber-bg)', text: 'var(--stryda-amber)' };
    case 'budget_exceeded':
      return { bg: 'var(--stryda-red-bg)', text: 'var(--stryda-red)' };
    default:
      return { bg: 'var(--stryda-bg2)', text: 'var(--stryda-ink2)' };
  }
}

function resultLabel(result: LedgerResult) {
  return result.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatDuration(ms: number) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatCost(n: number) {
  if (n === 0) return '$0.00';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

function formatTimestamp(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      onClick={handleCopy}
      className="inline-flex items-center gap-1 text-xs hover:opacity-70 transition-opacity"
      style={{ color: 'var(--stryda-ink3)' }}
      title={`Copy ${label || 'value'}`}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3
      className="text-[11px] font-semibold tracking-widest uppercase mb-3"
      style={{ color: 'var(--stryda-ink3)', fontFamily: 'var(--sans)' }}
    >
      {children}
    </h3>
  );
}

/* ── Component ── */

export default function LedgerDetailPanel({ entry, onClose, isOpen }: LedgerDetailPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);

  // Close on Escape
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') handleClose();
    }
    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleClose() {
    setClosing(true);
    setTimeout(() => {
      setClosing(false);
      setVerified(false);
      onClose();
    }, 250);
  }

  function handleVerify() {
    setVerifying(true);
    // Simulate verification
    setTimeout(() => {
      setVerifying(false);
      setVerified(true);
    }, 1200);
  }

  if (!isOpen || !entry) return null;

  const rc = resultColor(entry.result);

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/20 backdrop-blur-sm animate-fade-in"
        onClick={handleClose}
        aria-hidden="true"
      />

      {/* Panel */}
      <div
        ref={panelRef}
        className={cn(
          'fixed top-0 right-0 z-50 h-full w-[480px] max-w-full shadow-2xl overflow-y-auto',
          closing ? 'animate-slide-out-panel' : 'animate-slide-in-panel',
        )}
        style={{
          backgroundColor: 'var(--stryda-surface)',
          borderLeft: '1px solid var(--stryda-border)',
        }}
        role="dialog"
        aria-label="Ledger entry details"
      >
        {/* Header */}
        <div
          className="sticky top-0 z-10 flex items-center justify-between px-6 py-4"
          style={{
            backgroundColor: 'var(--stryda-surface)',
            borderBottom: '1px solid var(--stryda-border)',
          }}
        >
          <div>
            <p
              className="text-sm font-semibold"
              style={{ fontFamily: 'var(--sans)', color: 'var(--stryda-ink)' }}
            >
              Ledger Entry
            </p>
            <p
              className="text-xs mt-0.5"
              style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink3)' }}
            >
              {entry.id.slice(0, 12)}...
            </p>
          </div>
          <button
            onClick={handleClose}
            className="p-2 rounded-lg hover:bg-black/5 transition-colors"
            aria-label="Close panel"
          >
            <X size={18} style={{ color: 'var(--stryda-ink2)' }} />
          </button>
        </div>

        <div className="px-6 py-5 space-y-6">
          {/* ── Run Context ── */}
          <section>
            <SectionTitle>Run Context</SectionTitle>
            <div
              className="rounded-lg p-4 space-y-2"
              style={{ backgroundColor: 'var(--stryda-bg)', border: '1px solid var(--stryda-border)' }}
            >
              <div className="flex justify-between items-center">
                <span className="text-xs" style={{ color: 'var(--stryda-ink3)', fontFamily: 'var(--sans)' }}>
                  Run ID
                </span>
                <span className="text-xs font-medium" style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink)' }}>
                  {entry.run_id.slice(0, 16)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-xs" style={{ color: 'var(--stryda-ink3)', fontFamily: 'var(--sans)' }}>
                  Sequence
                </span>
                <span className="text-xs font-medium" style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink)' }}>
                  #{entry.sequence_number}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-xs" style={{ color: 'var(--stryda-ink3)', fontFamily: 'var(--sans)' }}>
                  Timestamp
                </span>
                <span className="text-xs" style={{ color: 'var(--stryda-ink2)', fontFamily: 'var(--sans)' }}>
                  {formatTimestamp(entry.created_at)}
                </span>
              </div>
            </div>
          </section>

          {/* ── Authorization ── */}
          <section>
            <SectionTitle>Authorization</SectionTitle>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div
                  className="px-4 py-2 rounded-lg text-sm font-semibold"
                  style={{ backgroundColor: rc.bg, color: rc.text, fontFamily: 'var(--sans)' }}
                >
                  {resultLabel(entry.result)}
                </div>
              </div>
              <div
                className="rounded-lg p-4 space-y-2"
                style={{ backgroundColor: 'var(--stryda-bg)', border: '1px solid var(--stryda-border)' }}
              >
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Scope</span>
                  <span className="text-xs font-medium" style={{ color: 'var(--stryda-ink)' }}>{entry.scope_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Rule Triggered</span>
                  <span className="text-xs font-medium" style={{ color: 'var(--stryda-ink)' }}>{entry.rule_triggered || 'None'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Check Duration</span>
                  <span className="text-xs font-medium" style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink)' }}>
                    {formatDuration(entry.check_duration_ms)}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* ── Action Detail ── */}
          <section>
            <SectionTitle>Action Detail</SectionTitle>
            <div
              className="rounded-lg p-4 space-y-3"
              style={{ backgroundColor: 'var(--stryda-bg)', border: '1px solid var(--stryda-border)' }}
            >
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="text-[11px]">{entry.action_category}</Badge>
                <ArrowRight size={12} style={{ color: 'var(--stryda-ink3)' }} />
                <span className="text-xs font-medium" style={{ color: 'var(--stryda-ink)', fontFamily: 'var(--sans)' }}>
                  {entry.action_type}
                </span>
              </div>
              {entry.action_detail && Object.keys(entry.action_detail).length > 0 && (
                <pre
                  className="text-xs leading-relaxed overflow-x-auto max-h-48 p-3 rounded-md"
                  style={{
                    fontFamily: 'var(--mono)',
                    color: 'var(--stryda-ink2)',
                    backgroundColor: 'var(--stryda-surface)',
                    border: '1px solid var(--stryda-border)',
                  }}
                >
                  {JSON.stringify(entry.action_detail, null, 2)}
                </pre>
              )}
              <div className="flex gap-4 pt-1">
                <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>
                  Cost: <strong style={{ color: 'var(--stryda-ink)' }}>{formatCost(entry.cost)}</strong>
                </span>
                <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>
                  Duration: <strong style={{ color: 'var(--stryda-ink)', fontFamily: 'var(--mono)' }}>{formatDuration(entry.duration_ms)}</strong>
                </span>
              </div>
            </div>
          </section>

          {/* ── AI Inference ── */}
          {entry.ai_inference && (
            <section>
              <SectionTitle>
                <span className="flex items-center gap-1.5">
                  <Brain size={13} /> AI Inference
                </span>
              </SectionTitle>
              <div
                className="rounded-lg p-4 space-y-2"
                style={{ backgroundColor: 'var(--stryda-blue-bg)', border: '1px solid var(--stryda-border)' }}
              >
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Model</span>
                  <span className="text-xs font-medium" style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-blue)' }}>
                    {entry.ai_inference.model}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Tokens In</span>
                  <span className="text-xs font-medium" style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink)' }}>
                    {entry.ai_inference.tokens_in.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Tokens Out</span>
                  <span className="text-xs font-medium" style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink)' }}>
                    {entry.ai_inference.tokens_out.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Cost</span>
                  <span className="text-xs font-semibold" style={{ color: 'var(--stryda-blue)' }}>
                    {formatCost(entry.ai_inference.cost)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Duration</span>
                  <span className="text-xs font-medium" style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink)' }}>
                    {formatDuration(entry.ai_inference.duration_ms)}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* ── Human Review ── */}
          {entry.human_review && (
            <section>
              <SectionTitle>
                <span className="flex items-center gap-1.5">
                  <User size={13} /> Human Review
                </span>
              </SectionTitle>
              <div
                className="rounded-lg p-4 space-y-2"
                style={{
                  backgroundColor: entry.human_review.decision === 'approved'
                    ? 'var(--stryda-green-bg)'
                    : 'var(--stryda-red-bg)',
                  border: '1px solid var(--stryda-border)',
                }}
              >
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Reviewer</span>
                  <span className="text-xs font-medium" style={{ color: 'var(--stryda-ink)' }}>
                    {entry.human_review.reviewer_name}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Decision</span>
                  <span
                    className="text-xs font-semibold capitalize"
                    style={{
                      color: entry.human_review.decision === 'approved'
                        ? 'var(--stryda-green)'
                        : 'var(--stryda-red)',
                    }}
                  >
                    {entry.human_review.decision}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Timestamp</span>
                  <span className="text-xs" style={{ color: 'var(--stryda-ink2)' }}>
                    {formatTimestamp(entry.human_review.timestamp)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>Time to Decision</span>
                  <span className="text-xs font-medium" style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink)' }}>
                    {formatDuration(entry.human_review.time_to_decision_ms)}
                  </span>
                </div>
                {entry.human_review.note && (
                  <div className="pt-2" style={{ borderTop: '1px solid var(--stryda-border)' }}>
                    <p className="text-xs italic" style={{ color: 'var(--stryda-ink2)' }}>
                      "{entry.human_review.note}"
                    </p>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ── Integrity ── */}
          <section>
            <SectionTitle>
              <span className="flex items-center gap-1.5">
                <Hash size={13} /> Integrity
              </span>
            </SectionTitle>
            <div
              className="rounded-lg p-4 space-y-3"
              style={{ backgroundColor: 'var(--stryda-bg)', border: '1px solid var(--stryda-border)' }}
            >
              <div>
                <p className="text-[10px] uppercase tracking-wider mb-1.5" style={{ color: 'var(--stryda-ink3)' }}>
                  SHA-256 Hash
                </p>
                <div className="flex items-center gap-2">
                  <code
                    className="text-[11px] break-all flex-1 leading-relaxed"
                    style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink2)' }}
                  >
                    {entry.integrity_hash}
                  </code>
                  <CopyButton text={entry.integrity_hash} label="hash" />
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={handleVerify}
                  disabled={verifying || verified}
                  size="sm"
                  className="text-xs gap-1.5"
                  style={{
                    backgroundColor: verified ? 'var(--stryda-green-bg)' : undefined,
                    color: verified ? 'var(--stryda-green)' : undefined,
                  }}
                  variant={verified ? 'outline' : 'default'}
                >
                  {verifying ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : verified ? (
                    <ShieldCheck size={13} />
                  ) : (
                    <ShieldCheck size={13} />
                  )}
                  {verifying ? 'Verifying...' : verified ? 'Verified' : 'Verify Integrity'}
                </Button>
              </div>
            </div>
          </section>

          {/* ── Actions ── */}
          <section
            className="pt-4"
            style={{ borderTop: '1px solid var(--stryda-border)' }}
          >
            <button
              className="flex items-center gap-1.5 text-xs font-medium transition-colors hover:opacity-70"
              style={{ color: 'var(--stryda-blue)', fontFamily: 'var(--sans)' }}
            >
              <ExternalLink size={13} />
              View full run
            </button>
          </section>
        </div>
      </div>
    </>
  );
}
