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
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">Call History</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Complete log of customer voice support sessions stored in SQLite.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-zinc-800/90 bg-[#121218]">
        {loading ? (
          <div className="p-8 text-center text-sm text-zinc-500">Loading call records...</div>
        ) : calls.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <History className="h-7 w-7 text-zinc-600" />
            <p className="mt-3 text-sm font-medium text-zinc-200">No calls in history</p>
            <p className="mt-1 max-w-md text-xs text-zinc-500">
              Start a session on the Customer Call UI to create a persisted call record and inspect
              its transcript here.
            </p>
            <Link
              to="/"
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-violet-500"
            >
              Go to Customer Call UI
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-800 bg-[#0e0e13] text-xs uppercase tracking-wider text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Call ID</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Language</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Duration</th>
                  <th className="px-4 py-3 font-medium">Started</th>
                  <th className="px-4 py-3 text-right font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {calls.map((call) => (
                  <tr key={call.id} className="hover:bg-zinc-900/40">
                    <td className="px-4 py-3 font-mono text-xs text-violet-300">{call.id}</td>
                    <td className="px-4 py-3 text-xs text-zinc-200">
                      {call.customer_name || 'Anonymous'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-zinc-400">
                      {call.order_id || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-300">{call.language}</td>
                    <td className="px-4 py-3">
                      <StatusBadge value={call.status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-400">
                      {call.duration_seconds !== null ? `${call.duration_seconds}s` : 'Active'}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-400">
                      {new Date(call.started_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={`/dashboard/calls/${call.id}`}
                        className="text-xs font-medium text-violet-400 hover:text-violet-300"
                      >
                        Inspect →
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
