import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Package,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { MetricCard } from '../components/MetricCard';
import { OrderCreateModal } from '../components/OrderCreateModal';
import { OrderManagerDetail } from '../components/OrderManagerDetail';
import { StatusBadge } from '../components/StatusBadge';
import { useManagerAuth } from '../context/ManagerAuthContext';
import { supabase } from '../lib/supabaseClient';
import type { Order, OrderDetailResponse, OrderStats } from '../types/api';

const ORDER_STATUS_FILTERS = [
  'All',
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
];

const PAYMENT_STATUS_FILTERS = ['All', 'Pending', 'Paid', 'Failed', 'Refunded'];

function computeStatsFromList(orders: Order[]): OrderStats {
  const counts = {
    Pending: 0,
    Confirmed: 0,
    Processing: 0,
    Shipped: 0,
    'Out for Delivery': 0,
    Delivered: 0,
    Cancelled: 0,
  };
  for (const o of orders) {
    const st = (o.order_status || o.status) as keyof typeof counts;
    if (st in counts) counts[st] += 1;
  }
  return {
    total_orders: orders.length,
    pending_orders: counts.Pending,
    confirmed_orders: counts.Confirmed,
    processing_orders: counts.Processing,
    shipped_orders: counts.Shipped,
    out_for_delivery_orders: counts['Out for Delivery'],
    delivered_orders: counts.Delivered,
    cancelled_orders: counts.Cancelled,
  };
}

