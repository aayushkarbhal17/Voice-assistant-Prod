-- ============================================================================
-- Seed Canonical Aura Skincare Orders (idempotent)
-- ============================================================================

INSERT INTO public.orders (
    order_number,
    customer_name,
    customer_phone,
    phone_last4,
    customer_email,
    products,
    total_amount,
    shipping_fee,
    payment_method,
    payment_status,
    order_status,
    shipping_address,
    courier_name,
    tracking_number,
    notes,
    delivered_at,
    created_at
)
VALUES
(
    'ORD-101',
    'Priya Sharma',
    '+919820014321',
    '4321',
    'priya.sharma@example.com',
    '[{"product_name": "Vitamin C Serum (30ml)", "quantity": 1, "unit_price": 699}]'::jsonb,
    699,
    0,
    'Prepaid',
    'Paid',
    'Out for Delivery',
    '402 Linking Road, Bandra West, Mumbai, MH 400050',
    'BlueDart Express',
    'BD-88421091',
    'Out for delivery with courier partner; expected delivery by 7:00 PM today. Rider will call before arrival.',
    NULL,
    now() - interval '3 days'
),
(
    'ORD-102',
    'Rahul Verma',
    '+919820018890',
    '8890',
    'rahul.verma@example.com',
    '[{"product_name": "Hydrating Sunscreen SPF 50", "quantity": 1, "unit_price": 499}]'::jsonb,
    499,
    0,
    'COD',
    'Paid',
    'Delivered',
    '19 Indiranagar 100 Feet Road, Bengaluru, KA 560038',
    'Delhivery Surface',
    'DLV-44901238',
    'Delivered via cash/UPI at the door. Handed over at apartment reception desk.',
    now() - interval '2 days',
    now() - interval '5 days'
),
(
    'ORD-103',
    'Ananya Patel',
    '+919820011177',
    '1177',
    'ananya.patel@example.com',
    '[{"product_name": "Green Tea Face Wash + Toner", "quantity": 1, "unit_price": 850}]'::jsonb,
    850,
    0,
    'Prepaid',
    'Paid',
    'Processing',
    '12 CG Road, Navrangpura, Ahmedabad, GJ 380009',
    'Pending Assignment',
    NULL,
    'Order confirmed at Mumbai fulfillment center; packing in progress before courier pickup.',
    NULL,
    now() - interval '6 hours'
),
(
    'ORD-104',
    'Karan Mehta',
    '+919820015602',
    '5602',
    'karan.mehta@example.com',
    '[{"product_name": "Night Repair Cream", "quantity": 1, "unit_price": 1250}]'::jsonb,
    1250,
    0,
    'Prepaid',
    'Paid',
    'Delivered',
    '88 Golf Course Road, DLF Phase 5, Gurugram, HR 122002',
    'DTDC Priority',
    'DTDC-7721904',
    'Delivered 10 days ago to building security gate as requested by customer.',
    now() - interval '10 days',
    now() - interval '14 days'
),
(
    'ORD-105',
    'Sneha Iyer',
    '+919820017345',
    '7345',
    'sneha.iyer@example.com',
    '[{"product_name": "Skincare Gift Box", "quantity": 1, "unit_price": 2799}]'::jsonb,
    2799,
    0,
    'Prepaid',
    'Paid',
    'Shipped',
    '7 Boat Club Road, RA Puram, Chennai, TN 600028',
    'BlueDart Air',
    'BD-99104522',
    'Prepaid gift-wrapped box in transit from Bengaluru hub; fragile & tamper-evident seal applied.',
    NULL,
    now() - interval '2 days'
),
(
    'ORD-106',
    'Imran Khan',
    '+919820012468',
    '2468',
    'imran.khan@example.com',
    '[{"product_name": "Rose Toner (glass bottle)", "quantity": 1, "unit_price": 450}]'::jsonb,
    450,
    50,
    'COD',
    'Paid',
    'Delivered',
    '24 Banjara Hills Road No. 12, Hyderabad, TS 500034',
    'Ecom Express',
    'ECX-31088451',
    'Fragile glass bottle packaging. ₹50 shipping applied (order under ₹499). Delivered at doorstep yesterday.',
    now() - interval '20 hours',
    now() - interval '4 days'
)
ON CONFLICT (order_number) DO NOTHING;

-- Backfill normalized order_items for seeded orders that don't have items yet
INSERT INTO public.order_items (order_id, product_name, quantity, unit_price)
SELECT
    o.id,
    item->>'product_name',
    COALESCE((item->>'quantity')::integer, 1),
    COALESCE((item->>'unit_price')::numeric, o.total_amount)
FROM public.orders o
CROSS JOIN LATERAL jsonb_array_elements(o.products) AS item
WHERE NOT EXISTS (
    SELECT 1 FROM public.order_items oi WHERE oi.order_id = o.id
);

-- Initial seed audit log entries (if none exist for those orders)
INSERT INTO public.audit_logs (order_id, order_number, action, previous_values, updated_values, actor, actor_role)
SELECT
    o.id,
    o.order_number,
    'order_seeded',
    NULL,
    jsonb_build_object(
        'order_status', o.order_status,
        'payment_status', o.payment_status,
        'total_amount', o.total_amount
    ),
    'system',
    'system'
FROM public.orders o
WHERE NOT EXISTS (
    SELECT 1 FROM public.audit_logs a WHERE a.order_id = o.id
);
