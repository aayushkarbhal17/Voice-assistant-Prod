import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Radio, RefreshCw, ArrowRight, Wrench } from 'lucide-react';
import { api } from '../api/client';
import type { CallDetail, CallRecord, HealthResponse } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';

export function LiveAgentPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [activeCalls, setActiveCalls] = useState<CallRecord[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<CallDetail | null>(null);
  const [loading, setLoading] = useState(true);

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
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, 4000);
    return () => window.clearInterval(id);
  }, [refresh]);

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
                          {entry.speaker === 'aria' ? 'Sam' : entry.speaker}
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
    </div>
  );
}
