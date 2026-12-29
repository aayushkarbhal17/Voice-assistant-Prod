import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, ShieldCheck, Truck, Check, X } from 'lucide-react';
import { api } from '../api/client';
import type { Order, OrderDetailResponse } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';

const STATUS_FILTERS = ['All', 'Processing', 'Shipped', 'Out for Delivery', 'Delivered'];

export function OrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [orders, setOrders] = useState<Order[]>([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [selectedDetail, setSelectedDetail] = useState<OrderDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .listOrders({ status: statusFilter, search })
      .then(setOrders)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Failed to load orders.'),
      )
      .finally(() => setLoading(false));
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
          Orders & Brand Policy Engine
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          Inspect Aura Skincare orders, courier delivery notes, and deterministic backend policy checks.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === st
                  ? 'bg-violet-600 text-white'
                  : 'border border-zinc-800 bg-[#121218] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="text"
            placeholder="Search ORD-101, customer, PIN..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-zinc-800 bg-[#121218] py-2 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-violet-500"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Orders Table */}
        <div className="lg:col-span-7 overflow-hidden rounded-xl border border-zinc-800/90 bg-[#121218]">
          {loading ? (
            <div className="p-8 text-center text-sm text-zinc-500">Loading orders...</div>
          ) : orders.length === 0 ? (
            <div className="p-8 text-center text-sm text-zinc-500">
              No orders match the current filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 bg-[#0e0e13] uppercase tracking-wider text-zinc-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Order</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Product</th>
                    <th className="px-4 py-3 font-medium">Amount</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {orders.map((order) => {
                    const isSelected = selectedId === order.order_id;
                    return (
                      <tr
                        key={order.order_id}
                        onClick={() => setSearchParams({ selected: order.order_id })}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-violet-500/10' : 'hover:bg-zinc-900/50'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <span className="font-mono font-semibold text-violet-300">
                            {order.order_id}
                          </span>
                          <div className="mt-0.5 font-mono text-[10px] text-zinc-500">
                            PIN {order.phone_last4}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-zinc-200">{order.customer_name}</td>
                        <td className="px-4 py-3 text-zinc-300">{order.product_name}</td>
                        <td className="px-4 py-3 font-medium text-zinc-200">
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

        {/* Policy & Courier Detail Panel */}
        <aside className="lg:col-span-5 rounded-xl border border-zinc-800/90 bg-[#121218] p-5">
          {detailLoading ? (
            <p className="text-xs text-zinc-500">Evaluating order policies...</p>
          ) : !selectedDetail ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <ShieldCheck className="h-7 w-7 text-zinc-600" />
              <p className="mt-3 text-sm font-medium text-zinc-300">Select an order</p>
              <p className="mt-1 max-w-xs text-xs text-zinc-500">
                Click any order row to inspect courier tracking notes and live PolicyEngine checks.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-start justify-between">
                <div>
                  <span className="font-mono text-xs font-semibold text-violet-300">
                    {selectedDetail.order.order_id}
                  </span>
                  <h2 className="mt-1 text-lg font-semibold text-zinc-100">
                    {selectedDetail.order.customer_name}
                  </h2>
                  <p className="text-xs text-zinc-400">{selectedDetail.order.product_name}</p>
                </div>
                <StatusBadge value={selectedDetail.order.status} />
              </div>

              <div className="rounded-lg border border-zinc-800/80 bg-[#16161f] p-3.5 text-xs space-y-2">
                <div className="flex items-center gap-1.5 font-medium text-zinc-200">
                  <Truck className="h-3.5 w-3.5 text-indigo-400" />
                  Courier & Delivery Notes
                </div>
                <p className="text-zinc-400">
                  Courier: <span className="text-zinc-200">{selectedDetail.order.courier_name || 'Pending'}</span>
                  {selectedDetail.order.tracking_number && (
                    <> • Tracking: <span className="font-mono text-zinc-200">{selectedDetail.order.tracking_number}</span></>
                  )}
                </p>
                <p className="text-zinc-300 leading-relaxed">
                  {selectedDetail.order.delivery_notes || 'No delivery notes recorded.'}
                </p>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  <ShieldCheck className="h-3.5 w-3.5 text-violet-400" />
                  Backend Policy Evaluation
                </div>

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

                <ul className="mt-2 space-y-1.5 rounded-lg border border-zinc-800/80 bg-[#0e0e13] p-3 text-xs text-zinc-400">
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
      className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
        allowed
          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
          : 'border-zinc-800 bg-[#16161f] text-zinc-400'
      }`}
    >
      <span>{label}</span>
      {allowed ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <X className="h-3.5 w-3.5 text-zinc-500" />}
    </div>
  );
}
