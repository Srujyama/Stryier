import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { ShieldCheck, ShieldAlert, Loader2, ExternalLink, Hash } from 'lucide-react';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || '';

export default function VerifyPage() {
  const { certId } = useParams<{ certId: string }>();
  useEffect(() => { document.title = 'Verify Certificate — Stryda'; return () => { document.title = 'Stryda'; }; }, []);
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<{
    verified: boolean;
    report_type?: string;
    generated_at?: string;
    integrity_hash?: string;
    org_name?: string;
    period?: string;
    action_count?: number;
    agent_count?: number;
    compliance_score?: number;
  } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!certId) { setLoading(false); return; }

    (async () => {
      try {
        const res = await fetch(`${BASE_URL}/api/governance/reports/verify/${certId}`);
        if (res.ok) {
          setResult(await res.json());
        } else if (res.status === 404) {
          setResult({ verified: false });
        } else {
          setError('Verification service unavailable');
        }
      } catch {
        setError('Failed to connect to verification service');
      } finally {
        setLoading(false);
      }
    })();
  }, [certId]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 size={32} className="animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="max-w-lg w-full space-y-6">
        {/* Logo */}
        <div className="text-center">
          <h1 className="text-2xl font-bold text-foreground">Stryda</h1>
          <p className="text-sm text-muted-foreground mt-1">AI Governance Verification</p>
        </div>

        {!certId ? (
          <Card>
            <CardContent className="p-8 text-center">
              <Hash className="h-12 w-12 mx-auto text-muted-foreground/30 mb-4" />
              <h2 className="text-lg font-semibold mb-2">Enter Certificate ID</h2>
              <p className="text-sm text-muted-foreground mb-4">
                Paste a report or certificate ID to verify its authenticity.
              </p>
              <form onSubmit={(e) => {
                e.preventDefault();
                const input = (e.target as HTMLFormElement).querySelector('input');
                if (input?.value) window.location.href = `/verify/${input.value}`;
              }}>
                <input
                  type="text"
                  placeholder="e.g. rpt_a1b2c3d4..."
                  className="w-full rounded-md border border-border bg-background px-4 py-2 text-sm mb-3"
                />
                <Button type="submit" className="w-full">Verify</Button>
              </form>
            </CardContent>
          </Card>
        ) : error ? (
          <Card>
            <CardContent className="p-8 text-center">
              <ShieldAlert className="h-12 w-12 mx-auto text-amber-500 mb-4" />
              <h2 className="text-lg font-semibold mb-2">Verification Error</h2>
              <p className="text-sm text-muted-foreground">{error}</p>
            </CardContent>
          </Card>
        ) : result?.verified ? (
          <Card className="border-emerald-500/30">
            <CardContent className="p-8">
              <div className="text-center mb-6">
                <div className="w-16 h-16 rounded-full bg-emerald-500/10 flex items-center justify-center mx-auto mb-4">
                  <ShieldCheck className="h-8 w-8 text-emerald-600" />
                </div>
                <Badge variant="success" className="text-sm px-3 py-1">VERIFIED</Badge>
                <h2 className="text-lg font-semibold mt-3">Certificate Authentic</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  This governance record has been verified and has not been tampered with.
                </p>
              </div>

              <div className="space-y-3 border-t border-border pt-4">
                {result.report_type && (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Report Type</span>
                    <span className="font-medium capitalize">{result.report_type}</span>
                  </div>
                )}
                {result.generated_at && (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Generated</span>
                    <span className="font-medium">{new Date(result.generated_at).toLocaleDateString()}</span>
                  </div>
                )}
                {result.action_count != null && (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Actions Covered</span>
                    <span className="font-medium">{result.action_count.toLocaleString()}</span>
                  </div>
                )}
                {result.agent_count != null && (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Agents</span>
                    <span className="font-medium">{result.agent_count}</span>
                  </div>
                )}
                {result.compliance_score != null && (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Compliance Score</span>
                    <span className="font-medium text-emerald-600">{result.compliance_score}%</span>
                  </div>
                )}
                {result.integrity_hash && (
                  <div className="pt-2 border-t border-border">
                    <p className="text-xs text-muted-foreground mb-1">SHA-256 Integrity Hash</p>
                    <p className="text-xs font-mono bg-muted rounded px-2 py-1 break-all">{result.integrity_hash}</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-red-500/30">
            <CardContent className="p-8 text-center">
              <div className="w-16 h-16 rounded-full bg-red-500/10 flex items-center justify-center mx-auto mb-4">
                <ShieldAlert className="h-8 w-8 text-red-600" />
              </div>
              <Badge variant="destructive" className="text-sm px-3 py-1">NOT FOUND</Badge>
              <h2 className="text-lg font-semibold mt-3">Certificate Not Found</h2>
              <p className="text-sm text-muted-foreground mt-2">
                No governance record found for ID <code className="text-xs bg-muted px-1 rounded">{certId}</code>.
                This could mean the ID is incorrect or the certificate has not been generated yet.
              </p>
            </CardContent>
          </Card>
        )}

        <p className="text-center text-xs text-muted-foreground">
          Powered by <a href="https://stryda.ai" className="underline">Stryda AI Governance Platform</a>
        </p>
      </div>
    </div>
  );
}
