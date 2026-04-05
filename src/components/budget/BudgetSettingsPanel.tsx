interface BudgetSettingsPanelProps {
  newBudget: number;
  newThreshold: number;
  onBudgetChange: (value: number) => void;
  onThresholdChange: (value: number) => void;
  onSave: () => void;
}

export default function BudgetSettingsPanel({
  newBudget,
  newThreshold,
  onBudgetChange,
  onThresholdChange,
  onSave,
}: BudgetSettingsPanelProps) {
  return (
    <div className="bg-background/50 border border-border rounded-2xl p-6 mb-6 animate-scale-in">
      <h3 className="font-semibold text-foreground mb-4">Budget Settings</h3>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-zinc-400 mb-1.5">Monthly Budget ($)</label>
          <input
            type="number"
            value={newBudget}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (val >= 0 && val <= 100000) onBudgetChange(val);
            }}
            className="w-full px-4 py-2.5 bg-muted/50 border border-border rounded-xl text-foreground focus:ring-2 focus:ring-zinc-500 outline-none"
            min={1}
            max={100000}
            step={1}
          />
          {newBudget <= 0 && <p className="text-xs text-zinc-400 mt-1">Budget must be greater than $0</p>}
        </div>
        <div>
          <label className="block text-sm font-medium text-zinc-400 mb-1.5">Alert Threshold (%)</label>
          <input
            type="number"
            value={newThreshold}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (val >= 1 && val <= 100) onThresholdChange(val);
            }}
            className="w-full px-4 py-2.5 bg-muted/50 border border-border rounded-xl text-foreground focus:ring-2 focus:ring-zinc-500 outline-none"
            min={10}
            max={100}
            step={5}
          />
          {(newThreshold < 10 || newThreshold > 100) && <p className="text-xs text-zinc-400 mt-1">Threshold must be between 10% and 100%</p>}
        </div>
      </div>
      <button
        onClick={onSave}
        disabled={newBudget <= 0 || newThreshold < 10 || newThreshold > 100}
        className="mt-4 bg-gradient-to-r from-zinc-600 to-zinc-600 text-foreground px-5 py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-zinc-600/25 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Save Settings
      </button>
    </div>
  );
}
