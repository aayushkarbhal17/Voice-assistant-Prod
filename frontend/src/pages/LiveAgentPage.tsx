import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Radio, RefreshCw, ArrowRight, Wrench, PhoneForwarded, CheckCircle2 } from 'lucide-react';
import { api } from '../api/client';
import type { CallDetail, CallRecord, HealthResponse, ManagerEscalation } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';
import { useToast } from '../components/ToastProvider';
import { AlertBanner, Button, EmptyState, PageHeader, Panel } from '../components/ui';
import { useManagerAuth } from '../context/ManagerAuthContext';
import { supabase } from '../lib/supabaseClient';

export function LiveAgentPage() {
  const { authenticated } = useManagerAuth();
  const { showToast } = useToast();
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
      showToast('Escalation marked as resolved.');
      await refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to resolve escalation.';
      setEscalationError(msg);
      showToast(msg, 'error');
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Real-Time Monitor"
        title="Live Agent"
        description="Active Gemini Live sessions, tool execution, real-time transcripts, and live telephony escalation status."
        actions={
          <Button variant="secondary" size="md" onClick={() => void refresh()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        }
      />

      {/* Provider Status Strip */}
      <Panel className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 sm:items-center">
          <Radio
            className={`mt-0.5 h-4 w-4 shrink-0 sm:mt-0 ${
              health?.voice_provider.configured ? 'text-[#A34B3D]' : 'text-[#76736A]'
            }`}
          />
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#24221F]">
              Voice Engine: {health?.voice_provider.name ?? '—'} (
              <span className="font-mono break-all">{health?.voice_provider.model ?? '—'}</span>)
            </p>
            <p className="mt-0.5 text-xs text-[#5E5C54]">{health?.voice_provider.detail}</p>
          </div>
        </div>
        <Link
          to="/"
          className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-[4px] bg-[#24221F] px-3.5 py-2 text-xs font-medium text-[#F1EDE5] transition-colors hover:bg-[#A34B3D]"
        >
          Open Customer Call Desk
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </Panel>

      {loading ? (
        <Panel className="p-8 text-sm text-[#5E5C54]">Checking active sessions...</Panel>
      ) : activeCalls.length === 0 ? (
        <EmptyState
          title="No Active Calls"
          description="When a customer presses Start Call on the Customer Call Desk, the live transcript, verification status, and tool calls stream here automatically."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-3">
            {activeCalls.map((call) => (
              <button
                key={call.id}
                type="button"
                onClick={() => api.getCallDetail(call.id).then(setSelectedDetail)}
                className={`w-full rounded-[6px] border p-4 text-left shadow-[0_1px_2px_rgba(36,34,31,0.04)] transition-colors ${
                  selectedDetail?.id === call.id
                    ? 'border-[#A34B3D] bg-[#F7F4EE]'
                    : 'border-[#DDD1C2] bg-[#FFFFFF] hover:border-[#24221F]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-xs font-semibold text-[#24221F]">
                    {call.id}
                  </span>
                  <StatusBadge value={call.status} />
                </div>
                <p className="mt-1.5 text-xs text-[#24221F]">
                  {call.customer_name || 'Anonymous'} • {call.language}
                </p>
                <p className="mt-1 font-mono text-[11px] text-[#5E5C54]">
                  Verification: {call.verification_status}
                </p>
              </button>
            ))}
          </div>

          <Panel className="lg:col-span-8 p-5 sm:p-6">
            {selectedDetail && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD1C2] pb-3.5">
                  <div className="min-w-0">
                    <h2 className="truncate font-mono text-sm font-semibold text-[#24221F]">
                      {selectedDetail.id}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#5E5C54]">
                      Order: {selectedDetail.order_id || 'Not verified yet'} • Sentiment:{' '}
                      {selectedDetail.customer_sentiment}
                    </p>
                  </div>
                  <StatusBadge value={selectedDetail.verification_status} />
                </div>

                {selectedDetail.tool_logs.length > 0 && (
                  <div className="rounded-[6px] border border-[#DDD1C2] bg-[#F7F4EE] p-3.5">
                    <p className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#24221F]">
                      <Wrench className="h-3.5 w-3.5 text-[#A34B3D]" />
                      Tool Execution Log
                    </p>
                    <div className="mt-2 space-y-1.5">
                      {selectedDetail.tool_logs.map((log) => (
                        <div
                          key={log.id}
                          className="break-all font-mono text-[11px] text-[#24221F]"
                        >
                          {log.tool_name}({JSON.stringify(log.arguments)}) →{' '}
                          <span className={log.success ? 'text-[#24221F]' : 'text-[#A34B3D]'}>
                            {log.cancelled ? 'cancelled' : log.success ? 'success' : 'rejected'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                  {selectedDetail.transcripts.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-[6px] border border-[#DDD1C2] p-3 text-xs"
                    >
                      <div className="flex justify-between font-mono text-[10px] uppercase text-[#5E5C54]">
                        <span className="font-semibold text-[#24221F]">
                          {entry.speaker === 'aria' ? 'Your Ai Assistant' : entry.speaker}
                        </span>
                        <span className="tabular-nums">
                          {new Date(entry.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="mt-1 text-[#24221F] leading-relaxed">{entry.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Panel>
        </div>
      )}

      {/* Live Manager Escalations & History */}
      <Panel className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3 border-b border-[#DDD1C2] pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <PhoneForwarded className="h-4 w-4 text-[#A34B3D]" />
              <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                Live Manager Escalations & Handoff History
              </h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#5E5C54]">
              Live telephony status (Twilio:{' '}
              {health?.telephony?.configured ? 'Configured' : 'Not Configured'}). Dashboard alerts
              are separate from real outbound call outcomes.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {['All', 'Pending', 'Calling', 'Connected', 'Failed', 'Resolved'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setEscalationFilter(st)}
                className={`min-h-[32px] rounded-[4px] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  escalationFilter === st
                    ? 'border-[#24221F] bg-[#24221F] text-[#F1EDE5]'
                    : 'border-[#DDD1C2] bg-[#FFFFFF] text-[#24221F] hover:border-[#24221F]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {escalationError && <AlertBanner tone="error">{escalationError}</AlertBanner>}

        {!authenticated ? (
          <p className="text-xs text-[#5E5C54]">
            Sign in as an authorized manager to inspect live manager handoff requests and phone
            call outcomes.
          </p>
        ) : escalations.length === 0 ? (
          <p className="text-xs text-[#5E5C54]">No manager escalation requests recorded yet.</p>
        ) : (
          <div className="space-y-3">
            {escalations.map((esc) => (
              <div
                key={esc.id}
                className="flex flex-col gap-3 rounded-[6px] border border-[#DDD1C2] bg-[#F7F4EE] p-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge value={esc.status} />
                    <span className="truncate font-mono text-[11px] font-semibold text-[#24221F]">
                      {esc.call_session_id}
                    </span>
                    {esc.order_number && (
                      <Link
                        to={`/dashboard/orders?selected=${encodeURIComponent(esc.order_number)}`}
                        className="rounded-[4px] border border-[#DDD1C2] bg-[#FFFFFF] px-2 py-0.5 font-mono text-[10px] text-[#A34B3D] hover:underline"
                      >
                        {esc.order_number}
                      </Link>
                    )}
                    <span className="font-mono text-[10px] tabular-nums text-[#5E5C54]">
                      {new Date(esc.created_at).toLocaleString()}
                    </span>
                  </div>

                  <p className="font-medium text-[#24221F]">
                    {esc.customer_name || 'Unverified Customer'}
                    {esc.customer_phone ? ` • ${esc.customer_phone}` : ''}
                  </p>
                  <p className="text-[#24221F]/90 break-words">{esc.issue_summary}</p>
                  <p className="break-words font-mono text-[11px] text-[#5E5C54]">
                    Reason: {esc.escalation_reason} • Consent: {esc.customer_consent ? 'Yes' : 'No'}
                    {esc.call_outcome ? ` • Telephony: ${esc.call_outcome}` : ''}
                    {esc.telephony_call_sid ? ` (${esc.telephony_call_sid})` : ''}
                  </p>
                </div>

                {esc.status !== 'Resolved' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={resolvingId === esc.id}
                    onClick={() => void handleResolveEscalation(esc.id)}
                    className="shrink-0"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {resolvingId === esc.id ? 'Resolving...' : 'Mark Resolved'}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
