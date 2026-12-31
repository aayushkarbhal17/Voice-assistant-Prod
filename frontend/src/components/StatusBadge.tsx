interface StatusBadgeProps {
  value: string;
}

const STYLE_MAP: Record<string, string> = {
  Pending: 'bg-[#F7F4EE] text-[#24221F] border-[#C9B9A5]',
  Calling: 'bg-[#A34B3D]/12 text-[#8C3D31] border-[#A34B3D]/35',
  Connected: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  Resolved: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  Confirmed: 'bg-[#D7C7B5]/45 text-[#24221F] border-[#24221F]/30',
  Delivered: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  'Out for Delivery': 'bg-[#A34B3D]/10 text-[#8C3D31] border-[#A34B3D]/35',
  Shipped: 'bg-[#F7F4EE] text-[#24221F] border-[#24221F]/30',
  Processing: 'bg-[#FFFFFF] text-[#24221F] border-[#24221F]/40',
  Cancelled: 'bg-[#A34B3D] text-[#FFFFFF] border-[#A34B3D]',
  cancelled: 'bg-[#A34B3D] text-[#FFFFFF] border-[#A34B3D]',
  Paid: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  Failed: 'bg-[#A34B3D]/12 text-[#8C3D31] border-[#A34B3D]/35',
  Refunded: 'bg-[#D7C7B5]/45 text-[#24221F] border-[#C9B9A5]',
  resolved: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  active: 'bg-[#A34B3D]/12 text-[#8C3D31] border-[#A34B3D]/35',
  pending_handoff: 'bg-[#A34B3D] text-[#FFFFFF] border-[#A34B3D]',
  awaiting_provider: 'bg-[#F7F4EE] text-[#24221F] border-[#C9B9A5]',
  ended: 'bg-[#F7F4EE] text-[#5E5C54] border-[#DDD1C2]',
  rejected: 'bg-[#A34B3D]/10 text-[#8C3D31] border-[#A34B3D]/30',
  verified: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  unverified: 'bg-[#F7F4EE] text-[#5E5C54] border-[#DDD1C2]',
  failed: 'bg-[#A34B3D]/12 text-[#8C3D31] border-[#A34B3D]/35',
  scored: 'bg-[#24221F] text-[#F1EDE5] border-[#24221F]',
  insufficient_transcript: 'bg-[#F7F4EE] text-[#5E5C54] border-[#DDD1C2]',
};

export function StatusBadge({ value }: StatusBadgeProps) {
  const styles = STYLE_MAP[value] ?? 'bg-[#F7F4EE] text-[#24221F] border-[#DDD1C2]';
  const label = value.replace(/_/g, ' ');

  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-[4px] border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] ${styles}`}
    >
      {label}
    </span>
  );
}
