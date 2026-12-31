import type { LucideIcon } from 'lucide-react';

interface MetricCardProps {
  label: string;
  value: string | number;
  sublabel: string;
  icon: LucideIcon;
  highlight?: boolean;
}

export function MetricCard({ label, value, sublabel, icon: Icon, highlight = false }: MetricCardProps) {
  return (
    <div
      className={`flex h-full flex-col justify-between rounded-[6px] border p-4 sm:p-5 shadow-[0_1px_2px_rgba(36,34,31,0.04)] transition-colors duration-150 ${
        highlight
          ? 'border-[#A34B3D]/55 bg-[#FFFFFF]'
          : 'border-[#DDD1C2] bg-[#FFFFFF]'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#5E5C54]">
          {label}
        </p>
        <div
          className={`shrink-0 rounded-[4px] border p-1.5 ${
            highlight
              ? 'border-[#A34B3D]/30 bg-[#A34B3D]/10 text-[#A34B3D]'
              : 'border-[#DDD1C2] bg-[#F7F4EE] text-[#24221F]'
          }`}
        >
          <Icon className="h-3.5 w-3.5" />
        </div>
      </div>
      <div className="mt-3">
        <p className="font-serif text-3xl font-semibold tracking-tight text-[#24221F] tabular-nums sm:text-4xl">
          {value}
        </p>
        <p className="mt-1.5 text-xs text-[#5E5C54]">{sublabel}</p>
      </div>
    </div>
  );
}
