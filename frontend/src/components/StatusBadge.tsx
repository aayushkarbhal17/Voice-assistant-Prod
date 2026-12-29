interface StatusBadgeProps {
  value: string;
}

const STYLE_MAP: Record<string, string> = {
  // Order statuses
  Delivered: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
  'Out for Delivery': 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  Shipped: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  Processing: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  Cancelled: 'bg-rose-500/10 text-rose-300 border-rose-500/25',
  // Call statuses
  resolved: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
  active: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  pending_handoff: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  awaiting_provider: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  ended: 'bg-zinc-800 text-zinc-300 border-zinc-700',
  rejected: 'bg-rose-500/10 text-rose-300 border-rose-500/25',
};

export function StatusBadge({ value }: StatusBadgeProps) {
  const styles = STYLE_MAP[value] ?? 'bg-zinc-800/80 text-zinc-300 border-zinc-700';
  const label = value.replace(/_/g, ' ');

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${styles}`}
    >
      {label}
    </span>
  );
}
