interface StatusBadgeProps {
  value: string;
}

const STYLE_MAP: Record<string, string> = {
  Pending: 'bg-[#F1EDE5] text-[#24221F] border-[#D7C7B5]',
  Calling: 'bg-[#A34B3D]/15 text-[#A34B3D] border-[#A34B3D]/40',
  Connected: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  Resolved: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  Confirmed: 'bg-[#D7C7B5]/45 text-[#24221F] border-[#24221F]/35',
  Delivered: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  'Out for Delivery': 'bg-[#A34B3D]/10 text-[#A34B3D] border-[#A34B3D]/35',
  Shipped: 'bg-[#D7C7B5]/45 text-[#24221F] border-[#D7C7B5]',
  Processing: 'bg-[#FFFFFF] text-[#24221F] border-[#24221F]/40',
  Cancelled: 'bg-[#A34B3D] text-[#FFFFFF] border-[#A34B3D]',
  Paid: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  Failed: 'bg-[#A34B3D]/15 text-[#A34B3D] border-[#A34B3D]/40',
  Refunded: 'bg-[#D7C7B5]/50 text-[#24221F] border-[#D7C7B5]',
  resolved: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  active: 'bg-[#A34B3D]/15 text-[#A34B3D] border-[#A34B3D]/40',
  pending_handoff: 'bg-[#A34B3D] text-[#FFFFFF] border-[#A34B3D]',
  awaiting_provider: 'bg-[#D7C7B5]/45 text-[#24221F] border-[#D7C7B5]',
  ended: 'bg-[#F1EDE5] text-[#9A9A8A] border-[#D7C7B5]',
  rejected: 'bg-[#A34B3D]/10 text-[#A34B3D] border-[#A34B3D]/30',
  verified: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  unverified: 'bg-[#F1EDE5] text-[#9A9A8A] border-[#D7C7B5]',
  failed: 'bg-[#A34B3D]/15 text-[#A34B3D] border-[#A34B3D]/40',
  scored: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  insufficient_transcript: 'bg-[#F1EDE5] text-[#9A9A8A] border-[#D7C7B5]',
};

export function StatusBadge({ value }: StatusBadgeProps) {
  const styles = STYLE_MAP[value] ?? 'bg-[#F1EDE5] text-[#24221F] border-[#D7C7B5]';
  const label = value.replace(/_/g, ' ');

  return (
    <span
      className={`inline-flex items-center border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider ${styles}`}
    >
      {label}
    </span>
  );
}
