import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  PhoneCall,
  CheckCircle2,
  UserCheck,
  Sliders,
  RotateCcw,
  ArrowRight,
  Clock,
  Package,
} from 'lucide-react';
import { api } from '../api/client';
import { useManagerAuth } from '../context/ManagerAuthContext';
import type { DashboardMetrics, OrderStats } from '../types/api';
import { MetricCard } from '../components/MetricCard';
import { StatusBadge } from '../components/StatusBadge';
import { useToast } from '../components/ToastProvider';
import {
  AlertBanner,
  Button,
  EmptyState,
  PageHeader,
  Panel,
} from '../components/ui';

export function DashboardOverviewPage() {
  const { authenticated } = useManagerAuth();
  const { showToast } = useToast();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [orderStats, setOrderStats] = useState<OrderStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    setError(null);
    try {
      const [m, stats] = await Promise.all([
        api.getDashboardMetrics(),
        authenticated ? api.getManagerOrderStats().catch(() => null) : Promise.resolve(null),
      ]);
      setMetrics(m);
      setOrderStats(stats);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    void loadMetrics();
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadMetrics();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadMetrics();
      }
    }, 10000);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.clearInterval(timer);
    };
  }, [loadMetrics]);

  const handleResetDemo = async () => {
    setResetting(true);
    setError(null);
    try {
      const res = await api.resetDemoData();
      showToast(
        `Demo state reset: ${res.orders_seeded} Aura orders restored, ${res.calls_cleared} call records cleared.`,
      );
      await loadMetrics();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to reset demo data.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-20 animate-pulse rounded-[6px] border border-[#DDD1C2] bg-[#FFFFFF]" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-[6px] border border-[#DDD1C2] bg-[#FFFFFF]"
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Aura Skincare Operations"
        title="Support Overview"
        description="Live call metrics, order fulfilment totals, customer intents, and human escalations sourced directly from the backend database."
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={handleResetDemo}
              disabled={resetting}
            >
              <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
              {resetting ? 'Resetting...' : 'Reset Demo Data'}
            </Button>

            <Link
              to="/dashboard/voice-studio"
              className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-[4px] border border-[#24221F] bg-[#24221F] px-4 py-2 text-xs font-medium text-[#F1EDE5] transition-colors hover:border-[#A34B3D] hover:bg-[#A34B3D]"
            >
              <Sliders className="h-3.5 w-3.5" />
              Open Voice Studio
            </Link>
          </>
        }
      />

      {error && (
        <AlertBanner tone="error" onDismiss={() => setError(null)}>
          {error}
        </AlertBanner>
      )}

      {/* Primary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Total Calls"
          value={metrics?.total_calls ?? 0}
          sublabel={
            metrics?.has_real_calls
              ? `${metrics.active_calls} currently active`
              : 'No recorded calls yet'
          }
          icon={PhoneCall}
        />
        <MetricCard
          label="Resolved Calls"
          value={metrics?.resolved_calls ?? 0}
          sublabel="Completed without escalation"
          icon={CheckCircle2}
        />
        <MetricCard
          label="Human Handoffs"
          value={metrics?.pending_handoffs ?? 0}
          sublabel="Escalated to specialist"
          icon={UserCheck}
          highlight={(metrics?.pending_handoffs ?? 0) > 0}
        />
        <MetricCard
          label="Avg Response Latency"
          value={
            metrics?.avg_response_latency_ms !== null &&
            metrics?.avg_response_latency_ms !== undefined
              ? `${Math.round(metrics.avg_response_latency_ms)} ms`
              : '—'
          }
          sublabel="Measured first-audio latency"
          icon={Clock}
        />
      </div>

      {/* Live Supabase Order Summary */}
      {orderStats && (
        <Panel className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD1C2] pb-3.5">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-[#A34B3D]" />
              <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                Live Order Fulfilment (Supabase)
              </h2>
            </div>
            <Link
              to="/dashboard/orders"
              className="font-mono text-xs text-[#A34B3D] hover:underline"
            >
              Manage Orders →
            </Link>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 text-xs">
            {[
              { label: 'Total Orders', value: orderStats.total_orders, accent: false },
              {
                label: 'Pending',
                value: orderStats.pending_orders + orderStats.confirmed_orders,
                accent: false,
              },
              { label: 'Processing', value: orderStats.processing_orders, accent: false },
              {
                label: 'In Transit',
                value: orderStats.shipped_orders + orderStats.out_for_delivery_orders,
                accent: false,
              },
              { label: 'Delivered', value: orderStats.delivered_orders, accent: false },
              { label: 'Cancelled', value: orderStats.cancelled_orders, accent: true },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-[4px] border border-[#DDD1C2] bg-[#F7F4EE] p-3"
              >
                <p
                  className={`font-mono text-[10px] uppercase tracking-wider ${
                    item.accent ? 'text-[#A34B3D]' : 'text-[#5E5C54]'
                  }`}
                >
                  {item.label}
                </p>
                <p
                  className={`mt-1.5 font-serif text-2xl font-semibold tabular-nums ${
                    item.accent ? 'text-[#A34B3D]' : 'text-[#24221F]'
                  }`}
                >
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {/* Main Grid: Recent Activity + Intents + Follow-up */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Panel className="lg:col-span-7 p-5 sm:p-6">
          <div className="flex items-center justify-between border-b border-[#DDD1C2] pb-3.5">
            <h2 className="font-serif text-xl font-semibold text-[#24221F]">
              Recent Call Activity
            </h2>
            <Link
              to="/dashboard/calls"
              className="font-mono text-xs text-[#A34B3D] hover:underline"
            >
              All calls →
            </Link>
          </div>

          {!metrics || metrics.recent_calls.length === 0 ? (
            <div className="mt-5">
              <EmptyState
                title="No call records yet"
                description="All metrics reflect real database rows. Start a call from the Customer Call Desk to verify live session tracking."
                action={
                  <Link
                    to="/"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] border border-[#24221F] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#24221F] transition-colors hover:bg-[#24221F] hover:text-[#F1EDE5]"
                  >
                    Open Customer Call Desk
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                }
              />
            </div>
          ) : (
            <div className="mt-3 divide-y divide-[#DDD1C2]/70">
              {metrics.recent_calls.map((call) => (
                <Link
                  key={call.id}
                  to={`/dashboard/calls/${call.id}`}
                  className="flex flex-col gap-2 rounded-[4px] px-2 py-3.5 transition-colors hover:bg-[#F7F4EE] sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#24221F]">
                        {call.id}
                      </span>
                      {call.order_id && (
                        <span className="rounded-[4px] border border-[#DDD1C2] bg-[#F7F4EE] px-1.5 py-0.5 font-mono text-[10px] text-[#24221F]">
                          {call.order_id}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[#5E5C54]">
                      {call.customer_name || 'Anonymous caller'} •{' '}
                      {call.customer_intent?.replace(/_/g, ' ') || 'unclassified'} • {call.language}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-3 sm:shrink-0 sm:justify-end">
                    <StatusBadge value={call.status} />
                    <span className="font-mono text-[11px] tabular-nums text-[#5E5C54]">
                      {new Date(call.started_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Panel>

        <div className="lg:col-span-5 space-y-6">
          <Panel className="p-5 sm:p-6">
            <h2 className="border-b border-[#DDD1C2] pb-3.5 font-serif text-xl font-semibold text-[#24221F]">
              Most Common Intents
            </h2>
            {!metrics || metrics.common_intents.length === 0 ? (
              <p className="mt-4 text-xs text-[#5E5C54]">
                Intent distribution will appear once calls are completed.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {metrics.common_intents.map((item) => (
                  <div
                    key={item.intent}
                    className="flex items-center justify-between border-b border-[#DDD1C2]/60 pb-2 text-xs last:border-b-0 last:pb-0"
                  >
                    <span className="capitalize text-[#24221F]">
                      {item.intent.replace(/_/g, ' ')}
                    </span>
                    <span className="font-mono font-semibold text-[#A34B3D] tabular-nums">
                      {item.count}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel className="p-5 sm:p-6">
            <h2 className="border-b border-[#DDD1C2] pb-3.5 font-serif text-xl font-semibold text-[#24221F]">
              Calls Requiring Follow-Up
            </h2>
            {!metrics || metrics.followup_calls.length === 0 ? (
              <p className="mt-4 text-xs text-[#5E5C54]">
                No pending human handoffs or escalated calls.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {metrics.followup_calls.map((call) => (
                  <Link
                    key={call.id}
                    to={`/dashboard/calls/${call.id}`}
                    className="block rounded-[4px] border border-[#A34B3D]/40 bg-[#F7F4EE] p-3 transition-colors hover:border-[#A34B3D]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#24221F]">
                        {call.id}
                      </span>
                      <StatusBadge value={call.status} />
                    </div>
                    <p className="mt-1 text-xs text-[#24221F]">
                      {call.handoff_details?.customer_name || call.customer_name || 'Customer'} •{' '}
                      Order: {call.handoff_details?.verified_order || call.order_id || 'Unverified'}
                    </p>
                    <p className="mt-0.5 text-xs text-[#5E5C54]">
                      {call.handoff_reason || 'Escalated for human review'}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
