import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, MessageSquareText, Wrench, UserCheck, Award } from 'lucide-react';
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
    return <div className="text-sm text-[#9A9A8A]">Loading call details...</div>;
  }

  if (error || !call) {
    return (
      <div className="space-y-4">
        <Link
          to="/dashboard/calls"
          className="inline-flex items-center gap-1.5 text-xs text-[#9A9A8A] hover:text-[#24221F]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Call History
        </Link>
        <div className="border border-[#A34B3D] bg-[#A34B3D]/10 p-4 text-sm text-[#A34B3D]">
          {error ?? 'Call not found.'}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#D7C7B5] pb-5">
        <Link
          to="/dashboard/calls"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-[#9A9A8A] hover:text-[#24221F]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Call History
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-serif text-3xl font-semibold text-[#24221F]">{call.id}</h1>
          <StatusBadge value={call.status} />
          <StatusBadge value={call.verification_status} />
        </div>
      </div>

      {/* Part F Required Record Fields */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <InfoTile label="Customer Intent" value={call.customer_intent?.replace(/_/g, ' ') || '—'} />
        <InfoTile label="Verified Order ID" value={call.order_id || 'None'} mono />
        <InfoTile label="Resolution Status" value={call.resolution_status} />
        <InfoTile label="Customer Sentiment" value={call.customer_sentiment} />
        <InfoTile label="Language" value={call.language} />
        <InfoTile
          label="Avg Response Latency"
          value={
            call.avg_response_latency_ms !== null
              ? `${Math.round(call.avg_response_latency_ms)} ms (max ${Math.round(
                  call.max_response_latency_ms ?? call.avg_response_latency_ms,
                )} ms)`
              : '—'
          }
          mono
        />
        <InfoTile
          label="Duration"
          value={call.duration_seconds !== null ? `${call.duration_seconds}s` : 'Active'}
          mono
        />
        <InfoTile
          label="Tools Used"
          value={call.tools_used.length > 0 ? call.tools_used.join(', ') : 'None'}
          mono
        />
      </div>

      {/* Summary & Voice Snapshot */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="border border-[#D7C7B5] bg-[#FFFFFF] p-5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
            Call Summary
          </p>
          <p className="mt-2 text-xs leading-relaxed text-[#24221F]">
            {call.summary || 'No summary recorded.'}
          </p>
        </div>

        <div className="border border-[#D7C7B5] bg-[#FFFFFF] p-5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
            Voice Settings Snapshot
          </p>
          <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-[#24221F]">
            {JSON.stringify(call.voice_settings_snapshot ?? {}, null, 2)}
          </pre>
        </div>
      </div>

      {/* Human Handoff Card */}
      {call.human_handoff && (
        <div className="border border-[#A34B3D] bg-[#FFFFFF] p-5">
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#A34B3D]">
            <UserCheck className="h-4 w-4" />
            Human Handoff Details
          </div>
          <div className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
            <div>
              <span className="text-[#9A9A8A]">Customer:</span>{' '}
              <span className="font-medium text-[#24221F]">
                {call.handoff_details?.customer_name || call.customer_name || 'Not provided'}
              </span>
            </div>
            <div>
              <span className="text-[#9A9A8A]">Verified Order:</span>{' '}
              <span className="font-mono text-[#24221F]">
                {call.handoff_details?.verified_order || call.order_id || 'None'}
              </span>
            </div>
            <div>
              <span className="text-[#9A9A8A]">Reason:</span>{' '}
              <span className="text-[#24221F]">{call.handoff_reason || '—'}</span>
            </div>
          </div>
        </div>
      )}

      {/* Quality Review Summary */}
      {call.quality_review && (
        <div className="border border-[#D7C7B5] bg-[#FFFFFF] p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-[#A34B3D]" />
              <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                Quality Score Evaluation
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge value={call.quality_review.status} />
              {call.quality_review.overall_score !== null && (
                <span className="font-serif text-2xl font-semibold text-[#24221F]">
                  {call.quality_review.overall_score} / 100
                </span>
              )}
            </div>
          </div>

          {call.quality_review.deductions.length > 0 && (
            <div className="mt-4 space-y-2">
              {call.quality_review.deductions.map((d, i) => (
                <div key={i} className="border border-[#A34B3D]/40 bg-[#F1EDE5]/60 p-3 text-xs">
                  <div className="flex justify-between font-mono text-[10px] uppercase text-[#A34B3D]">
                    <span>{d.category.replace(/_/g, ' ')}</span>
                    <span>-{d.points_deducted} pts</span>
                  </div>
                  <p className="mt-1 text-[#24221F]">{d.reason}</p>
                  {d.evidence_quote && (
                    <p className="mt-1 font-mono text-[11px] text-[#9A9A8A]">
                      Evidence (#{d.transcript_entry_id ?? '—'}): &ldquo;{d.evidence_quote}&rdquo;
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tool Call Logs */}
      {call.tool_logs.length > 0 && (
        <section className="border border-[#D7C7B5] bg-[#FFFFFF] p-5">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-[#A34B3D]" />
            <h2 className="font-serif text-xl font-semibold text-[#24221F]">
              Backend Tool Calls
            </h2>
          </div>
          <div className="mt-3 space-y-2">
            {call.tool_logs.map((log) => (
              <div key={log.id} className="border border-[#D7C7B5] bg-[#F1EDE5]/40 p-3 text-xs">
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="font-semibold text-[#24221F]">{log.tool_name}</span>
                  <span className="text-[#9A9A8A]">
                    {log.cancelled ? 'cancelled' : log.success ? 'success' : 'rejected'} •{' '}
                    {new Date(log.executed_at).toLocaleTimeString()}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-[#9A9A8A]">
                  Args: {JSON.stringify(log.arguments)}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Full Timestamped Transcript */}
      <section className="border border-[#D7C7B5] bg-[#FFFFFF] p-6">
        <div className="flex items-center gap-2 border-b border-[#D7C7B5] pb-3">
          <MessageSquareText className="h-4 w-4 text-[#A34B3D]" />
          <h2 className="font-serif text-xl font-semibold text-[#24221F]">
            Full Timestamped Transcript
          </h2>
        </div>

        <div className="mt-4 space-y-3">
          {call.transcripts.length === 0 ? (
            <p className="text-xs text-[#9A9A8A]">No transcript entries recorded.</p>
          ) : (
            call.transcripts.map((entry) => (
              <div key={entry.id} className="border border-[#D7C7B5] bg-[#F1EDE5]/35 p-3.5">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
                  <span
                    className={
                      entry.speaker === 'aria' ? 'text-[#A34B3D] font-semibold' : 'text-[#24221F]'
                    }
                  >
                    #{entry.id} • {entry.speaker === 'aria' ? 'Aria' : entry.speaker}
                    {entry.interrupted ? ' (interrupted)' : ''}
                  </span>
                  <span>
                    {entry.latency_ms ? `${Math.round(entry.latency_ms)} ms • ` : ''}
                    {new Date(entry.timestamp).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1.5 text-sm text-[#24221F]">{entry.text}</p>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

function InfoTile({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="border border-[#D7C7B5] bg-[#FFFFFF] p-4">
      <p className="font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">{label}</p>
      <p
        className={`mt-1.5 text-sm font-medium capitalize text-[#24221F] ${
          mono ? 'font-mono text-xs' : ''
        }`}
      >
        {value}
      </p>
    </div>
  );
}
