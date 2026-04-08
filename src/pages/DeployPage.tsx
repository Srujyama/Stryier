import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Cloud, Server, ArrowRight, Check } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
// import { Badge } from '../components/ui/badge';

export default function DeployPage() {
  const [selectedOption, setSelectedOption] = useState<'cloud' | 'self' | null>(null);

  return (
    <div className="p-8 lg:p-12 max-w-5xl mx-auto animate-fade-in">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Deploy</h1>
        <p className="text-muted-foreground mt-1">Choose how to run your AI workflows. Cloud, managed hosting on your infrastructure, or fully self-hosted.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        {/* Option 1: Cloud */}
        <Card
          className={`cursor-pointer transition-all ${selectedOption === 'cloud' ? 'border-violet-500 ring-2 ring-violet-500/20' : 'hover:border-muted-foreground/30'}`}
          onClick={() => setSelectedOption('cloud')}
        >
          <CardContent className="p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-lg bg-violet-500/10 flex items-center justify-center">
                <Cloud size={20} className="text-violet-500" />
              </div>
              <h3 className="font-semibold text-foreground">Cloud</h3>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              We host everything. Pay per task. No infrastructure to manage. Instant setup.
            </p>
            <ul className="space-y-2 mb-4">
              {['$0.01 per task', '$5/mo minimum', 'Unlimited everything', '22 AI models', 'Auto-scaling', 'Managed updates'].map(f => (
                <li key={f} className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Check size={12} className="text-violet-500 shrink-0" /> {f}
                </li>
              ))}
            </ul>
            <p className="text-lg font-semibold">$0.01<span className="text-sm font-normal text-muted-foreground">/task</span></p>
          </CardContent>
        </Card>

        {/* Option 2: Self-hosted */}
        <Card
          className={`cursor-pointer transition-all ${selectedOption === 'self' ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'hover:border-muted-foreground/30'}`}
          onClick={() => setSelectedOption('self')}
        >
          <CardContent className="p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                <Server size={20} className="text-emerald-500" />
              </div>
              <h3 className="font-semibold text-foreground">Self-Hosted</h3>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              Run on your own servers. Full source access. Unlimited tasks. You own everything.
            </p>
            <ul className="space-y-2 mb-4">
              {['Unlimited tasks', 'Full source access', 'Docker deploy', 'Your infrastructure', 'Bring your own AI keys', 'Unlimited users'].map(f => (
                <li key={f} className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Check size={12} className="text-emerald-500 shrink-0" /> {f}
                </li>
              ))}
            </ul>
            <p className="text-lg font-semibold">$10<span className="text-sm font-normal text-muted-foreground">/mo</span></p>
          </CardContent>
        </Card>
      </div>

      {/* Details panel */}
      {selectedOption === 'cloud' && (
        <Card className="animate-fade-in">
          <CardContent className="p-6">
            <h3 className="text-lg font-semibold mb-2">Cloud — Pay Per Task</h3>
            <p className="text-sm text-muted-foreground mb-4">
              You're on our cloud. $0.01 per task, $5/month minimum. No limits on workflows, chatbots, agents, tables, or forms.
              You bring your own AI keys (Anthropic, OpenAI, Gemini) and pay your provider directly.
            </p>
            <div className="flex gap-3">
              <Button asChild><Link to="/settings?tab=billing">Manage Billing <ArrowRight size={14} /></Link></Button>
              <Button variant="outline" asChild><Link to="/workflows">Go to Workflows</Link></Button>
            </div>
          </CardContent>
        </Card>
      )}

      {selectedOption === 'self' && (
        <Card className="animate-fade-in">
          <CardContent className="p-6">
            <h3 className="text-lg font-semibold mb-2">Self-Hosted — $10/month</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Run the entire platform on your own servers. Unlimited tasks, unlimited users. $10/month covers the license and updates.
            </p>
            <div className="bg-muted/50 border border-border rounded-lg p-4 mb-4 font-mono text-sm">
              <p className="text-muted-foreground mb-2"># Quick start</p>
              <p className="text-foreground">git clone https://github.com/stryda-ai/stryda.git</p>
              <p className="text-foreground">cd stryda</p>
              <p className="text-foreground">cp .env.example .env</p>
              <p className="text-foreground">docker compose up -d</p>
            </div>
            <p className="text-xs text-muted-foreground mb-4">
              Need managed deployment on your client's cloud? Contact us for enterprise pricing — we handle setup, maintenance, white-labeling, and compliance.
            </p>
            <div className="flex gap-3">
              <Button asChild>
                <a href="mailto:info@stryda.ai?subject=Self-Hosted%20License">Get License <ArrowRight size={14} /></a>
              </Button>
              <Button variant="outline" asChild>
                <a href="mailto:info@stryda.ai?subject=Enterprise%20Managed%20Hosting">Enterprise / Managed</a>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
