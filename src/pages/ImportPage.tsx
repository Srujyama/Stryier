import { useState, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Upload, FileJson, ArrowRight, Check, AlertTriangle,
  ArrowLeftRight, ArrowLeft, Loader2, X, Workflow,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Textarea } from '../components/ui/textarea';

// ── Types ────────────────────────────────────────────────────────────────────

type ImportSource = 'zapier' | 'n8n' | 'make' | 'gumloop' | 'elevenlabs' | 'stryda';

interface PreviewNode {
  original_name: string;
  mapped_to?: string;
  status: 'mapped' | 'unmapped' | 'warning';
  warning?: string;
}

interface ImportPreview {
  nodes: PreviewNode[];
  warnings: string[];
  summary: {
    total: number;
    mapped: number;
    unmapped: number;
  };
}

interface ImportResult {
  success: boolean;
  workflow_id?: string;
  workflow_name?: string;
  message?: string;
  errors?: string[];
}

// ── Source configs ────────────────────────────────────────────────────────────

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const SOURCES: { key: ImportSource; label: string; description: string; tagline: string; color: string; exportSteps: string[] }[] = [
  {
    key: 'zapier',
    label: 'Zapier',
    description: 'Import Zaps exported as JSON. Supports triggers, actions, and filters.',
    tagline: 'Coming from Zapier? Import your Zaps in one click!',
    color: 'text-orange-400',
    exportSteps: [
      'Open your Zap in the Zapier editor',
      'Click the three-dot menu (⋯) in the top-right',
      'Select "Export to JSON" or "Download"',
      'Upload the downloaded .json file here',
    ],
  },
  {
    key: 'n8n',
    label: 'n8n',
    description: 'Import n8n workflows exported as JSON. Supports most node types.',
    tagline: 'Migrate your n8n workflows with full node mapping.',
    color: 'text-emerald-400',
    exportSteps: [
      'Open your workflow in the n8n editor',
      'Click the three-dot menu or go to Workflow → Download',
      'Save the .json file to your computer',
      'Upload the downloaded .json file here',
    ],
  },
  {
    key: 'make',
    label: 'Make',
    description: 'Import Make scenarios exported as JSON. Supports most module types.',
    tagline: 'Migrate your Make scenarios with module mapping.',
    color: 'text-violet-400',
    exportSteps: [
      'Open your scenario in the Make editor',
      'Click the three-dot menu (⋯) at the bottom',
      'Select "Export Blueprint"',
      'Upload the downloaded .json file here',
    ],
  },
  {
    key: 'gumloop',
    label: 'Gumloop',
    description: 'Import Gumloop AI automation flows exported as JSON.',
    tagline: 'Bring your Gumloop AI flows into Stryda governance.',
    color: 'text-emerald-400',
    exportSteps: [
      'Open your flow in the Gumloop editor',
      'Click the export or download option',
      'Save the .json file to your computer',
      'Upload the downloaded .json file here',
    ],
  },
  {
    key: 'elevenlabs',
    label: 'ElevenLabs',
    description: 'Import ElevenLabs agent configurations for voice synthesis governance.',
    tagline: 'Govern your ElevenLabs voice agents with Stryda.',
    color: 'text-blue-400',
    exportSteps: [
      'Go to your ElevenLabs agent settings',
      'Export the agent configuration as JSON',
      'Save the .json file to your computer',
      'Upload the downloaded .json file here',
    ],
  },
  {
    key: 'stryda',
    label: 'Stryda',
    description: 'Import a Stryda workflow backup to restore or clone across accounts.',
    tagline: 'Restore from a Stryda export or move between environments.',
    color: 'text-zinc-400',
    exportSteps: [
      'Open the workflow you want to export',
      'Click the ⋯ menu → "Export as JSON"',
      'Upload the downloaded .json file here',
    ],
  },
];

// ── Component ────────────────────────────────────────────────────────────────