export function OrdersPage() {
  const { authenticated, accessToken, supabaseConfigured } = useManagerAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [orders, setOrders] = useState<Order[]>([]);
  const [stats, setStats] = useState<OrderStats | null>(null);
  const [statusFilter, setStatusFilter] = useState('All');
  const [paymentFilter, setPaymentFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [selectedDetail, setSelectedDetail] = useState<OrderDetailResponse | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [realtimeActive, setRealtimeActive] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedId = searchParams.get('selected');

  const fetchOrdersAndStats = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      try {
        if (authenticated) {
          const [rows, statsData] = await Promise.all([
            api.listManagerOrders({
              order_status: statusFilter,
              payment_status: paymentFilter,
              search,
            }),
            api.getManagerOrderStats(),
          ]);
          setOrders(rows);
          setStats(statsData);
        } else {
          const rows = await api.listOrders({ status: statusFilter, search });
          const filtered =
            paymentFilter === 'All'
              ? rows
              : rows.filter((o) => o.payment_status === paymentFilter);
          setOrders(filtered);
          setStats(computeStatsFromList(rows));
        }
        setLastSyncedAt(new Date());
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to load orders.');
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [authenticated, statusFilter, paymentFilter, search],
  );

  const fetchSelectedDetail = useCallback(
    async (orderRef: string | null, silent = false) => {
      if (!orderRef) {
        setSelectedDetail(null);
        return;
      }
      if (!silent) {
        setDetailLoading(true);
      }
      try {
        const detail = authenticated
          ? await api.getManagerOrderDetail(orderRef)
          : await api.getOrderDetail(orderRef);
        setSelectedDetail(detail);
      } catch (err: unknown) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Failed to load order details.');
        }
      } finally {
        if (!silent) {
          setDetailLoading(false);
        }
      }
    },
    [authenticated],
  );

  useEffect(() => {
    void fetchOrdersAndStats(false);
  }, [fetchOrdersAndStats]);

  useEffect(() => {
    void fetchSelectedDetail(selectedId, false);
  }, [selectedId, fetchSelectedDetail]);

  // Refetch on tab focus / visibility return so voice-created or cancelled orders show immediately
  useEffect(() => {
    const syncNow = () => {
      if (document.visibilityState === 'visible') {
        void fetchOrdersAndStats(true);
        if (selectedId) {
          void fetchSelectedDetail(selectedId, true);
        }
      }
    };
    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', syncNow);
    return () => {
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', syncNow);
    };
  }, [selectedId, fetchOrdersAndStats, fetchSelectedDetail]);

  // Live Supabase Realtime synchronization across orders + audit_logs
  useEffect(() => {
    const sb = supabase;
    if (!sb || !authenticated || !accessToken) {
      setRealtimeActive(false);
      return;
    }

    const syncAll = () => {
      void fetchOrdersAndStats(true);
      if (selectedId) {
        void fetchSelectedDetail(selectedId, true);
      }
    };

    const channel = sb
      .channel(`manager-orders-sync-${accessToken.slice(-8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, syncAll)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_logs' }, syncAll)
      .subscribe((status) => {
        setRealtimeActive(status === 'SUBSCRIBED');
      });

    return () => {
      setRealtimeActive(false);
      void sb.removeChannel(channel);
    };
  }, [authenticated, accessToken, selectedId, fetchOrdersAndStats, fetchSelectedDetail]);

  // Reliable polling fallback when Realtime WS is unavailable, plus periodic consistency sync
  useEffect(() => {
    const intervalMs = realtimeActive ? 15000 : 5000;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void fetchOrdersAndStats(true);
      if (selectedId) {
        void fetchSelectedDetail(selectedId, true);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [realtimeActive, selectedId, fetchOrdersAndStats, fetchSelectedDetail]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[#D7C7B5] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#A34B3D]">
            Aura Skincare Fulfilment
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-[#24221F]">
            Manager Order Console
          </h1>
          <p className="mt-1 text-sm text-[#9A9A8A]">
            Create, verify, track, edit, and audit orders synchronized with Aria&apos;s live voice
            tools.
            {lastSyncedAt && (
              <span className="ml-2 font-mono text-[10px] text-[#9A9A8A]">
                • Synced {lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {realtimeActive ? (
            <span className="inline-flex items-center gap-1.5 border border-[#24221F]/30 bg-[#FFFFFF] px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[#24221F]">
              <Radio className="h-3 w-3 text-[#A34B3D]" />
              Realtime Sync
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 border border-[#D7C7B5] bg-[#FFFFFF] px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
              Auto-Sync (5s)
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              void fetchOrdersAndStats(false);
              if (selectedId) void fetchSelectedDetail(selectedId, true);
            }}
            className="inline-flex items-center gap-1.5 border border-[#D7C7B5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#24221F] hover:border-[#24221F]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            disabled={!authenticated}
            onClick={() => setShowCreateForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 bg-[#24221F] px-4 py-2 text-xs font-medium text-[#F1EDE5] hover:bg-[#A34B3D] disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            Create Order
          </button>
        </div>
      </div>

      {!supabaseConfigured && (
        <div className="border border-[#D7C7B5] bg-[#FFFFFF] px-4 py-3 text-xs text-[#24221F]">
          <span className="font-mono font-semibold uppercase text-[#A34B3D]">
            Supabase Env Pending:{' '}
          </span>
          Set <code>VITE_SUPABASE_URL</code>, <code>VITE_SUPABASE_ANON_KEY</code>,{' '}
          <code>SUPABASE_URL</code>, and <code>SUPABASE_SERVICE_ROLE_KEY</code> in <code>.env</code>{' '}
          to enable Supabase PostgreSQL persistence, Manager Auth, and Realtime sync.
        </div>
      )}

      {/* A. Order Overview KPIs */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <MetricCard
          label="Total Orders"
          value={stats?.total_orders ?? 0}
          sublabel="All persisted records"
          icon={Package}
        />
        <MetricCard
          label="Pending"
          value={(stats?.pending_orders ?? 0) + (stats?.confirmed_orders ?? 0)}
          sublabel={
            stats?.confirmed_orders ? `${stats.confirmed_orders} confirmed` : 'Awaiting processing'
          }
          icon={Clock}
        />
        <MetricCard
          label="Processing"
          value={stats?.processing_orders ?? 0}
          sublabel="Fulfillment packing"
          icon={RefreshCw}
        />
        <MetricCard
          label="Shipped"
          value={(stats?.shipped_orders ?? 0) + (stats?.out_for_delivery_orders ?? 0)}
          sublabel={
            stats?.out_for_delivery_orders
              ? `${stats.out_for_delivery_orders} out for delivery`
              : 'In transit'
          }
          icon={Truck}
        />
        <MetricCard
          label="Delivered"
          value={stats?.delivered_orders ?? 0}
          sublabel="Completed deliveries"
          icon={CheckCircle2}
        />
        <MetricCard
          label="Cancelled"
          value={stats?.cancelled_orders ?? 0}
          sublabel="Voided pre-dispatch"
          icon={XCircle}
          highlight={(stats?.cancelled_orders ?? 0) > 0}
        />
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

      {/* B. Create Order Form */}
      {showCreateForm && (
        <OrderCreateModal
          disabled={!authenticated}
          onClose={() => setShowCreateForm(false)}
          onCreated={(created) => {
            setShowCreateForm(false);
            setBanner(`Order ${created.order.order_id} created and saved.`);
            setSearchParams({ selected: created.order.order_id });
            setSelectedDetail(created);
            void fetchOrdersAndStats();
          }}
        />
      )}

      {/* C. Search & Dual Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {ORDER_STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`border px-3 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === st
                  ? 'border-[#24221F] bg-[#24221F] text-[#F1EDE5]'
                  : 'border-[#D7C7B5] bg-[#FFFFFF] text-[#24221F] hover:border-[#24221F]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by payment status"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="border border-[#D7C7B5] bg-[#FFFFFF] px-3 py-2 text-xs text-[#24221F] outline-none focus:border-[#24221F]"
          >
            {PAYMENT_STATUS_FILTERS.map((pf) => (
              <option key={pf} value={pf}>
                Payment: {pf}
              </option>
            ))}
          </select>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#9A9A8A]" />
            <input
              type="text"
              placeholder="Search order #, name, phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full border border-[#D7C7B5] bg-[#FFFFFF] py-2 pl-8 pr-3 text-xs text-[#24221F] placeholder:text-[#9A9A8A] outline-none focus:border-[#24221F]"
            />
          </div>
        </div>
      </div>

      {/* C & D: Orders Table + Order Details / Audit Log Inspector */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 border border-[#D7C7B5] bg-[#FFFFFF] overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#9A9A8A]">Loading orders...</div>
          ) : orders.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#9A9A8A]">
              No orders match the current filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#D7C7B5] bg-[#F1EDE5] font-mono text-[10px] uppercase tracking-wider text-[#24221F]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Order</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Products</th>
                    <th className="px-4 py-3 font-medium">Amount</th>
                    <th className="px-4 py-3 font-medium">Payment</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D7C7B5]/70">
                  {orders.map((order) => {
                    const isSelected = selectedId === order.order_id;
                    return (
                      <tr
                        key={order.order_id}
                        onClick={() => setSearchParams({ selected: order.order_id })}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#F1EDE5]' : 'hover:bg-[#F1EDE5]/40'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <span className="font-mono font-semibold text-[#A34B3D]">
                            {order.order_id}
                          </span>
                          <div className="mt-0.5 font-mono text-[10px] text-[#9A9A8A]">
                            PIN {order.phone_last4}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#24221F]">
                          <div>{order.customer_name}</div>
                          <div className="font-mono text-[10px] text-[#9A9A8A]">
                            {order.customer_phone}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#24221F]/80">{order.product_name}</td>
                        <td className="px-4 py-3 font-mono font-medium text-[#24221F]">
                          ₹{(order.total_amount || order.amount_inr).toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge value={order.payment_status} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge value={order.order_status || order.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <aside className="lg:col-span-5">
          <OrderManagerDetail
            detail={selectedDetail}
            loading={detailLoading}
            canManage={authenticated}
            onUpdated={(updatedDetail, message) => {
              setSelectedDetail(updatedDetail);
              setBanner(message);
              setError(null);
              void fetchOrdersAndStats();
            }}
            onError={(msg) => setError(msg)}
          />
        </aside>
      </div>
    </div>
  );
}
