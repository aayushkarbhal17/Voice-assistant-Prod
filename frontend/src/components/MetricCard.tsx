import type { LucideIcon } from 'lucide-react';

interface MetricCardProps {
  label: string;
  value: string | number;
  sublabel: string;
  icon: LucideIcon;
  accent?: 'violet' | 'indigo' | 'emerald' | 'amber';
}

const ACCENT_MAP = {
  violet: 'text-violet-400 bg-violet-500/10 border-violet-500/20',
  indigo: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/20',
  emerald: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  amber: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
};

export function MetricCard({
  label,
  value,
  sublabel,
  icon: Icon,
  accent = 'violet',
}: MetricCardProps) {
  return (
    <div className="rounded-xl border border-zinc-800/90 bg-[#121218] p-5 transition-colors hover:border-zinc-700/80">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">{label}</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-zinc-100">{value}</p>
          <p className="mt-1.5 text-xs text-zinc-500">{sublabel}</p>
        </div>
        <div className={`rounded-lg border p-2.5 ${ACCENT_MAP[accent]}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
    </div>
  );
}
