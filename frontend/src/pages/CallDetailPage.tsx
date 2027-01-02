import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, MessageSquareText, Wrench, UserCheck, Award } from 'lucide-react';
import { api } from '../api/client';
import type { CallDetail } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';
import { AlertBanner, Panel } from '../components/ui';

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
    return <Panel className="p-8 text-sm text-[#5E5C54]">Loading call details...</Panel>;
  }

  if (error || !call) {
    return (
      <div className="space-y-4">
        <Link
          to="/dashboard/calls"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-[#5E5C54] hover:text-[#24221F]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Call History
        </Link>
        <AlertBanner tone="error">{error ?? 'Call not found.'}</AlertBanner>
      </div>
    );
  }

  const voiceSnapshotEntries = Object.entries(call.voice_settings_snapshot ?? {});

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD1C2] pb-5">
        <Link
          to="/dashboard/calls"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-[#5E5C54] transition-colors hover:text-[#24221F]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Call History
        </Link>
        <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
          <h1 className="font-serif text-2xl font-semibold text-[#24221F] sm:text-3xl break-all">
            {call.id}
          </h1>
          <StatusBadge value={call.status} />
          <StatusBadge value={call.verification_status} />
        </div>
      </div>

      {/* Required Record Fields */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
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
        <Panel className="p-5">
          <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#5E5C54]">
            Call Summary
          </p>
          <p className="mt-2 text-xs leading-relaxed text-[#24221F]">
            {call.summary || 'No summary recorded.'}
          </p>
        </Panel>

        <Panel className="p-5">
          <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#5E5C54]">
            Voice Settings Snapshot
          </p>
          {voiceSnapshotEntries.length === 0 ? (
            <p className="mt-2 text-xs text-[#5E5C54]">No snapshot captured.</p>
          ) : (
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              {voiceSnapshotEntries.map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="font-mono text-[10px] uppercase text-[#76736A]">
                    {k.replace(/_/g, ' ')}
                  </dt>
                  <dd className="truncate font-mono text-[11px] text-[#24221F]">
                    {String(v ?? '—')}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Panel>
      </div>

      {/* Human Handoff Card */}
      {call.human_handoff && (
        <Panel className="border-[#A34B3D]/55 p-5">
          <div className="flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-wider text-[#A34B3D]">
            <UserCheck className="h-4 w-4" />
            Human Handoff Details
          </div>
          <div className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
            <div>
              <span className="text-[#5E5C54]">Customer:</span>{' '}
              <span className="font-medium text-[#24221F]">
                {call.handoff_details?.customer_name || call.customer_name || 'Not provided'}
              </span>
            </div>
            <div>
              <span className="text-[#5E5C54]">Verified Order:</span>{' '}
              <span className="font-mono text-[#24221F]">
                {call.handoff_details?.verified_order || call.order_id || 'None'}
              </span>
            </div>
            <div>
              <span className="text-[#5E5C54]">Reason:</span>{' '}
              <span className="text-[#24221F] break-words">{call.handoff_reason || '—'}</span>
            </div>
          </div>
        </Panel>
      )}

      {/* Quality Review Summary */}
      {call.quality_review && (
        <Panel className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-[#A34B3D]" />
              <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                Quality Score Evaluation
              </h2>
            </div>
            <div className="flex items-center gap-2.5">
              <StatusBadge value={call.quality_review.status} />
              {call.quality_review.overall_score !== null && (
                <span className="font-serif text-2xl font-semibold text-[#24221F] tabular-nums">
                  {call.quality_review.overall_score} / 100
                </span>
              )}
            </div>
          </div>

          {call.quality_review.deductions.length > 0 && (
            <div className="mt-4 space-y-2.5">
              {call.quality_review.deductions.map((d, i) => (
                <div
                  key={i}
                  className="rounded-[4px] border border-[#A34B3D]/40 bg-[#F7F4EE] p-3 text-xs"
                >
                  <div className="flex justify-between font-mono text-[10px] uppercase text-[#A34B3D]">
                    <span>{d.category.replace(/_/g, ' ')}</span>
                    <span className="tabular-nums">-{d.points_deducted} pts</span>
                  </div>
                  <p className="mt-1 text-[#24221F]">{d.reason}</p>
                  {d.evidence_quote && (
                    <p className="mt-1 break-words font-mono text-[11px] text-[#5E5C54]">
                      Evidence (#{d.transcript_entry_id ?? '—'}): &ldquo;{d.evidence_quote}&rdquo;
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      {/* Tool Call Logs */}
      {call.tool_logs.length > 0 && (
        <Panel className="p-5">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-[#A34B3D]" />
            <h2 className="font-serif text-xl font-semibold text-[#24221F]">
              Backend Tool Calls
            </h2>
          </div>
          <div className="mt-3 space-y-2">
            {call.tool_logs.map((log) => (
              <div
                key={log.id}
                className="rounded-[4px] border border-[#DDD1C2] bg-[#F7F4EE] p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px]">
                  <span className="font-semibold text-[#24221F]">{log.tool_name}</span>
                  <span className="tabular-nums text-[#5E5C54]">
                    {log.cancelled ? 'cancelled' : log.success ? 'success' : 'rejected'} •{' '}
                    {new Date(log.executed_at).toLocaleTimeString()}
                  </span>
                </div>
                <p className="mt-1 break-all font-mono text-[11px] text-[#5E5C54]">
                  Args: {JSON.stringify(log.arguments)}
                </p>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {/* Full Timestamped Transcript */}
      <Panel className="p-5 sm:p-6">
        <div className="flex items-center gap-2 border-b border-[#DDD1C2] pb-3.5">
          <MessageSquareText className="h-4 w-4 text-[#A34B3D]" />
          <h2 className="font-serif text-xl font-semibold text-[#24221F]">
            Full Timestamped Transcript
          </h2>
        </div>

        <div className="mt-4 space-y-3">
          {call.transcripts.length === 0 ? (
            <p className="text-xs text-[#5E5C54]">No transcript entries recorded.</p>
          ) : (
            call.transcripts.map((entry) => (
              <div
                key={entry.id}
                className="rounded-[6px] border border-[#DDD1C2] bg-[#F7F4EE]/65 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider text-[#5E5C54]">
                  <span
                    className={
                      entry.speaker === 'aria'
                        ? 'font-semibold text-[#A34B3D]'
                        : 'font-semibold text-[#24221F]'
                    }
                  >
                    #{entry.id} • {entry.speaker === 'aria' ? 'Your Ai Assistant' : entry.speaker}
                    {entry.interrupted ? ' (interrupted)' : ''}
                  </span>
                  <span className="tabular-nums">
                    {entry.latency_ms ? `${Math.round(entry.latency_ms)} ms • ` : ''}
                    {new Date(entry.timestamp).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-[#24221F]">{entry.text}</p>
              </div>
            ))
          )}
        </div>
      </Panel>
    </div>
  );
}

function InfoTile({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <Panel className="p-4">
      <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#5E5C54]">
        {label}
      </p>
      <p
        className={`mt-1.5 break-words text-sm font-medium capitalize text-[#24221F] ${
          mono ? 'font-mono text-xs' : ''
        }`}
      >
        {value}
      </p>
    </Panel>
  );
}
