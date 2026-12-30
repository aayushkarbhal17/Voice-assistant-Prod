import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Radio, RefreshCw, ArrowRight, Wrench, PhoneForwarded, CheckCircle2 } from 'lucide-react';
import { api } from '../api/client';
import type { CallDetail, CallRecord, HealthResponse, ManagerEscalation } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';
import { useManagerAuth } from '../context/ManagerAuthContext';
import { supabase } from '../lib/supabaseClient';

export function LiveAgentPage() {
  const { authenticated } = useManagerAuth();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [activeCalls, setActiveCalls] = useState<CallRecord[]>([]);
  const [escalations, setEscalations] = useState<ManagerEscalation[]>([]);
  const [escalationFilter, setEscalationFilter] = useState<string>('All');
  const [selectedDetail, setSelectedDetail] = useState<CallDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [escalationError, setEscalationError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [h, active] = await Promise.all([api.getHealth(), api.listActiveCalls()]);
      setHealth(h);
      setActiveCalls(active);
      if (active.length > 0) {
        const detail = await api.getCallDetail(active[0].id);
        setSelectedDetail(detail);
      } else {
        setSelectedDetail(null);
      }
      if (authenticated) {
        try {
          const escRows = await api.listManagerEscalations(escalationFilter);
          setEscalations(escRows);
          setEscalationError(null);
        } catch (err: unknown) {
          setEscalationError(err instanceof Error ? err.message : 'Unable to load escalations.');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [authenticated, escalationFilter]);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 4000);
    return () => window.clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    const sb = supabase;
    if (!sb || !authenticated) return;
    const channel = sb
      .channel('manager-escalations-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'manager_escalations' }, () => {
        void refresh();
      })
      .subscribe();
    return () => {
      void sb.removeChannel(channel);
    };
  }, [authenticated, refresh]);

  const handleResolveEscalation = async (escalationId: string) => {
    setResolvingId(escalationId);
    try {
      await api.resolveManagerEscalation(escalationId, 'Handled by support manager');
      await refresh();
    } catch (err: unknown) {
      setEscalationError(err instanceof Error ? err.message : 'Failed to resolve escalation.');
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#D7C7B5] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#A34B3D]">
            Real-Time Monitor
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-[#24221F]">Live Agent</h1>
          <p className="mt-1 text-sm text-[#9A9A8A]">
            Active Gemini Live sessions, tool execution, and real-time transcript supervision.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refresh()}
          className="inline-flex items-center gap-2 border border-[#D7C7B5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#24221F] hover:border-[#24221F]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* Provider Status Strip */}
      <div className="border border-[#D7C7B5] bg-[#FFFFFF] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Radio
            className={`h-4 w-4 ${
              health?.voice_provider.configured ? 'text-[#A34B3D]' : 'text-[#9A9A8A]'
            }`}
          />
          <div>
            <p className="text-xs font-medium text-[#24221F]">
              Voice Engine: {health?.voice_provider.name ?? '—'} (
              <span className="font-mono">{health?.voice_provider.model ?? '—'}</span>)
            </p>
            <p className="text-xs text-[#9A9A8A]">{health?.voice_provider.detail}</p>
          </div>
        </div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 bg-[#24221F] px-3.5 py-2 text-xs font-medium text-[#F1EDE5] hover:bg-[#A34B3D]"
        >
          Open Customer Call Desk
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {loading ? (
        <p className="text-sm text-[#9A9A8A]">Checking active sessions...</p>
      ) : activeCalls.length === 0 ? (
        <div className="border border-dashed border-[#D7C7B5] bg-[#FFFFFF] p-12 text-center">
          <p className="font-serif text-2xl font-semibold text-[#24221F]">No Active Calls</p>
          <p className="mx-auto mt-2 max-w-md text-xs text-[#9A9A8A]">
            When a customer presses Start Call on the Customer Call Desk, the live transcript,
            verification status, and tool calls stream here automatically.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-3">
            {activeCalls.map((call) => (
              <button
                key={call.id}
                type="button"
                onClick={() => api.getCallDetail(call.id).then(setSelectedDetail)}
                className={`w-full text-left border p-4 transition-colors ${
                  selectedDetail?.id === call.id
                    ? 'border-[#A34B3D] bg-[#FFFFFF]'
                    : 'border-[#D7C7B5] bg-[#FFFFFF] hover:border-[#24221F]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-[#24221F]">{call.id}</span>
                  <StatusBadge value={call.status} />
                </div>
                <p className="mt-1.5 text-xs text-[#24221F]">
                  {call.customer_name || 'Anonymous'} • {call.language}
                </p>
                <p className="mt-1 font-mono text-[11px] text-[#9A9A8A]">
                  Verification: {call.verification_status}
                </p>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 border border-[#D7C7B5] bg-[#FFFFFF] p-6">
            {selectedDetail && (
              <div className="space-y-5">
                <div className="flex items-center justify-between border-b border-[#D7C7B5] pb-3">
                  <div>
                    <h2 className="font-mono text-sm font-semibold text-[#24221F]">
                      {selectedDetail.id}
                    </h2>
                    <p className="text-xs text-[#9A9A8A]">
                      Order: {selectedDetail.order_id || 'Not verified yet'} • Sentiment:{' '}
                      {selectedDetail.customer_sentiment}
                    </p>
                  </div>
                  <StatusBadge value={selectedDetail.verification_status} />
                </div>

                {selectedDetail.tool_logs.length > 0 && (
                  <div className="border border-[#D7C7B5] bg-[#F1EDE5]/60 p-3.5">
                    <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#24221F]">
                      <Wrench className="h-3.5 w-3.5 text-[#A34B3D]" />
                      Tool Execution Log
                    </p>
                    <div className="mt-2 space-y-1.5">
                      {selectedDetail.tool_logs.map((log) => (
                        <div key={log.id} className="font-mono text-[11px] text-[#24221F]">
                          {log.tool_name}({JSON.stringify(log.arguments)}) →{' '}
                          <span className={log.success ? 'text-[#24221F]' : 'text-[#A34B3D]'}>
                            {log.cancelled ? 'cancelled' : log.success ? 'success' : 'rejected'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5 max-h-80 overflow-y-auto">
                  {selectedDetail.transcripts.map((entry) => (
                    <div key={entry.id} className="border border-[#D7C7B5] p-3 text-xs">
                      <div className="flex justify-between font-mono text-[10px] uppercase text-[#9A9A8A]">
                        <span className="text-[#24221F] font-semibold">
                          {entry.speaker === 'aria' ? 'Aria' : entry.speaker}
                        </span>
                        <span>{new Date(entry.timestamp).toLocaleTimeString()}</span>
                      </div>
                      <p className="mt-1 text-[#24221F]">{entry.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Live Manager Escalations & History */}
      <section className="border border-[#D7C7B5] bg-[#FFFFFF] p-6 space-y-4">
        <div className="flex flex-col gap-3 border-b border-[#D7C7B5] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <PhoneForwarded className="h-4 w-4 text-[#A34B3D]" />
              <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                Live Manager Escalations & Handoff History
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#9A9A8A]">
              Live telephony status (Twilio: {health?.telephony?.configured ? 'Configured' : 'Not Configured'}). Dashboard alerts are separate from real outbound call outcomes.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {['All', 'Pending', 'Calling', 'Connected', 'Failed', 'Resolved'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setEscalationFilter(st)}
                className={`border px-2.5 py-1 text-[11px] font-medium ${
                  escalationFilter === st
                    ? 'border-[#24221F] bg-[#24221F] text-[#F1EDE5]'
                    : 'border-[#D7C7B5] bg-[#FFFFFF] text-[#24221F] hover:border-[#24221F]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {escalationError && (
          <div className="border border-[#A34B3D] bg-[#A34B3D]/10 px-3.5 py-2 text-xs text-[#A34B3D]">
            {escalationError}
          </div>
        )}

        {!authenticated ? (
          <p className="text-xs text-[#9A9A8A]">
            Sign in as an authorized manager to inspect live manager handoff requests and phone call outcomes.
          </p>
        ) : escalations.length === 0 ? (
          <p className="text-xs text-[#9A9A8A]">No manager escalation requests recorded yet.</p>
        ) : (
          <div className="space-y-3">
            {escalations.map((esc) => (
              <div
                key={esc.id}
                className="border border-[#D7C7B5] bg-[#F1EDE5]/35 p-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge value={esc.status} />
                    <span className="font-mono text-[11px] font-semibold text-[#24221F]">
                      {esc.call_session_id}
                    </span>
                    {esc.order_number && (
                      <Link
                        to={`/dashboard/orders?selected=${encodeURIComponent(esc.order_number)}`}
                        className="border border-[#D7C7B5] bg-[#FFFFFF] px-2 py-0.5 font-mono text-[10px] text-[#A34B3D] hover:underline"
                      >
                        {esc.order_number}
                      </Link>
                    )}
                    <span className="font-mono text-[10px] text-[#9A9A8A]">
                      {new Date(esc.created_at).toLocaleString()}
                    </span>
                  </div>

                  <p className="font-medium text-[#24221F]">
                    {esc.customer_name || 'Unverified Customer'}
                    {esc.customer_phone ? ` • ${esc.customer_phone}` : ''}
                  </p>
                  <p className="text-[#24221F]/90">{esc.issue_summary}</p>
                  <p className="font-mono text-[11px] text-[#9A9A8A]">
                    Reason: {esc.escalation_reason} • Consent: {esc.customer_consent ? 'Yes' : 'No'}
                    {esc.call_outcome ? ` • Telephony: ${esc.call_outcome}` : ''}
                    {esc.telephony_call_sid ? ` (${esc.telephony_call_sid})` : ''}
                  </p>
                </div>

                {esc.status !== 'Resolved' && (
                  <button
                    type="button"
                    disabled={resolvingId === esc.id}
                    onClick={() => void handleResolveEscalation(esc.id)}
                    className="inline-flex shrink-0 items-center gap-1.5 border border-[#24221F] bg-[#FFFFFF] px-3 py-1.5 text-[11px] font-medium text-[#24221F] hover:bg-[#24221F] hover:text-[#F1EDE5] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {resolvingId === esc.id ? 'Resolving...' : 'Mark Resolved'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
