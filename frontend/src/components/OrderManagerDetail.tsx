import { useEffect, useState } from 'react';
import {
  Check,
  Edit3,
  History,
  MapPin,
  Phone,
  ShieldCheck,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  OrderDetailResponse,
  OrderStatusType,
  PaymentStatusType,
} from '../types/api';
import { StatusBadge } from './StatusBadge';

const ALLOWED_TRANSITIONS: Record<string, OrderStatusType[]> = {
  Pending: ['Confirmed', 'Processing', 'Shipped', 'Cancelled'],
  Confirmed: ['Processing', 'Shipped', 'Cancelled'],
  Processing: ['Shipped', 'Out for Delivery', 'Cancelled'],
  Shipped: ['Out for Delivery', 'Delivered'],
  'Out for Delivery': ['Delivered'],
  Delivered: [],
  Cancelled: [],
};

interface OrderManagerDetailProps {
  detail: OrderDetailResponse | null;
  loading: boolean;
  canManage: boolean;
  onUpdated: (detail: OrderDetailResponse, message: string) => void;
  onError: (msg: string) => void;
}

export function OrderManagerDetail({
  detail,
  loading,
  canManage,
  onUpdated,
  onError,
}: OrderManagerDetailProps) {
  const [editing, setEditing] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [busy, setBusy] = useState(false);

  const [editAddress, setEditAddress] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editCourier, setEditCourier] = useState('');
  const [editTracking, setEditTracking] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editPaymentStatus, setEditPaymentStatus] = useState<PaymentStatusType>('Pending');

  const [nextStatus, setNextStatus] = useState<string>('');
  const [quickTracking, setQuickTracking] = useState('');

  useEffect(() => {
    setEditing(false);
    setConfirmCancel(false);
    setCancelReason('');
    if (detail) {
      const o = detail.order;
      setEditAddress(o.shipping_address || '');
      setEditPhone(o.customer_phone || '');
      setEditEmail(o.customer_email || '');
      setEditCourier(o.courier_name || '');
      setEditTracking(o.tracking_number || '');
      setEditNotes(o.notes || o.delivery_notes || '');
      setEditPaymentStatus((o.payment_status as PaymentStatusType) || 'Pending');
      setNextStatus(o.order_status || o.status);
      setQuickTracking(o.tracking_number || '');
    }
  }, [detail]);

  if (loading) {
    return (
      <div className="border border-[#D7C7B5] bg-[#FFFFFF] p-6">
        <p className="text-xs text-[#9A9A8A]">Loading order details & audit history...</p>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex flex-col items-center justify-center border border-[#D7C7B5] bg-[#FFFFFF] p-10 text-center">
        <ShieldCheck className="h-7 w-7 text-[#9A9A8A]" />
        <p className="mt-3 font-serif text-xl font-semibold text-[#24221F]">Select an order</p>
        <p className="mt-1 max-w-xs text-xs text-[#9A9A8A]">
          Click any order row to inspect line items, customer details, tracking, PolicyEngine checks,
          and full modification audit history.
        </p>
      </div>
    );
  }

  const order = detail.order;
  const currentStatus = order.order_status || order.status;
  const validNext = ALLOWED_TRANSITIONS[currentStatus] || [];
  const canCancel = detail.policy_summary.cancellation_allowed;

  const handleSaveEdit = async () => {
    setBusy(true);
    try {
      const res = await api.updateManagerOrder(order.order_id, {
        shipping_address: editAddress.trim() || undefined,
        customer_phone: editPhone.trim() || undefined,
        customer_email: editEmail.trim() || undefined,
        courier_name: editCourier.trim() || undefined,
        tracking_number: editTracking.trim() || undefined,
        notes: editNotes.trim() || undefined,
        payment_status: editPaymentStatus,
      });
      setEditing(false);
      onUpdated(res, `Order ${order.order_id} updated.`);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Failed to save order updates.');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusUpdate = async () => {
    setBusy(true);
    try {
      const res = await api.updateManagerOrderStatus(order.order_id, {
        new_status: nextStatus,
        tracking_number: quickTracking.trim() || undefined,
      });
      onUpdated(res, `Order ${order.order_id} updated to ${res.order.status}.`);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCancel = async () => {
    setBusy(true);
    try {
      const res = await api.cancelManagerOrder(
        order.order_id,
        cancelReason.trim() || 'Cancelled by support manager',
      );
      setConfirmCancel(false);
      onUpdated(res, `Order ${order.order_id} cancelled.`);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Failed to cancel order.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border border-[#D7C7B5] bg-[#FFFFFF] p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#D7C7B5] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-[#A34B3D]">{order.order_id}</span>
            <StatusBadge value={currentStatus} />
            <StatusBadge value={order.payment_status} />
          </div>
          <h2 className="mt-1.5 font-serif text-2xl font-semibold text-[#24221F]">
            {order.customer_name}
          </h2>
          <p className="mt-0.5 font-mono text-[11px] text-[#9A9A8A]">
            Created {new Date(order.created_at || order.ordered_at).toLocaleString()} • Updated{' '}
            {new Date(order.updated_at).toLocaleString()}
          </p>
          {currentStatus === 'Cancelled' && (order.cancelled_at || order.cancellation_reason) && (
            <p className="mt-1 font-mono text-[11px] text-[#A34B3D]">
              Cancelled{order.cancelled_at ? ` at ${new Date(order.cancelled_at).toLocaleString()}` : ''}
              {order.cancellation_reason ? ` — Reason: ${order.cancellation_reason}` : ''}
            </p>
          )}
        </div>

        {canManage && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEditing((prev) => !prev)}
              className="inline-flex items-center gap-1 border border-[#D7C7B5] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-medium text-[#24221F] hover:border-[#24221F]"
            >
              <Edit3 className="h-3 w-3" />
              {editing ? 'Close Edit' : 'Edit'}
            </button>
            {canCancel && (
              <button
                type="button"
                onClick={() => setConfirmCancel((prev) => !prev)}
                className="inline-flex items-center gap-1 border border-[#A34B3D]/50 bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-medium text-[#A34B3D] hover:bg-[#A34B3D] hover:text-[#FFFFFF]"
              >
                <XCircle className="h-3 w-3" />
                Cancel Order
              </button>
            )}
          </div>
        )}
      </div>

      {/* Explicit Cancel Confirmation */}
      {confirmCancel && canManage && (
        <div className="border border-[#A34B3D] bg-[#A34B3D]/10 p-3.5 space-y-2.5 text-xs">
          <p className="font-semibold text-[#A34B3D]">
            Confirm cancellation of {order.order_id} ({order.product_name})?
          </p>
          <input
            type="text"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Optional cancellation reason (logged to audit history)"
            className="w-full border border-[#A34B3D]/40 bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#24221F]"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmCancel}
              className="bg-[#A34B3D] px-3 py-1.5 text-[11px] font-medium text-[#FFFFFF] hover:bg-[#8c3d31] disabled:opacity-50"
            >
              {busy ? 'Cancelling...' : 'Yes, Cancel Order'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmCancel(false)}
              className="border border-[#D7C7B5] bg-[#FFFFFF] px-3 py-1.5 text-[11px] text-[#24221F]"
            >
              Keep Order
            </button>
          </div>
        </div>
      )}

      {/* Edit Mode */}
      {editing && canManage ? (
        <div className="border border-[#24221F] bg-[#F1EDE5]/40 p-4 space-y-3 text-xs">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#24221F]">
            Edit Order Details
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block font-mono text-[10px] text-[#9A9A8A]">Phone</label>
              <input
                type="text"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="mt-1 w-full border border-[#D7C7B5] bg-[#FFFFFF] px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-mono text-[10px] text-[#9A9A8A]">Email</label>
              <input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="mt-1 w-full border border-[#D7C7B5] bg-[#FFFFFF] px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-mono text-[10px] text-[#9A9A8A]">Payment Status</label>
              <select
                value={editPaymentStatus}
                onChange={(e) => setEditPaymentStatus(e.target.value as PaymentStatusType)}
                className="mt-1 w-full border border-[#D7C7B5] bg-[#FFFFFF] px-2.5 py-1.5"
              >
                <option value="Pending">Pending</option>
                <option value="Paid">Paid</option>
                <option value="Failed">Failed</option>
                <option value="Refunded">Refunded</option>
              </select>
            </div>
            <div>
              <label className="block font-mono text-[10px] text-[#9A9A8A]">Courier</label>
              <input
                type="text"
                value={editCourier}
                onChange={(e) => setEditCourier(e.target.value)}
                className="mt-1 w-full border border-[#D7C7B5] bg-[#FFFFFF] px-2.5 py-1.5"
              />
            </div>
          </div>
          <div>
            <label className="block font-mono text-[10px] text-[#9A9A8A]">Tracking Number</label>
            <input
              type="text"
              value={editTracking}
              onChange={(e) => setEditTracking(e.target.value)}
              className="mt-1 w-full border border-[#D7C7B5] bg-[#FFFFFF] px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] text-[#9A9A8A]">Shipping Address</label>
            <input
              type="text"
              value={editAddress}
              onChange={(e) => setEditAddress(e.target.value)}
              className="mt-1 w-full border border-[#D7C7B5] bg-[#FFFFFF] px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] text-[#9A9A8A]">Notes</label>
            <textarea
              rows={2}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              className="mt-1 w-full border border-[#D7C7B5] bg-[#FFFFFF] px-2.5 py-1.5"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="border border-[#D7C7B5] bg-[#FFFFFF] px-3 py-1.5 text-[11px]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveEdit}
              className="bg-[#24221F] px-4 py-1.5 text-[11px] font-medium text-[#F1EDE5] hover:bg-[#A34B3D] disabled:opacity-50"
            >
              {busy ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Customer Contact & Shipping Address */}
          <div className="border border-[#D7C7B5] bg-[#F1EDE5]/50 p-3.5 text-xs space-y-2">
            <div className="flex items-center gap-2 text-[#24221F]">
              <Phone className="h-3.5 w-3.5 text-[#A34B3D]" />
              <span className="font-mono">{order.customer_phone || `****${order.phone_last4}`}</span>
              {order.customer_email && <span className="text-[#9A9A8A]">• {order.customer_email}</span>}
            </div>
            <div className="flex items-start gap-2 text-[#24221F]">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A34B3D]" />
              <span>{order.shipping_address || 'No shipping address recorded.'}</span>
            </div>
          </div>

          {/* Line Items & Totals */}
          <div className="border border-[#D7C7B5] p-3.5 text-xs space-y-2">
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
              Products & Amount ({order.payment_method})
            </p>
            <ul className="divide-y divide-[#D7C7B5]/60">
              {(order.products && order.products.length > 0
                ? order.products
                : [{ product_name: order.product_name, quantity: 1, unit_price: order.amount_inr }]
              ).map((item, idx) => (
                <li key={idx} className="flex justify-between py-1.5 text-[#24221F]">
                  <span>
                    {item.product_name} × {item.quantity}
                  </span>
                  <span className="font-mono">
                    ₹{(item.quantity * item.unit_price).toLocaleString('en-IN')}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex justify-between border-t border-[#D7C7B5] pt-2 font-mono font-semibold text-[#24221F]">
              <span>Total (Shipping ₹{order.shipping_fee_inr})</span>
              <span>₹{(order.total_amount || order.amount_inr).toLocaleString('en-IN')}</span>
            </div>
          </div>

          {/* Quick Status & Tracking Control */}
          {canManage && (
            <div className="border border-[#D7C7B5] bg-[#F1EDE5]/35 p-3.5 text-xs space-y-2.5">
              <div className="flex items-center gap-1.5 font-medium text-[#24221F]">
                <Truck className="h-3.5 w-3.5 text-[#A34B3D]" />
                Status & Tracking Update
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value)}
                  className="border border-[#D7C7B5] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#24221F]"
                >
                  <option value={currentStatus}>{currentStatus} (Current)</option>
                  {validNext.map((st) => (
                    <option key={st} value={st}>
                      Move to: {st}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={quickTracking}
                  onChange={(e) => setQuickTracking(e.target.value)}
                  placeholder="Tracking number"
                  className="border border-[#D7C7B5] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs text-[#24221F]"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#9A9A8A]">
                  Courier: {order.courier_name || 'Pending'}
                </span>
                <button
                  type="button"
                  disabled={
                    busy ||
                    (nextStatus === currentStatus &&
                      quickTracking.trim() === (order.tracking_number || ''))
                  }
                  onClick={handleStatusUpdate}
                  className="bg-[#24221F] px-3 py-1.5 text-[11px] font-medium text-[#F1EDE5] hover:bg-[#A34B3D] disabled:opacity-40"
                >
                  {busy ? 'Updating...' : 'Apply Status / Tracking'}
                </button>
              </div>
            </div>
          )}

          {/* Policy Evaluation */}
          <div className="space-y-2">
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
              Backend Policy Evaluation
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <PolicyFlag
                label="Free Shipping"
                allowed={detail.policy_summary.free_shipping_eligible}
              />
              <PolicyFlag label="COD Eligible" allowed={detail.policy_summary.cod_eligible} />
              <PolicyFlag
                label="Can Cancel"
                allowed={detail.policy_summary.cancellation_allowed}
              />
              <PolicyFlag label="7-Day Return" allowed={detail.policy_summary.return_eligible} />
            </div>
          </div>

          {/* Modification Audit History */}
          <div className="space-y-2.5 border-t border-[#D7C7B5] pt-4">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#24221F]">
              <History className="h-3.5 w-3.5 text-[#A34B3D]" />
              Modification History ({detail.audit_logs?.length ?? 0})
            </div>

            {!detail.audit_logs || detail.audit_logs.length === 0 ? (
              <p className="text-xs text-[#9A9A8A]">No modification logs recorded yet.</p>
            ) : (
              <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                {detail.audit_logs.map((log) => (
                  <div
                    key={log.id}
                    className="border border-[#D7C7B5] bg-[#F1EDE5]/40 p-2.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between font-mono text-[10px] uppercase">
                      <span className="font-semibold text-[#24221F]">
                        {log.action.replace(/_/g, ' ')} • {log.actor}
                      </span>
                      <span className="text-[#9A9A8A]">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>
                    {log.updated_values && (
                      <p className="mt-1 font-mono text-[10px] text-[#24221F]/85 break-all">
                        Updated: {JSON.stringify(log.updated_values)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function PolicyFlag({ label, allowed }: { label: string; allowed: boolean }) {
  return (
    <div
      className={`flex items-center justify-between border px-3 py-2 ${
        allowed ? 'border-[#24221F]/30 bg-[#FFFFFF]' : 'border-[#D7C7B5] bg-[#F1EDE5]/50'
      }`}
    >
      <span className="text-[#24221F]">{label}</span>
      {allowed ? (
        <Check className="h-3.5 w-3.5 text-[#24221F]" />
      ) : (
        <X className="h-3.5 w-3.5 text-[#9A9A8A]" />
      )}
    </div>
  );
}
