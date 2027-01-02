import { useCallback, useEffect, useRef, useState } from 'react';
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
import { useToast } from '../components/ToastProvider';
import {
  AlertBanner,
  Button,
  EmptyState,
  INPUT_CLASS,
  Panel,
  SELECT_CLASS,
} from '../components/ui';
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
  const { showToast } = useToast();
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
  const [error, setError] = useState<string | null>(null);

  const detailRef = useRef<HTMLDivElement | null>(null);
  const selectedId = searchParams.get('selected');

  const fetchOrdersAndStats = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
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
        if (!silent) setLoading(false);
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
      if (!silent) setDetailLoading(true);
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
        if (!silent) setDetailLoading(false);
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

  const handleSelectOrder = (orderId: string) => {
    setSearchParams({ selected: orderId });
    if (window.innerWidth < 1024) {
      window.setTimeout(() => {
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-[#DDD1C2] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#A34B3D]">
            Aura Skincare Fulfilment
          </p>
          <h1 className="mt-1 font-serif text-2xl font-semibold tracking-tight text-[#24221F] sm:text-3xl">
            Manager Order Console
          </h1>
          <p className="mt-1.5 text-sm text-[#5E5C54]">
            Create, verify, track, edit, and audit orders synchronized with Your Ai Assistant&apos;s live voice
            tools.
            {lastSyncedAt && (
              <span className="ml-2 font-mono text-[11px] tabular-nums text-[#76736A]">
                • Synced{' '}
                {lastSyncedAt.toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
          {realtimeActive ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-[#24221F]">
              <Radio className="h-3 w-3 text-[#A34B3D]" />
              Realtime
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-[#76736A]">
              Auto-Sync 5s
            </span>
          )}
          <Button
            variant="secondary"
            size="md"
            onClick={() => {
              void fetchOrdersAndStats(false);
              if (selectedId) void fetchSelectedDetail(selectedId, true);
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={!authenticated}
            onClick={() => setShowCreateForm(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            Create Order
          </Button>
        </div>
      </header>

      {!supabaseConfigured && (
        <AlertBanner tone="warning">
          <span className="font-mono font-semibold uppercase text-[#A34B3D]">
            Supabase Env Pending:{' '}
          </span>
          Set <code>VITE_SUPABASE_URL</code>, <code>VITE_SUPABASE_ANON_KEY</code>,{' '}
          <code>SUPABASE_URL</code>, and <code>SUPABASE_SERVICE_ROLE_KEY</code> in <code>.env</code>{' '}
          to enable Supabase PostgreSQL persistence, Manager Auth, and Realtime sync.
        </AlertBanner>
      )}

      {/* A. Order Overview KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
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

      {error && (
        <AlertBanner tone="error" onDismiss={() => setError(null)}>
          {error}
        </AlertBanner>
      )}

      {/* B. Create Order Modal */}
      {showCreateForm && (
        <OrderCreateModal
          disabled={!authenticated}
          onClose={() => setShowCreateForm(false)}
          onCreated={(created) => {
            setShowCreateForm(false);
            showToast(`Order ${created.order.order_id} created and saved.`);
            setSearchParams({ selected: created.order.order_id });
            setSelectedDetail(created);
            void fetchOrdersAndStats(true);
          }}
        />
      )}

      {/* C. Search & Dual Filters */}
      <Panel className="p-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#76736A]" />
              <input
                type="text"
                placeholder="Search order #, customer name, or phone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`${INPUT_CLASS} pl-8`}
              />
            </div>

            <select
              aria-label="Filter by payment status"
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              className={`${SELECT_CLASS} sm:w-48`}
            >
              {PAYMENT_STATUS_FILTERS.map((pf) => (
                <option key={pf} value={pf}>
                  Payment: {pf}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5 border-t border-[#DDD1C2]/70 pt-3">
            {ORDER_STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[32px] rounded-[4px] border px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
                  statusFilter === st
                    ? 'border-[#24221F] bg-[#24221F] text-[#F1EDE5]'
                    : 'border-[#DDD1C2] bg-[#FFFFFF] text-[#24221F] hover:border-[#24221F]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      </Panel>

      {/* C & D: Orders List/Table + Order Details / Audit Log Inspector */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-7 min-w-0">
          {loading ? (
            <Panel className="p-8 text-center text-sm text-[#5E5C54]">Loading orders...</Panel>
          ) : orders.length === 0 ? (
            <EmptyState
              icon={<Package className="h-7 w-7" />}
              title="No matching orders"
              description="No orders match the current status, payment, or search filter."
            />
          ) : (
            <>
              {/* Mobile Card View (< md) */}
              <div className="space-y-3 md:hidden">
                {orders.map((order) => {
                  const isSelected = selectedId === order.order_id;
                  const statusLabel = order.order_status || order.status;
                  return (
                    <button
                      key={order.order_id}
                      type="button"
                      onClick={() => handleSelectOrder(order.order_id)}
                      className={`w-full rounded-[6px] border p-4 text-left shadow-[0_1px_2px_rgba(36,34,31,0.04)] transition-colors ${
                        isSelected
                          ? 'border-[#A34B3D] bg-[#F7F4EE]'
                          : 'border-[#DDD1C2] bg-[#FFFFFF] hover:border-[#24221F]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono text-xs font-semibold text-[#A34B3D]">
                            {order.order_id}
                          </span>
                          <p className="mt-0.5 truncate text-sm font-medium text-[#24221F]">
                            {order.customer_name}
                          </p>
                        </div>
                        <StatusBadge value={statusLabel} />
                      </div>

                      <p className="mt-2 line-clamp-2 text-xs text-[#5E5C54]">
                        {order.product_name}
                      </p>

                      <div className="mt-3 flex items-center justify-between border-t border-[#DDD1C2]/70 pt-2.5 text-xs">
                        <span className="font-mono text-[11px] text-[#5E5C54]">
                          {order.customer_phone || `PIN ${order.phone_last4}`}
                        </span>
                        <div className="flex items-center gap-2">
                          <StatusBadge value={order.payment_status} />
                          <span className="font-mono font-semibold text-[#24221F] tabular-nums">
                            ₹{(order.total_amount || order.amount_inr).toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Desktop Table View (md+) */}
              <Panel className="hidden overflow-hidden md:block">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#DDD1C2] bg-[#F7F4EE] font-mono text-[10px] font-medium uppercase tracking-wider text-[#24221F]">
                      <tr>
                        <th className="px-4 py-3">Order</th>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3">Products</th>
                        <th className="px-4 py-3">Amount</th>
                        <th className="px-4 py-3">Payment</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DDD1C2]/70">
                      {orders.map((order) => {
                        const isSelected = selectedId === order.order_id;
                        return (
                          <tr
                            key={order.order_id}
                            onClick={() => handleSelectOrder(order.order_id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-[#F7F4EE]' : 'hover:bg-[#F7F4EE]/50'
                            }`}
                          >
                            <td className="whitespace-nowrap px-4 py-3 align-top">
                              <span className="font-mono font-semibold text-[#A34B3D]">
                                {order.order_id}
                              </span>
                              <div className="mt-0.5 font-mono text-[10px] text-[#76736A]">
                                PIN {order.phone_last4}
                              </div>
                            </td>
                            <td className="max-w-[170px] px-4 py-3 align-top text-[#24221F]">
                              <div className="truncate font-medium">{order.customer_name}</div>
                              <div className="truncate font-mono text-[10px] text-[#5E5C54]">
                                {order.customer_phone}
                              </div>
                            </td>
                            <td className="max-w-[200px] px-4 py-3 align-top text-[#24221F]/85">
                              <div className="line-clamp-2">{order.product_name}</div>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 align-top font-mono font-medium text-[#24221F] tabular-nums">
                              ₹{(order.total_amount || order.amount_inr).toLocaleString('en-IN')}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 align-top">
                              <StatusBadge value={order.payment_status} />
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 align-top">
                              <StatusBadge value={order.order_status || order.status} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </>
          )}
        </div>

        <aside ref={detailRef} className="lg:col-span-5 lg:sticky lg:top-6 min-w-0">
          <OrderManagerDetail
            detail={selectedDetail}
            loading={detailLoading}
            canManage={authenticated}
            onClose={() => setSearchParams({})}
            onUpdated={(updatedDetail, message) => {
              setSelectedDetail(updatedDetail);
              showToast(message);
              setError(null);
              void fetchOrdersAndStats(true);
            }}
            onError={(msg) => {
              setError(msg);
              showToast(msg, 'error');
            }}
          />
        </aside>
      </div>
    </div>
  );
}
