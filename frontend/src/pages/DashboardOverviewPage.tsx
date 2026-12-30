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

export function DashboardOverviewPage() {
  const { authenticated } = useManagerAuth();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [orderStats, setOrderStats] = useState<OrderStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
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
    setBanner(null);
    setError(null);
    try {
      const res = await api.resetDemoData();
      setBanner(
        `Demo state reset: ${res.orders_seeded} Aura Skincare orders restored, ${res.calls_cleared} call records cleared.`,
      );
      await loadMetrics();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reset demo data.');
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-[#9A9A8A]">Loading operations overview...</p>;
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[#D7C7B5] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#A34B3D]">
            Aura Skincare Operations
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold tracking-tight text-[#24221F]">
            Support Overview
          </h1>
          <p className="mt-1 text-sm text-[#9A9A8A]">
            Live call metrics, customer intents, and human escalations sourced directly from SQLite.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleResetDemo}
            disabled={resetting}
            className="inline-flex items-center gap-2 border border-[#D7C7B5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#24221F] transition-colors hover:border-[#24221F] disabled:opacity-50"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
            {resetting ? 'Resetting...' : 'Reset Demo Data'}
          </button>

          <Link
            to="/dashboard/voice-studio"
            className="inline-flex items-center gap-2 bg-[#24221F] px-4 py-2 text-xs font-medium text-[#F1EDE5] transition-colors hover:bg-[#A34B3D]"
          >
            <Sliders className="h-3.5 w-3.5" />
            Open Voice Studio
          </Link>
        </div>
      </div>

      {banner && (
        <div className="border border-[#24221F] bg-[#FFFFFF] px-4 py-3 text-xs text-[#24221F]">
          {banner}
        </div>
      )}

      {error && (
        <div className="border border-[#A34B3D] bg-[#A34B3D]/10 px-4 py-3 text-xs text-[#A34B3D]">
          {error}
        </div>
      )}

      {/* Primary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
        <section className="border border-[#D7C7B5] bg-[#FFFFFF] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D7C7B5] pb-3">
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
            <div className="border border-[#D7C7B5] bg-[#F1EDE5]/40 p-3">
              <p className="font-mono text-[10px] uppercase text-[#9A9A8A]">Total Orders</p>
              <p className="mt-1 font-serif text-2xl font-semibold text-[#24221F]">
                {orderStats.total_orders}
              </p>
            </div>
            <div className="border border-[#D7C7B5] bg-[#F1EDE5]/40 p-3">
              <p className="font-mono text-[10px] uppercase text-[#9A9A8A]">Pending / Confirmed</p>
              <p className="mt-1 font-serif text-2xl font-semibold text-[#24221F]">
                {orderStats.pending_orders + orderStats.confirmed_orders}
              </p>
            </div>
            <div className="border border-[#D7C7B5] bg-[#F1EDE5]/40 p-3">
              <p className="font-mono text-[10px] uppercase text-[#9A9A8A]">Processing</p>
              <p className="mt-1 font-serif text-2xl font-semibold text-[#24221F]">
                {orderStats.processing_orders}
              </p>
            </div>
            <div className="border border-[#D7C7B5] bg-[#F1EDE5]/40 p-3">
              <p className="font-mono text-[10px] uppercase text-[#9A9A8A]">In Transit</p>
              <p className="mt-1 font-serif text-2xl font-semibold text-[#24221F]">
                {orderStats.shipped_orders + orderStats.out_for_delivery_orders}
              </p>
            </div>
            <div className="border border-[#D7C7B5] bg-[#F1EDE5]/40 p-3">
              <p className="font-mono text-[10px] uppercase text-[#9A9A8A]">Delivered</p>
              <p className="mt-1 font-serif text-2xl font-semibold text-[#24221F]">
                {orderStats.delivered_orders}
              </p>
            </div>
            <div className="border border-[#D7C7B5] bg-[#F1EDE5]/40 p-3">
              <p className="font-mono text-[10px] uppercase text-[#A34B3D]">Cancelled</p>
              <p className="mt-1 font-serif text-2xl font-semibold text-[#A34B3D]">
                {orderStats.cancelled_orders}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Main Grid: Recent Activity + Intents + Follow-up */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Recent Call Activity */}
        <section className="lg:col-span-7 border border-[#D7C7B5] bg-[#FFFFFF] p-6">
          <div className="flex items-center justify-between border-b border-[#D7C7B5] pb-3">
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
            <div className="mt-5 border border-dashed border-[#D7C7B5] bg-[#F1EDE5]/50 p-8 text-center">
              <p className="text-sm font-medium text-[#24221F]">No call records in SQLite</p>
              <p className="mx-auto mt-1 max-w-sm text-xs text-[#9A9A8A]">
                All metrics reflect real database rows. Start a call from the Customer Call Desk to
                verify live session tracking.
              </p>
              <Link
                to="/"
                className="mt-4 inline-flex items-center gap-1.5 border border-[#24221F] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#24221F] hover:bg-[#24221F] hover:text-[#F1EDE5]"
              >
                Open Customer Call Desk
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : (
            <div className="mt-3 divide-y divide-[#D7C7B5]/70">
              {metrics.recent_calls.map((call) => (
                <Link
                  key={call.id}
                  to={`/dashboard/calls/${call.id}`}
                  className="flex items-center justify-between gap-4 py-3.5 hover:bg-[#F1EDE5]/40 px-2 transition-colors"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-medium text-[#24221F]">
                        {call.id}
                      </span>
                      {call.order_id && (
                        <span className="border border-[#D7C7B5] bg-[#F1EDE5] px-1.5 py-0.5 font-mono text-[10px] text-[#24221F]">
                          {call.order_id}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[#9A9A8A]">
                      {call.customer_name || 'Anonymous caller'} •{' '}
                      {call.customer_intent?.replace(/_/g, ' ') || 'unclassified'} • {call.language}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <StatusBadge value={call.status} />
                    <span className="font-mono text-[11px] text-[#9A9A8A]">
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
        </section>

        {/* Right Column: Common Intents & Follow-Up Queue */}
        <div className="lg:col-span-5 space-y-6">
          <section className="border border-[#D7C7B5] bg-[#FFFFFF] p-6">
            <h2 className="font-serif text-xl font-semibold text-[#24221F] border-b border-[#D7C7B5] pb-3">
              Most Common Intents
            </h2>
            {!metrics || metrics.common_intents.length === 0 ? (
              <p className="mt-4 text-xs text-[#9A9A8A]">
                Intent distribution will appear once calls are completed.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {metrics.common_intents.map((item) => (
                  <div
                    key={item.intent}
                    className="flex items-center justify-between border-b border-[#D7C7B5]/50 pb-2 text-xs"
                  >
                    <span className="capitalize text-[#24221F]">
                      {item.intent.replace(/_/g, ' ')}
                    </span>
                    <span className="font-mono font-medium text-[#A34B3D]">{item.count}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="border border-[#D7C7B5] bg-[#FFFFFF] p-6">
            <h2 className="font-serif text-xl font-semibold text-[#24221F] border-b border-[#D7C7B5] pb-3">
              Calls Requiring Follow-Up
            </h2>
            {!metrics || metrics.followup_calls.length === 0 ? (
              <p className="mt-4 text-xs text-[#9A9A8A]">
                No pending human handoffs or escalated calls.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {metrics.followup_calls.map((call) => (
                  <Link
                    key={call.id}
                    to={`/dashboard/calls/${call.id}`}
                    className="block border border-[#A34B3D]/40 bg-[#F1EDE5]/50 p-3 hover:border-[#A34B3D]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-medium text-[#24221F]">
                        {call.id}
                      </span>
                      <StatusBadge value={call.status} />
                    </div>
                    <p className="mt-1 text-xs text-[#24221F]">
                      {call.handoff_details?.customer_name || call.customer_name || 'Customer'} •{' '}
                      Order: {call.handoff_details?.verified_order || call.order_id || 'Unverified'}
                    </p>
                    <p className="mt-0.5 text-xs text-[#9A9A8A]">
                      {call.handoff_reason || 'Escalated for human review'}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
