import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { History, ArrowRight } from 'lucide-react';
import { api } from '../api/client';
import type { CallRecord } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';
import { AlertBanner, EmptyState, PageHeader, Panel } from '../components/ui';

export function CallHistoryPage() {
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listCalls()
      .then(setCalls)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Failed to load call history.'),
      )
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Persistent Records"
        title="Call History"
        description="Every recorded voice session with intent, verification state, tools invoked, measured latency, and handoff outcome."
      />

      {error && <AlertBanner tone="error">{error}</AlertBanner>}

      {loading ? (
        <Panel className="p-8 text-center text-sm text-[#5E5C54]">Loading call records...</Panel>
      ) : calls.length === 0 ? (
        <EmptyState
          icon={<History className="h-7 w-7" />}
          title="No calls recorded yet"
          description="Start a session on the Customer Call Desk to create a persisted record and full timestamped transcript."
          action={
            <Link
              to="/"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] bg-[#A34B3D] px-4 py-2 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#8C3D31]"
            >
              Open Customer Call Desk
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          }
        />
      ) : (
        <>
          {/* Mobile Call Cards (< md) */}
          <div className="space-y-3 md:hidden">
            {calls.map((call) => (
              <Link
                key={call.id}
                to={`/dashboard/calls/${call.id}`}
                className="block rounded-[6px] border border-[#DDD1C2] bg-[#FFFFFF] p-4 shadow-[0_1px_2px_rgba(36,34,31,0.04)] transition-colors hover:border-[#24221F]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="block truncate font-mono text-xs font-semibold text-[#24221F]">
                      {call.id}
                    </span>
                    <p className="mt-0.5 text-xs text-[#5E5C54]">
                      {call.customer_name || 'Anonymous'} • {call.language}
                    </p>
                  </div>
                  <StatusBadge value={call.status} />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <StatusBadge value={call.verification_status} />
                  {call.order_id && (
                    <span className="rounded-[4px] border border-[#DDD1C2] bg-[#F7F4EE] px-2 py-0.5 font-mono text-[10px] text-[#24221F]">
                      {call.order_id}
                    </span>
                  )}
                  <span className="capitalize text-[#5E5C54]">
                    {call.customer_intent?.replace(/_/g, ' ') || 'unclassified'}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[#DDD1C2]/70 pt-2.5 font-mono text-[11px] text-[#5E5C54] tabular-nums">
                  <span>{new Date(call.started_at).toLocaleString()}</span>
                  <span className="font-medium text-[#A34B3D]">Inspect →</span>
                </div>
              </Link>
            ))}
          </div>

          {/* Desktop Table (md+) */}
          <Panel className="hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DDD1C2] bg-[#F7F4EE] font-mono text-[10px] font-medium uppercase tracking-wider text-[#24221F]">
                  <tr>
                    <th className="px-4 py-3">Call ID</th>
                    <th className="px-4 py-3">Intent</th>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Verification</th>
                    <th className="px-4 py-3">Resolution</th>
                    <th className="px-4 py-3">Sentiment</th>
                    <th className="px-4 py-3">Latency</th>
                    <th className="px-4 py-3">Started</th>
                    <th className="px-4 py-3 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DDD1C2]/70">
                  {calls.map((call) => (
                    <tr key={call.id} className="transition-colors hover:bg-[#F7F4EE]/50">
                      <td className="px-4 py-3 align-top">
                        <span className="font-mono font-semibold text-[#24221F]">{call.id}</span>
                        <div className="mt-0.5 text-[11px] text-[#5E5C54]">
                          {call.customer_name || 'Anonymous'} • {call.language}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top capitalize text-[#24221F]">
                        {call.customer_intent?.replace(/_/g, ' ') || '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-[#24221F]">
                        {call.order_id || '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top">
                        <StatusBadge value={call.verification_status} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top">
                        <StatusBadge value={call.status} />
                      </td>
                      <td className="px-4 py-3 align-top capitalize text-[#24221F]">
                        {call.customer_sentiment}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-[#5E5C54] tabular-nums">
                        {call.avg_response_latency_ms !== null
                          ? `${Math.round(call.avg_response_latency_ms)} ms`
                          : '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top text-[#5E5C54] tabular-nums">
                        {new Date(call.started_at).toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top text-right">
                        <Link
                          to={`/dashboard/calls/${call.id}`}
                          className="font-mono text-xs font-medium text-[#A34B3D] hover:underline"
                        >
                          View →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
