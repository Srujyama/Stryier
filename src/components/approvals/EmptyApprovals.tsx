import { CheckCircle } from 'lucide-react';

export default function EmptyApprovals() {
  return (
    <div className="text-center py-20 animate-fade-in">
      <div className="w-16 h-16 bg-emerald-500/10 rounded-2xl flex items-center justify-center mx-auto mb-4">
        <CheckCircle size={28} className="text-emerald-500" />
      </div>
      <h3 className="text-lg font-semibold text-white mb-2">All clear</h3>
      <p className="text-sm text-zinc-500">No pending approvals right now</p>
    </div>
  );
}
