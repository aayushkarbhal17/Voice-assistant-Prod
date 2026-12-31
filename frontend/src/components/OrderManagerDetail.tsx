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
import {
  Button,
  INPUT_CLASS,
  LABEL_CLASS,
  Panel,
  SELECT_CLASS,
} from './ui';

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
  onClose?: () => void;
  onUpdated: (detail: OrderDetailResponse, message: string) => void;
  onError: (msg: string) => void;
}

export function OrderManagerDetail({
  detail,
  loading,
  canManage,
  onClose,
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
      <Panel className="p-6">
        <p className="text-xs text-[#5E5C54]">Loading order details & audit history...</p>
      </Panel>
    );
  }

  if (!detail) {
    return (
      <Panel className="flex flex-col items-center justify-center p-10 text-center">
        <ShieldCheck className="h-7 w-7 text-[#76736A]" />
        <p className="mt-3 font-serif text-xl font-semibold text-[#24221F]">Select an order</p>
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#5E5C54]">
          Click any order row to inspect line items, customer details, tracking, PolicyEngine checks,
          and full modification audit history.
        </p>
      </Panel>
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
    <Panel className="p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DDD1C2] pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-[#A34B3D]">{order.order_id}</span>
            <StatusBadge value={currentStatus} />
            <StatusBadge value={order.payment_status} />
          </div>
          <h2 className="mt-1.5 font-serif text-2xl font-semibold text-[#24221F] break-words">
            {order.customer_name}
          </h2>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#5E5C54]">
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

        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setEditing((prev) => !prev)}>
                <Edit3 className="h-3 w-3" />
                {editing ? 'Close Edit' : 'Edit'}
              </Button>
              {canCancel && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setConfirmCancel((prev) => !prev)}
                >
                  <XCircle className="h-3 w-3" />
                  Cancel
                </Button>
              )}
            </>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Clear selected order"
              className="flex h-[34px] w-[34px] items-center justify-center rounded-[4px] border border-[#DDD1C2] text-[#5E5C54] hover:border-[#24221F] hover:text-[#24221F] lg:hidden"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Explicit Cancel Confirmation */}
      {confirmCancel && canManage && (
        <div className="rounded-[6px] border border-[#A34B3D]/60 bg-[#A34B3D]/8 p-3.5 space-y-3 text-xs">
          <p className="font-semibold text-[#8C3D31]">
            Confirm cancellation of {order.order_id} ({order.product_name})?
          </p>
          <input
            type="text"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Optional cancellation reason (logged to audit history)"
            className={INPUT_CLASS}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="accent"
              size="sm"
              disabled={busy}
              onClick={handleConfirmCancel}
            >
              {busy ? 'Cancelling...' : 'Yes, Cancel Order'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setConfirmCancel(false)}>
              Keep Order
            </Button>
          </div>
        </div>
      )}

      {/* Edit Mode */}
      {editing && canManage ? (
        <div className="rounded-[6px] border border-[#24221F]/30 bg-[#F7F4EE] p-4 space-y-3.5 text-xs">
          <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#24221F]">
            Edit Order Details
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>Phone</label>
              <input
                type="text"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className={`${INPUT_CLASS} mt-1 font-mono`}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Email</label>
              <input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Payment Status</label>
              <select
                value={editPaymentStatus}
                onChange={(e) => setEditPaymentStatus(e.target.value as PaymentStatusType)}
                className={`${SELECT_CLASS} mt-1`}
              >
                <option value="Pending">Pending</option>
                <option value="Paid">Paid</option>
                <option value="Failed">Failed</option>
                <option value="Refunded">Refunded</option>
              </select>
            </div>
            <div>
              <label className={LABEL_CLASS}>Courier</label>
              <input
                type="text"
                value={editCourier}
                onChange={(e) => setEditCourier(e.target.value)}
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>
          </div>
          <div>
            <label className={LABEL_CLASS}>Tracking Number</label>
            <input
              type="text"
              value={editTracking}
              onChange={(e) => setEditTracking(e.target.value)}
              className={`${INPUT_CLASS} mt-1 font-mono`}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>Shipping Address</label>
            <input
              type="text"
              value={editAddress}
              onChange={(e) => setEditAddress(e.target.value)}
              className={`${INPUT_CLASS} mt-1`}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>Notes</label>
            <textarea
              rows={2}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[#DDD1C2] bg-[#FFFFFF] px-3 py-2 text-sm sm:text-xs text-[#24221F] focus:border-[#24221F] focus:outline-none"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={busy} onClick={handleSaveEdit}>
              {busy ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Customer Contact & Shipping Address */}
          <div className="rounded-[6px] border border-[#DDD1C2] bg-[#F7F4EE] p-3.5 text-xs space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-[#24221F]">
              <Phone className="h-3.5 w-3.5 shrink-0 text-[#A34B3D]" />
              <span className="font-mono">{order.customer_phone || `****${order.phone_last4}`}</span>
              {order.customer_email && (
                <span className="truncate text-[#5E5C54]">• {order.customer_email}</span>
              )}
            </div>
            <div className="flex items-start gap-2 text-[#24221F]">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A34B3D]" />
              <span className="break-words">{order.shipping_address || 'No shipping address recorded.'}</span>
            </div>
          </div>

          {/* Line Items & Totals */}
          <div className="rounded-[6px] border border-[#DDD1C2] p-3.5 text-xs space-y-2">
            <p className={LABEL_CLASS}>Products & Amount ({order.payment_method})</p>
            <ul className="divide-y divide-[#DDD1C2]/70">
              {(order.products && order.products.length > 0
                ? order.products
                : [{ product_name: order.product_name, quantity: 1, unit_price: order.amount_inr }]
              ).map((item, idx) => (
                <li key={idx} className="flex items-start justify-between gap-3 py-1.5 text-[#24221F]">
                  <span className="min-w-0 break-words">
                    {item.product_name} × {item.quantity}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums">
                    ₹{(item.quantity * item.unit_price).toLocaleString('en-IN')}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex justify-between border-t border-[#DDD1C2] pt-2 font-mono font-semibold text-[#24221F] tabular-nums">
              <span>Total (Shipping ₹{order.shipping_fee_inr})</span>
              <span>₹{(order.total_amount || order.amount_inr).toLocaleString('en-IN')}</span>
            </div>
          </div>

          {/* Quick Status & Tracking Control */}
          {canManage && (
            <div className="rounded-[6px] border border-[#DDD1C2] bg-[#F7F4EE] p-3.5 text-xs space-y-3">
              <div className="flex items-center gap-1.5 font-medium text-[#24221F]">
                <Truck className="h-3.5 w-3.5 text-[#A34B3D]" />
                Status & Tracking Update
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value)}
                  className={SELECT_CLASS}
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
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#5E5C54]">
                  Courier: {order.courier_name || 'Pending'}
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={
                    busy ||
                    (nextStatus === currentStatus &&
                      quickTracking.trim() === (order.tracking_number || ''))
                  }
                  onClick={handleStatusUpdate}
                >
                  {busy ? 'Updating...' : 'Apply Status / Tracking'}
                </Button>
              </div>
            </div>
          )}

          {/* Policy Evaluation */}
          <div className="space-y-2">
            <p className={LABEL_CLASS}>Backend Policy Evaluation</p>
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
          <div className="space-y-2.5 border-t border-[#DDD1C2] pt-4">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#24221F]">
              <History className="h-3.5 w-3.5 text-[#A34B3D]" />
              Modification History ({detail.audit_logs?.length ?? 0})
            </div>

            {!detail.audit_logs || detail.audit_logs.length === 0 ? (
              <p className="text-xs text-[#5E5C54]">No modification logs recorded yet.</p>
            ) : (
              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {detail.audit_logs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-[4px] border border-[#DDD1C2] bg-[#F7F4EE] p-2.5 text-[11px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] uppercase">
                      <span className="font-semibold text-[#24221F]">
                        {log.action.replace(/_/g, ' ')} • {log.actor}
                      </span>
                      <span className="tabular-nums text-[#5E5C54]">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>
                    {log.updated_values && (
                      <p className="mt-1 break-all font-mono text-[10px] text-[#24221F]/85">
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
    </Panel>
  );
}

function PolicyFlag({ label, allowed }: { label: string; allowed: boolean }) {
  return (
    <div
      className={`flex items-center justify-between rounded-[4px] border px-3 py-2 ${
        allowed ? 'border-[#24221F]/25 bg-[#FFFFFF]' : 'border-[#DDD1C2] bg-[#F7F4EE]'
      }`}
    >
      <span className="text-[#24221F]">{label}</span>
      {allowed ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-[#24221F]" />
      ) : (
        <X className="h-3.5 w-3.5 shrink-0 text-[#76736A]" />
      )}
    </div>
  );
}
