import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, ShieldCheck, Truck, Check, X, RotateCcw } from 'lucide-react';
import { api } from '../api/client';
import type { HealthResponse, Order, OrderDetailResponse } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';

const STATUS_FILTERS = ['All', 'Processing', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'];

export function OrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [orders, setOrders] = useState<Order[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [selectedDetail, setSelectedDetail] = useState<OrderDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = () => {
    setLoading(true);
    Promise.all([api.listOrders({ status: statusFilter, search }), api.getHealth()])
      .then(([ordList, healthData]) => {
        setOrders(ordList);
        setHealth(healthData);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Failed to load orders and system settings.'),
      )
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, search]);

  const selectedId = searchParams.get('selected');

  useEffect(() => {
    if (!selectedId) {
      setSelectedDetail(null);
      return;
    }
    setDetailLoading(true);
    api
      .getOrderDetail(selectedId)
      .then(setSelectedDetail)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Failed to load order details.'),
      )
      .finally(() => setDetailLoading(false));
  }, [selectedId]);

  const handleResetDemo = async () => {
    setResetting(true);
    setBanner(null);
    setError(null);
    try {
      const res = await api.resetDemoData();
      setBanner(
        `Demo state restored: ${res.orders_seeded} orders re-seeded, ${res.calls_cleared} calls cleared.`,
      );
      setSearchParams({});
      loadOrders();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Demo reset failed.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-[#D7C7B5] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#A34B3D]">
            System & Policy Console
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-[#24221F]">
            Settings & Order Policies
          </h1>
          <p className="mt-1 text-sm text-[#9A9A8A]">
            Inspect Gemini Live provider readiness, Aura Skincare&apos;s 7 deterministic brand
            policies, and seeded orders.
          </p>
        </div>

        <button
          type="button"
          onClick={handleResetDemo}
          disabled={resetting}
          className="inline-flex items-center gap-2 border border-[#24221F] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#24221F] hover:bg-[#24221F] hover:text-[#F1EDE5] disabled:opacity-50"
        >
          <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
          {resetting ? 'Resetting...' : 'Reset Demo Data'}
        </button>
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

      {/* Provider & Policy Engine Cards */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 border border-[#D7C7B5] bg-[#FFFFFF] p-5 space-y-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#9A9A8A]">
            Voice Provider Status
          </p>
          <p className="font-serif text-xl font-semibold text-[#24221F]">
            {health?.voice_provider.name ?? 'gemini_live'}
          </p>
          <p className="font-mono text-xs text-[#24221F]">
            Model: {health?.voice_provider.model ?? '—'}
          </p>
          <p className="text-xs text-[#9A9A8A]">{health?.voice_provider.detail}</p>
        </div>

        <div className="lg:col-span-7 border border-[#D7C7B5] bg-[#FFFFFF] p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#A34B3D]">
            Enforced Brand Policies (Backend Independent of LLM)
          </p>
          <ul className="mt-3 space-y-1.5 text-xs text-[#24221F]">
            {(health?.policy_rules ?? []).map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((st) => (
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

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#9A9A8A]" />
          <input
            type="text"
            placeholder="Search ORD-101, customer, PIN..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full border border-[#D7C7B5] bg-[#FFFFFF] py-2 pl-8 pr-3 text-xs text-[#24221F] placeholder:text-[#9A9A8A] outline-none focus:border-[#24221F]"
          />
        </div>
      </div>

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
                    <th className="px-4 py-3 font-medium">Product</th>
                    <th className="px-4 py-3 font-medium">Amount</th>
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
                        <td className="px-4 py-3 text-[#24221F]">{order.customer_name}</td>
                        <td className="px-4 py-3 text-[#24221F]/80">{order.product_name}</td>
                        <td className="px-4 py-3 font-mono font-medium text-[#24221F]">
                          ₹{order.amount_inr.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge value={order.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <aside className="lg:col-span-5 border border-[#D7C7B5] bg-[#FFFFFF] p-5">
          {detailLoading ? (
            <p className="text-xs text-[#9A9A8A]">Evaluating order policies...</p>
          ) : !selectedDetail ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <ShieldCheck className="h-7 w-7 text-[#9A9A8A]" />
              <p className="mt-3 font-serif text-xl font-semibold text-[#24221F]">
                Select an order
              </p>
              <p className="mt-1 max-w-xs text-xs text-[#9A9A8A]">
                Click any order row to inspect courier notes and deterministic PolicyEngine checks.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-start justify-between">
                <div>
                  <span className="font-mono text-xs font-semibold text-[#A34B3D]">
                    {selectedDetail.order.order_id}
                  </span>
                  <h2 className="mt-1 font-serif text-2xl font-semibold text-[#24221F]">
                    {selectedDetail.order.customer_name}
                  </h2>
                  <p className="text-xs text-[#9A9A8A]">{selectedDetail.order.product_name}</p>
                </div>
                <StatusBadge value={selectedDetail.order.status} />
              </div>

              <div className="border border-[#D7C7B5] bg-[#F1EDE5]/50 p-3.5 text-xs space-y-2">
                <div className="flex items-center gap-1.5 font-medium text-[#24221F]">
                  <Truck className="h-3.5 w-3.5 text-[#A34B3D]" />
                  Courier & Delivery Notes
                </div>
                <p className="text-[#9A9A8A]">
                  Courier:{' '}
                  <span className="text-[#24221F]">
                    {selectedDetail.order.courier_name || 'Pending'}
                  </span>
                  {selectedDetail.order.tracking_number && (
                    <>
                      {' '}
                      • Tracking:{' '}
                      <span className="font-mono text-[#24221F]">
                        {selectedDetail.order.tracking_number}
                      </span>
                    </>
                  )}
                </p>
                <p className="text-[#24221F] leading-relaxed">
                  {selectedDetail.order.delivery_notes || 'No delivery notes recorded.'}
                </p>
              </div>

              <div className="space-y-2.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
                  Backend Policy Evaluation
                </p>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <PolicyFlag
                    label="Free Shipping"
                    allowed={selectedDetail.policy_summary.free_shipping_eligible}
                  />
                  <PolicyFlag
                    label="COD Eligible"
                    allowed={selectedDetail.policy_summary.cod_eligible}
                  />
                  <PolicyFlag
                    label="Can Cancel"
                    allowed={selectedDetail.policy_summary.cancellation_allowed}
                  />
                  <PolicyFlag
                    label="7-Day Return"
                    allowed={selectedDetail.policy_summary.return_eligible}
                  />
                </div>

                <ul className="space-y-1.5 border border-[#D7C7B5] bg-[#F1EDE5]/35 p-3 text-xs text-[#24221F]/85">
                  {selectedDetail.policy_summary.notes.map((note, idx) => (
                    <li key={idx}>• {note}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function PolicyFlag({ label, allowed }: { label: string; allowed: boolean }) {
  return (
    <div
      className={`flex items-center justify-between border px-3 py-2 ${
        allowed
          ? 'border-[#24221F] bg-[#24221F] text-[#F1EDE5]'
          : 'border-[#D7C7B5] bg-[#FFFFFF] text-[#9A9A8A]'
      }`}
    >
      <span>{label}</span>
      {allowed ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
    </div>
  );
}
