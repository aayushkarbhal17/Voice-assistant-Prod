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
      className={`border p-5 ${
        highlight
          ? 'border-[#A34B3D] bg-[#FFFFFF]'
          : 'border-[#D7C7B5] bg-[#FFFFFF]'
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#9A9A8A]">
            {label}
          </p>
          <p className="mt-2 font-serif text-4xl font-semibold tracking-tight text-[#24221F]">
            {value}
          </p>
          <p className="mt-2 text-xs text-[#9A9A8A]">{sublabel}</p>
        </div>
        <div
          className={`border p-2 ${
            highlight
              ? 'border-[#A34B3D]/30 bg-[#A34B3D]/10 text-[#A34B3D]'
              : 'border-[#D7C7B5] bg-[#F1EDE5] text-[#24221F]'
          }`}
        >
          <Icon className="h-4 w-4" />
        </div>
      </div>
    </div>
  );
}
