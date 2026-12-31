import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import {
  AlertBanner,
  Button,
  INPUT_CLASS,
  LABEL_CLASS,
  SELECT_CLASS,
} from './ui';
import type {
  OrderCreatePayload,
  OrderDetailResponse,
  OrderStatusType,
  PaymentMethodType,
  PaymentStatusType,
} from '../types/api';

const FALLBACK_PRODUCTS: Array<{ name: string; price: number }> = [
  { name: 'Vitamin C Serum (30ml)', price: 699 },
  { name: 'Hydrating Sunscreen SPF 50', price: 499 },
  { name: 'Green Tea Face Wash + Toner', price: 850 },
  { name: 'Night Repair Cream', price: 1250 },
  { name: 'Skincare Gift Box', price: 2799 },
  { name: 'Rose Toner (glass bottle)', price: 450 },
];

interface OrderCreateModalProps {
  disabled: boolean;
  onClose: () => void;
  onCreated: (detail: OrderDetailResponse) => void;
}

export function OrderCreateModal({ disabled, onClose, onCreated }: OrderCreateModalProps) {
  const [catalogProducts, setCatalogProducts] =
    useState<Array<{ name: string; price: number }>>(FALLBACK_PRODUCTS);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>('Prepaid');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatusType>('Pending');
  const [orderStatus, setOrderStatus] = useState<OrderStatusType>('Pending');
  const [courierName, setCourierName] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<
    Array<{ product_name: string; quantity: number; unit_price: number }>
  >([{ product_name: FALLBACK_PRODUCTS[0].name, quantity: 1, unit_price: FALLBACK_PRODUCTS[0].price }]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .listProducts({ available_only: true })
      .then((rows) => {
        if (!active || rows.length === 0) return;
        setCatalogProducts(rows.map((p) => ({ name: p.name, price: p.price_inr })));
      })
      .catch(() => {
        // Keep canonical presets if offline
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const subtotal = items.reduce(
    (sum, item) => sum + Math.max(1, item.quantity) * Math.max(0, item.unit_price),
    0,
  );
  const shippingFee = subtotal >= 499 ? 0 : 50;
  const codDisallowed = paymentMethod === 'COD' && subtotal > 2500;

  const updateItem = (
    idx: number,
    patch: Partial<{ product_name: string; quantity: number; unit_price: number }>,
  ) => {
    setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const handleSelectPreset = (idx: number, productName: string) => {
    const preset = catalogProducts.find((p) => p.name === productName);
    updateItem(idx, {
      product_name: productName,
      unit_price: preset ? preset.price : items[idx].unit_price,
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const digits = customerPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      setError('Customer phone number must contain at least 10 digits.');
      return;
    }
    if (shippingAddress.trim().length < 5) {
      setError('Please enter a complete shipping address.');
      return;
    }
    if (codDisallowed) {
      setError('COD is only permitted on orders up to ₹2,500.');
      return;
    }

    const payload: OrderCreatePayload = {
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim(),
      customer_email: customerEmail.trim() || undefined,
      products: items.map((i) => ({
        product_name: i.product_name.trim(),
        quantity: Math.max(1, Number(i.quantity) || 1),
        unit_price: Math.max(0, Number(i.unit_price) || 0),
      })),
      payment_method: paymentMethod,
      payment_status: paymentStatus,
      order_status: orderStatus,
      shipping_address: shippingAddress.trim(),
      courier_name: courierName.trim() || undefined,
      tracking_number: trackingNumber.trim() || undefined,
      notes: notes.trim() || undefined,
    };

    setSubmitting(true);
    try {
      const created = await api.createManagerOrder(payload);
      onCreated(created);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#24221F]/55 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-order-modal-title"
    >
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-[6px] border border-[#24221F]/30 bg-[#FFFFFF] p-5 shadow-[0_8px_24px_-6px_rgba(36,34,31,0.18)] sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-[#DDD1C2] pb-3.5">
          <div>
            <p className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#A34B3D]">
              New Order Entry
            </p>
            <h2
              id="create-order-modal-title"
              className="mt-1 font-serif text-2xl font-semibold text-[#24221F]"
            >
              Create Customer Order
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-[4px] border border-[#DDD1C2] text-[#5E5C54] transition-colors hover:border-[#24221F] hover:text-[#24221F]"
            aria-label="Close create order form"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && <AlertBanner tone="error">{error}</AlertBanner>}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid gap-3.5 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS}>Customer Name *</label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Meera Nair"
                className={`${INPUT_CLASS} mt-1.5`}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Phone (10+ digits) *</label>
              <input
                type="text"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className={`${INPUT_CLASS} mt-1.5 font-mono`}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Email (Optional)</label>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="meera@example.com"
                className={`${INPUT_CLASS} mt-1.5`}
              />
            </div>
          </div>

          {/* Product Line Items */}
          <div className="space-y-3 rounded-[6px] border border-[#DDD1C2] bg-[#F7F4EE] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#24221F]">
                Products & Auto-Calculated Total
              </span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    {
                      product_name: (catalogProducts[1] || catalogProducts[0]).name,
                      quantity: 1,
                      unit_price: (catalogProducts[1] || catalogProducts[0]).price,
                    },
                  ])
                }
              >
                <Plus className="h-3 w-3" />
                Add Item
              </Button>
            </div>

            {items.map((item, idx) => (
              <div key={idx} className="grid gap-2.5 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-6">
                  <label className={LABEL_CLASS}>Product</label>
                  <select
                    value={
                      catalogProducts.some((p) => p.name === item.product_name)
                        ? item.product_name
                        : '__custom__'
                    }
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        updateItem(idx, { product_name: '' });
                      } else {
                        handleSelectPreset(idx, e.target.value);
                      }
                    }}
                    className={`${SELECT_CLASS} mt-1`}
                  >
                    {catalogProducts.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.name} (₹{p.price})
                      </option>
                    ))}
                    <option value="__custom__">Custom Skincare Item...</option>
                  </select>
                  {!catalogProducts.some((p) => p.name === item.product_name) && (
                    <input
                      type="text"
                      required
                      placeholder="Enter custom product name"
                      value={item.product_name}
                      onChange={(e) => updateItem(idx, { product_name: e.target.value })}
                      className={`${INPUT_CLASS} mt-1.5`}
                    />
                  )}
                </div>

                <div className="grid grid-cols-12 gap-2 sm:col-span-6 sm:items-end">
                  <div className="col-span-4">
                    <label className={LABEL_CLASS}>Qty</label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      required
                      value={item.quantity}
                      onChange={(e) => updateItem(idx, { quantity: Number(e.target.value) })}
                      className={`${INPUT_CLASS} mt-1 font-mono`}
                    />
                  </div>

                  <div className={items.length > 1 ? 'col-span-6' : 'col-span-8'}>
                    <label className={LABEL_CLASS}>Unit Price (₹)</label>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      required
                      value={item.unit_price}
                      onChange={(e) => updateItem(idx, { unit_price: Number(e.target.value) })}
                      className={`${INPUT_CLASS} mt-1 font-mono`}
                    />
                  </div>

                  {items.length > 1 && (
                    <div className="col-span-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="flex h-[38px] w-[38px] items-center justify-center rounded-[4px] border border-[#DDD1C2] bg-[#FFFFFF] text-[#A34B3D] transition-colors hover:border-[#A34B3D]"
                        aria-label="Remove item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DDD1C2] pt-2.5 text-xs">
              <span className="text-[#5E5C54]">
                Shipping Policy:{' '}
                {shippingFee === 0 ? 'Free Shipping (≥ ₹499)' : '₹50 Standard Shipping'}
              </span>
              <span className="font-mono font-semibold text-[#24221F] tabular-nums">
                Order Total: ₹{subtotal.toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS}>Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethodType)}
                className={`${SELECT_CLASS} mt-1.5`}
              >
                <option value="Prepaid">Prepaid</option>
                <option value="COD">COD (≤ ₹2,500)</option>
              </select>
            </div>
            <div>
              <label className={LABEL_CLASS}>Payment Status</label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PaymentStatusType)}
                className={`${SELECT_CLASS} mt-1.5`}
              >
                <option value="Pending">Pending</option>
                <option value="Paid">Paid</option>
                <option value="Failed">Failed</option>
                <option value="Refunded">Refunded</option>
              </select>
            </div>
            <div>
              <label className={LABEL_CLASS}>Order Status</label>
              <select
                value={orderStatus}
                onChange={(e) => setOrderStatus(e.target.value as OrderStatusType)}
                className={`${SELECT_CLASS} mt-1.5`}
              >
                <option value="Pending">Pending</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Processing">Processing</option>
                <option value="Shipped">Shipped</option>
                <option value="Out for Delivery">Out for Delivery</option>
                <option value="Delivered">Delivered</option>
              </select>
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>Shipping Address *</label>
            <input
              type="text"
              required
              value={shippingAddress}
              onChange={(e) => setShippingAddress(e.target.value)}
              placeholder="Full delivery street address, city, state, PIN"
              className={`${INPUT_CLASS} mt-1.5`}
            />
          </div>

          <div className="grid gap-3.5 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS}>Courier (Optional)</label>
              <input
                type="text"
                value={courierName}
                onChange={(e) => setCourierName(e.target.value)}
                placeholder="e.g. BlueDart Air"
                className={`${INPUT_CLASS} mt-1.5`}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Tracking # (Optional)</label>
              <input
                type="text"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="e.g. BD-5540129"
                className={`${INPUT_CLASS} mt-1.5 font-mono`}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Notes (Optional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Delivery instructions"
                className={`${INPUT_CLASS} mt-1.5`}
              />
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2.5 border-t border-[#DDD1C2] pt-4 sm:flex-row sm:justify-end">
            <Button variant="secondary" size="md" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="accent"
              size="md"
              disabled={submitting || disabled || codDisallowed}
            >
              {submitting ? 'Creating Order...' : 'Save Order to Database'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
