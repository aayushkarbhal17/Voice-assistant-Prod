import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { History, ArrowRight } from 'lucide-react';
import { api } from '../api/client';
import type { CallRecord } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';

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
      <div className="border-b border-[#D7C7B5] pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#A34B3D]">
          Persistent Records
        </p>
        <h1 className="mt-1 font-serif text-3xl font-semibold text-[#24221F]">Call History</h1>
        <p className="mt-1 text-sm text-[#9A9A8A]">
          Every recorded session with intent, verification state, tools invoked, latency, and
          handoff outcome.
        </p>
      </div>

      {error && (
        <div className="border border-[#A34B3D] bg-[#A34B3D]/10 px-4 py-3 text-xs text-[#A34B3D]">
          {error}
        </div>
      )}

      <div className="border border-[#D7C7B5] bg-[#FFFFFF] overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#9A9A8A]">Loading call records...</div>
        ) : calls.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <History className="h-7 w-7 text-[#9A9A8A]" />
            <p className="mt-3 font-serif text-xl font-semibold text-[#24221F]">
              No calls recorded yet
            </p>
            <p className="mt-1 max-w-md text-xs text-[#9A9A8A]">
              Start a session on the Customer Call Desk to create a persisted record and full
              timestamped transcript.
            </p>
            <Link
              to="/"
              className="mt-4 inline-flex items-center gap-1.5 bg-[#A34B3D] px-4 py-2 text-xs font-medium text-[#FFFFFF] hover:bg-[#8c3d31]"
            >
              Open Customer Call Desk
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#D7C7B5] bg-[#F1EDE5] font-mono text-[10px] uppercase tracking-wider text-[#24221F]">
                <tr>
                  <th className="px-4 py-3 font-medium">Call ID</th>
                  <th className="px-4 py-3 font-medium">Intent</th>
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Verification</th>
                  <th className="px-4 py-3 font-medium">Resolution</th>
                  <th className="px-4 py-3 font-medium">Sentiment</th>
                  <th className="px-4 py-3 font-medium">Latency</th>
                  <th className="px-4 py-3 font-medium">Started</th>
                  <th className="px-4 py-3 text-right font-medium">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D7C7B5]/70">
                {calls.map((call) => (
                  <tr key={call.id} className="hover:bg-[#F1EDE5]/40">
                    <td className="px-4 py-3 font-mono font-semibold text-[#24221F]">
                      {call.id}
                      <div className="mt-0.5 font-sans font-normal text-[11px] text-[#9A9A8A]">
                        {call.customer_name || 'Anonymous'} • {call.language}
                      </div>
                    </td>
                    <td className="px-4 py-3 capitalize text-[#24221F]">
                      {call.customer_intent?.replace(/_/g, ' ') || '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#24221F]">
                      {call.order_id || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={call.verification_status} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={call.status} />
                    </td>
                    <td className="px-4 py-3 capitalize text-[#24221F]">
                      {call.customer_sentiment}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#9A9A8A]">
                      {call.avg_response_latency_ms !== null
                        ? `${Math.round(call.avg_response_latency_ms)} ms`
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-[#9A9A8A]">
                      {new Date(call.started_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={`/dashboard/calls/${call.id}`}
                        className="font-mono text-xs text-[#A34B3D] hover:underline"
                      >
                        View →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
