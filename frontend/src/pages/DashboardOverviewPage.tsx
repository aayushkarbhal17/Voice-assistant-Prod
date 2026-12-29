import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  PhoneCall,
  CheckCircle2,
  AlertTriangle,
  Sliders,
  RotateCcw,
  Radio,
  ArrowRight,
  Package,
} from 'lucide-react';
import { api } from '../api/client';
import type { DashboardMetrics, Order } from '../types/api';
import { MetricCard } from '../components/MetricCard';
import { StatusBadge } from '../components/StatusBadge';

export function DashboardOverviewPage() {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const [m, o] = await Promise.all([api.getDashboardMetrics(), api.listOrders()]);
      setMetrics(m);
      setOrders(o);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleResetDemo = async () => {
    setResetting(true);
    setBanner(null);
    setError(null);
    try {
      const res = await api.resetDemoData();
      setBanner(
        `Demo state reset: ${res.orders_seeded} Aura Skincare orders restored, ${res.calls_cleared} call records cleared.`,
      );
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reset demo data.');
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-zinc-800/70" />
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="h-28 animate-pulse rounded-xl bg-zinc-900" />
          <div className="h-28 animate-pulse rounded-xl bg-zinc-900" />
          <div className="h-28 animate-pulse rounded-xl bg-zinc-900" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            Support Operations Overview
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Real-time status for Aria voice support, order verification, and manager controls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleResetDemo}
            disabled={resetting}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#14141c] px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white disabled:opacity-50"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
            {resetting ? 'Resetting...' : 'Reset Demo Data'}
          </button>

          <Link
            to="/dashboard/settings"
            className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-violet-500"
          >
            <Sliders className="h-3.5 w-3.5" />
            Voice Settings
          </Link>
        </div>
      </div>

      {banner && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {banner}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* KPI Metrics (strictly from database, never fabricated) */}
      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard
          label="Total Calls"
          value={metrics?.total_calls ?? 0}
          sublabel={
            metrics?.has_real_calls
              ? `${metrics.active_calls} currently active`
              : 'Empty state • No calls recorded yet'
          }
          icon={PhoneCall}
          accent="violet"
        />
        <MetricCard
          label="Resolved Calls"
          value={metrics?.resolved_calls ?? 0}
          sublabel={
            metrics?.has_real_calls
              ? 'Closed without escalation'
              : 'Populates once real voice calls complete'
          }
          icon={CheckCircle2}
          accent="emerald"
        />
        <MetricCard
          label="Pending Handoffs"
          value={metrics?.pending_handoffs ?? 0}
          sublabel="Calls flagged for human follow-up"
          icon={AlertTriangle}
          accent="amber"
        />
      </div>

      {/* Agent Status + Quick Access & Recent Calls */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Agent Status */}
        <section className="lg:col-span-5 rounded-xl border border-zinc-800/90 bg-[#121218] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-100">Agent Status</h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                  metrics?.agent_active
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                }`}
              >
                <Radio className="h-3 w-3" />
                {metrics?.agent_active ? 'Agent Active' : 'Agent Paused'}
              </span>
            </div>

            <dl className="mt-5 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-zinc-800/70 pb-2.5">
                <dt className="text-zinc-400">Voice Provider Adapter</dt>
                <dd className="font-mono text-zinc-200">
                  {metrics?.voice_provider_name ?? 'unconfigured'}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-zinc-800/70 pb-2.5">
                <dt className="text-zinc-400">Real-Time Voice Stream</dt>
                <dd
                  className={
                    metrics?.voice_provider_configured ? 'text-emerald-300' : 'text-indigo-300'
                  }
                >
                  {metrics?.voice_provider_configured
                    ? 'Configured'
                    : 'Phase 1 Ready (Unconfigured)'}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-zinc-800/70 pb-2.5">
                <dt className="text-zinc-400">Seeded Brand Orders</dt>
                <dd className="font-medium text-zinc-200">{orders.length} orders in SQLite</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-zinc-400">Policy Engine</dt>
                <dd className="text-emerald-300">7 Aura rules enforced</dd>
              </div>
            </dl>
          </div>

          <div className="mt-6 flex flex-wrap gap-2.5">
            <Link
              to="/dashboard/settings"
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs font-medium text-violet-200 transition-colors hover:bg-violet-500/20"
            >
              Configure Voice & Prompts
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              to="/"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-[#171720] px-3 py-2 text-xs font-medium text-zinc-300 transition-colors hover:text-white"
            >
              Launch Call UI
            </Link>
          </div>
        </section>

        {/* Recent Calls */}
        <section className="lg:col-span-7 rounded-xl border border-zinc-800/90 bg-[#121218] p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-100">Recent Calls</h2>
            <Link
              to="/dashboard/calls"
              className="text-xs font-medium text-violet-400 hover:text-violet-300"
            >
              View all →
            </Link>
          </div>

          {!metrics || metrics.recent_calls.length === 0 ? (
            <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-[#0d0d12] px-6 py-10 text-center">
              <PhoneCall className="h-6 w-6 text-zinc-600" />
              <p className="mt-3 text-sm font-medium text-zinc-300">No calls recorded yet</p>
              <p className="mt-1 max-w-sm text-xs text-zinc-500">
                Operational metrics stay at zero until actual customer call sessions are started.
                Open the Customer Call UI to initialize a real session record.
              </p>
              <Link
                to="/"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#15151e] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-violet-500/40"
              >
                Open Customer Call UI
                <ArrowRight className="h-3.5 w-3.5 text-violet-400" />
              </Link>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-zinc-800/80">
              {metrics.recent_calls.map((call) => (
                <Link
                  key={call.id}
                  to={`/dashboard/calls/${call.id}`}
                  className="flex items-center justify-between gap-4 py-3 transition-colors hover:bg-zinc-900/40 px-2 rounded-lg"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-medium text-zinc-200">
                        {call.id}
                      </span>
                      {call.order_id && (
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                          {call.order_id}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {call.customer_name || 'Anonymous caller'} • {call.language}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <StatusBadge value={call.status} />
                    <span className="text-xs text-zinc-500">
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
      </div>

      {/* Seeded Orders Quick Preview */}
      <section className="rounded-xl border border-zinc-800/90 bg-[#121218] p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Seeded Aura Skincare Orders ({orders.length})
            </h2>
          </div>
          <Link
            to="/dashboard/orders"
            className="text-xs font-medium text-violet-400 hover:text-violet-300"
          >
            Inspect orders & policies →
          </Link>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {orders.map((order) => (
            <Link
              key={order.order_id}
              to={`/dashboard/orders?selected=${order.order_id}`}
              className="rounded-lg border border-zinc-800/80 bg-[#15151d] p-3.5 transition-colors hover:border-violet-500/35"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-violet-300">
                  {order.order_id}
                </span>
                <StatusBadge value={order.status} />
              </div>
              <p className="mt-2 text-sm font-medium text-zinc-100">{order.customer_name}</p>
              <p className="mt-0.5 truncate text-xs text-zinc-400">{order.product_name}</p>
              <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
                <span>₹{order.amount_inr.toLocaleString('en-IN')}</span>
                <span className="font-mono">PIN ••••{order.phone_last4}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
