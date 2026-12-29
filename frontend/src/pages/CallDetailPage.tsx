import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, MessageSquareText } from 'lucide-react';
import { api } from '../api/client';
import type { CallDetail } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';

export function CallDetailPage() {
  const { callId } = useParams<{ callId: string }>();
  const [call, setCall] = useState<CallDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!callId) return;
    api
      .getCallDetail(callId)
      .then(setCall)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Unable to load call details.'),
      )
      .finally(() => setLoading(false));
  }, [callId]);

  if (loading) {
    return <div className="text-sm text-zinc-400">Loading call details...</div>;
  }

  if (error || !call) {
    return (
      <div className="space-y-4">
        <Link
          to="/dashboard/calls"
          className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Call History
        </Link>
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error ?? 'Call not found.'}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Link
            to="/dashboard/calls"
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Call History
          </Link>
          <div className="mt-2 flex items-center gap-3">
            <h1 className="font-mono text-xl font-semibold text-zinc-100">{call.id}</h1>
            <StatusBadge value={call.status} />
          </div>
        </div>
      </div>

      {/* Metadata Summary */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-zinc-800/90 bg-[#121218] p-4">
          <p className="text-xs text-zinc-500">Customer</p>
          <p className="mt-1 text-sm font-medium text-zinc-100">
            {call.customer_name || 'Anonymous'}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800/90 bg-[#121218] p-4">
          <p className="text-xs text-zinc-500">Language & Provider</p>
          <p className="mt-1 text-sm font-medium text-zinc-100">
            {call.language} • <span className="font-mono text-xs">{call.provider_name}</span>
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800/90 bg-[#121218] p-4">
          <p className="text-xs text-zinc-500">Duration</p>
          <p className="mt-1 text-sm font-medium text-zinc-100">
            {call.duration_seconds !== null ? `${call.duration_seconds} seconds` : 'In progress'}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800/90 bg-[#121218] p-4">
          <p className="text-xs text-zinc-500">Linked Order</p>
          <p className="mt-1 text-sm font-medium text-zinc-100">
            {call.order_id ? (
              <Link
                to={`/dashboard/orders?selected=${call.order_id}`}
                className="font-mono text-violet-300 hover:underline"
              >
                {call.order_id}
              </Link>
            ) : (
              'None'
            )}
          </p>
        </div>
      </div>

      {call.summary && (
        <div className="rounded-xl border border-zinc-800/90 bg-[#121218] p-4 text-xs text-zinc-300">
          <span className="font-semibold text-zinc-100">Summary: </span>
          {call.summary}
        </div>
      )}

      {/* Transcript */}
      <section className="rounded-xl border border-zinc-800/90 bg-[#121218] p-5">
        <div className="flex items-center gap-2">
          <MessageSquareText className="h-4 w-4 text-violet-400" />
          <h2 className="text-sm font-semibold text-zinc-100">Call Transcript</h2>
        </div>

        <div className="mt-4 space-y-3">
          {call.transcripts.length === 0 ? (
            <p className="text-xs text-zinc-500">No transcript entries recorded for this call.</p>
          ) : (
            call.transcripts.map((entry) => (
              <div
                key={entry.id}
                className="rounded-lg border border-zinc-800/80 bg-[#16161f] p-3.5"
              >
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span className="font-semibold uppercase tracking-wider text-violet-300">
                    {entry.speaker}
                  </span>
                  <span>{new Date(entry.timestamp).toLocaleString()}</span>
                </div>
                <p className="mt-1.5 text-sm text-zinc-200">{entry.text}</p>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