export default function ImportPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [source, setSource] = useState<ImportSource>('zapier');
  const [jsonData, setJsonData] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const [fileError, setFileError] = useState('');

  const handleFileRead = useCallback((file: File) => {
    setFileError('');
    if (file.size > MAX_FILE_SIZE) {
      setFileError(`File too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum size is 5 MB.`);
      return;
    }
    if (!file.name.endsWith('.json')) {
      setFileError('Only .json files are supported.');
      return;
    }
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      setJsonData(text);
    };
    reader.readAsText(file);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFileRead(file);
  }, [handleFileRead]);

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFileRead(file);
  }, [handleFileRead]);

  const handlePreview = async () => {
    if (!jsonData.trim()) return;
    setPreviewLoading(true);
    setPreviewError('');
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonData);
      } catch {
        setPreviewError('Invalid JSON. Please check your file and try again.');
        setPreviewLoading(false);
        return;
      }
      const result = await apiFetch<ImportPreview>('/api/import/preview', {
        method: 'POST',
        body: JSON.stringify({ source, data: parsed }),
      });
      setPreview(result);
      setStep(2);
    } catch {
      setPreviewError('Failed to generate preview. Please check your JSON and try again.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleImport = async () => {
    if (!guardDemo('run workflows')) return;
    setImporting(true);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonData);
      } catch {
        setImportResult({ success: false, message: 'Invalid JSON. Please check your data and try again.' });
        setStep(3);
        setImporting(false);
        return;
      }
      const result = await apiFetch<ImportResult>(`/api/import/${source}`, {
        method: 'POST',
        body: JSON.stringify({ data: parsed }),
      });
      setImportResult(result);
      setStep(3);
    } catch {
      setImportResult({ success: false, message: 'Import failed. Please try again.' });
      setStep(3);
    } finally {
      setImporting(false);
    }
  };

  const resetWizard = () => {
    setStep(0);
    setJsonData('');
    setFileName('');
    setPreview(null);
    setPreviewError('');
    setImportResult(null);
  };

  const steps = ['Select Source', 'Upload', 'Preview', 'Import'];

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-5xl mx-auto animate-fade-in">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Import</h1>
        <p className="text-muted-foreground mt-1">
          Migrate workflows from Zapier, n8n, or restore a Stryda backup.
        </p>
      </div>

      {/* Step indicator */}
      <nav aria-label="Import wizard steps" className="flex items-center gap-2 text-sm mb-8">
        {steps.map((s, i) => (
          <div key={s} className="flex items-center gap-2">
            <div
              aria-current={i === step ? 'step' : undefined}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full transition-colors ${
                i === step ? 'bg-violet-500/10 text-violet-400 font-medium'
                : i < step ? 'text-foreground'
                : 'text-muted-foreground'
              }`}
            >
              <span className={`w-5 h-5 rounded-full border flex items-center justify-center text-xs ${
                i < step ? 'bg-violet-500 border-violet-500 text-white' : ''
              }`}>
                {i < step ? <Check size={10} /> : i + 1}
              </span>
              {s}
            </div>
            {i < steps.length - 1 && <ArrowRight size={14} className="text-muted-foreground" aria-hidden="true" />}
          </div>
        ))}
      </nav>

      {/* Step 0: Select Source */}
      {step === 0 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4" role="radiogroup" aria-label="Import source">
            {SOURCES.map((s) => (
              <Card
                key={s.key}
                role="radio"
                aria-checked={source === s.key}
                aria-label={`Import from ${s.label}`}
                tabIndex={0}
                onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSource(s.key); } }}
                className={`cursor-pointer transition-all focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${source === s.key ? 'border-violet-500 ring-2 ring-violet-500/20' : 'hover:border-muted-foreground/30'}`}
                onClick={() => setSource(s.key)}
              >
                <CardContent className="p-5">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center">
                      <ArrowLeftRight size={20} className={s.color} aria-hidden="true" />
                    </div>
                    <h3 className="font-semibold">{s.label}</h3>
                  </div>
                  <p className="text-sm text-muted-foreground mb-3">{s.description}</p>
                  {source === s.key && (
                    <Badge variant="outline" className="text-[10px] border-violet-500/30 text-violet-400">Selected</Badge>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Tagline */}
          <Card className="border-violet-500/20 bg-violet-500/5">
            <CardContent className="p-4 flex items-center gap-3">
              <Workflow size={18} className="text-violet-400 shrink-0" aria-hidden="true" />
              <p className="text-sm">{SOURCES.find(s => s.key === source)?.tagline}</p>
            </CardContent>
          </Card>

          <div className="flex justify-end">
            <Button onClick={() => setStep(1)}>
              Next <ArrowRight size={14} className="ml-1.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}

      {/* Step 1: Upload */}
      {step === 1 && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Upload your {SOURCES.find(s => s.key === source)?.label} export</h3>

          {/* Drag and drop zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            aria-label="Drop zone for JSON file upload"
            className={`border-2 border-dashed rounded-xl p-12 text-center transition-colors ${
              dragOver ? 'border-violet-500 bg-violet-500/5' : 'border-border hover:border-muted-foreground/30'
            }`}
          >
            <Upload size={32} className="mx-auto text-muted-foreground mb-3" aria-hidden="true" />
            <p className="text-sm mb-2">
              {fileName
                ? <span className="flex items-center justify-center gap-2"><FileJson size={14} className="text-violet-400" aria-hidden="true" /> {fileName} <button onClick={() => { setFileName(''); setJsonData(''); }} aria-label="Remove uploaded file" className="text-muted-foreground hover:text-foreground"><X size={14} /></button></span>
                : 'Drag and drop your JSON file here'}
            </p>
            <p className="text-xs text-muted-foreground mb-3">or</p>
            <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
              Browse Files
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              aria-label="Upload JSON file"
              className="hidden"
              onChange={handleFileInput}
            />
          </div>

          {/* File error */}
          {fileError && (
            <div role="alert" className="flex items-center gap-2 text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-2.5">
              <AlertTriangle size={14} aria-hidden="true" /> {fileError}
            </div>
          )}

          {/* How to export instructions */}
          {!jsonData && (
            <Card className="border-border/50">
              <CardContent className="p-4">
                <p className="text-sm font-medium mb-2">How to export from {SOURCES.find(s => s.key === source)?.label}</p>
                <ol className="space-y-1.5">
                  {(SOURCES.find(s => s.key === source)?.exportSteps ?? []).map((step, i) => (
                    <li key={i} className="text-xs text-muted-foreground flex items-start gap-2">
                      <span className="w-4 h-4 rounded-full bg-muted flex items-center justify-center text-[10px] font-medium shrink-0 mt-0.5">{i + 1}</span>
                      {step}
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}

          {/* Paste JSON */}
          <div>
            <label className="text-sm text-muted-foreground mb-1.5 block">Or paste JSON directly</label>
            <Textarea
              placeholder='{"zaps": [...]} or workflow JSON...'
              aria-label="Paste workflow JSON data"
              className="font-mono text-xs min-h-[200px]"
              value={jsonData}
              onChange={(e) => setJsonData(e.target.value)}
            />
          </div>

          {previewError && (
            <div role="alert" className="flex items-center gap-2 text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-2.5">
              <AlertTriangle size={14} aria-hidden="true" /> {previewError}
            </div>
          )}

          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(0)}>
              <ArrowLeft size={14} className="mr-1.5" aria-hidden="true" /> Back
            </Button>
            <Button onClick={handlePreview} disabled={!jsonData.trim() || previewLoading}>
              {previewLoading ? <><Loader2 size={14} className="animate-spin mr-1.5" aria-hidden="true" /> Analyzing...</> : <>Preview Import <ArrowRight size={14} className="ml-1.5" aria-hidden="true" /></>}
            </Button>
          </div>
        </div>
      )}

      {/* Step 2: Preview */}
      {step === 2 && preview && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Import Preview</h3>

          {/* Summary */}
          <div className="grid grid-cols-3 gap-3">
            <Card>
              <CardContent className="p-4 text-center">
                <p className="text-2xl font-bold">{preview.summary.total}</p>
                <p className="text-xs text-muted-foreground">Total Nodes</p>
              </CardContent>
            </Card>
            <Card className="border-emerald-500/20">
              <CardContent className="p-4 text-center">
                <p className="text-2xl font-bold text-emerald-400">{preview.summary.mapped}</p>
                <p className="text-xs text-muted-foreground">Mapped</p>
              </CardContent>
            </Card>
            <Card className={preview.summary.unmapped > 0 ? 'border-amber-500/20' : ''}>
              <CardContent className="p-4 text-center">
                <p className={`text-2xl font-bold ${preview.summary.unmapped > 0 ? 'text-amber-400' : ''}`}>
                  {preview.summary.unmapped}
                </p>
                <p className="text-xs text-muted-foreground">Unmapped</p>
              </CardContent>
            </Card>
          </div>

          {/* Warnings */}
          {preview.warnings.length > 0 && (
            <Card className="border-amber-500/20 bg-amber-500/5" role="alert">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-2">
                  <AlertTriangle size={16} className="text-amber-400" aria-hidden="true" />
                  <span className="text-sm font-medium">Warnings</span>
                </div>
                <ul className="space-y-1">
                  {preview.warnings.map((w, i) => (
                    <li key={i} className="text-xs text-muted-foreground">{w}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {/* Node list */}
          <Card>
            <CardContent className="p-4">
              <p className="text-sm font-medium mb-3">Node Mapping</p>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {preview.nodes.map((n, i) => (
                  <div key={i} className="flex items-center gap-3 px-3 py-2 rounded-lg bg-muted/30 text-sm">
                    <div className={`w-2 h-2 rounded-full shrink-0 ${
                      n.status === 'mapped' ? 'bg-emerald-400' : n.status === 'warning' ? 'bg-amber-400' : 'bg-zinc-500'
                    }`} aria-hidden="true" />
                    <span className="sr-only">{n.status === 'mapped' ? 'Mapped' : n.status === 'warning' ? 'Warning' : 'Unmapped'}:</span>
                    <span className="flex-1 truncate">{n.original_name}</span>
                    {n.mapped_to && (
                      <>
                        <ArrowRight size={12} className="text-muted-foreground shrink-0" aria-hidden="true" />
                        <span className="text-muted-foreground truncate">{n.mapped_to}</span>
                      </>
                    )}
                    {n.status === 'unmapped' && (
                      <Badge variant="outline" className="text-[10px] text-zinc-400">Unmapped</Badge>
                    )}
                    {n.warning && (
                      <span className="text-[10px] text-amber-400 shrink-0">{n.warning}</span>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(1)}>
              <ArrowLeft size={14} className="mr-1.5" aria-hidden="true" /> Back
            </Button>
            <Button onClick={handleImport} disabled={importing}>
              {importing ? <><Loader2 size={14} className="animate-spin mr-1.5" aria-hidden="true" /> Importing...</> : <>Confirm Import <Check size={14} className="ml-1.5" aria-hidden="true" /></>}
            </Button>
          </div>
        </div>
      )}

      {/* Step 3: Result */}
      {step === 3 && importResult && (
        <div className="space-y-4">
          <Card role="alert" className={importResult.success ? 'border-emerald-500/20 bg-emerald-500/5' : 'border-red-500/20 bg-red-500/5'}>
            <CardContent className="p-8 text-center">
              {importResult.success ? (
                <>
                  <div className="w-12 h-12 rounded-full bg-emerald-500/10 flex items-center justify-center mx-auto mb-4">
                    <Check size={24} className="text-emerald-400" aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-semibold mb-2">Import Successful</h3>
                  <p className="text-sm text-muted-foreground mb-4">
                    {importResult.workflow_name
                      ? `"${importResult.workflow_name}" has been created.`
                      : importResult.message || 'Your workflow has been imported successfully.'}
                  </p>
                  <div className="flex justify-center gap-3">
                    {importResult.workflow_id && (
                      <Button onClick={() => navigate(`/workflows/${importResult.workflow_id}`)}>
                        Open Workflow <ArrowRight size={14} className="ml-1.5" aria-hidden="true" />
                      </Button>
                    )}
                    <Button variant="outline" onClick={resetWizard}>
                      Import Another
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center mx-auto mb-4">
                    <AlertTriangle size={24} className="text-red-400" aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-semibold mb-2">Import Failed</h3>
                  <p className="text-sm text-muted-foreground mb-2">
                    {importResult.message || 'Something went wrong during the import.'}
                  </p>
                  {importResult.errors && importResult.errors.length > 0 && (
                    <ul className="text-xs text-red-400 mb-4 space-y-1">
                      {importResult.errors.map((err, i) => <li key={i}>{err}</li>)}
                    </ul>
                  )}
                  <div className="flex justify-center gap-3">
                    <Button variant="outline" onClick={() => setStep(1)}>
                      Try Again
                    </Button>
                    <Button variant="outline" onClick={resetWizard}>
                      Start Over
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
