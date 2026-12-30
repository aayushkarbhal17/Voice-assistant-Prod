-- ============================================================================
-- Aura Skincare / Sam AI Voice Agent — Supabase PostgreSQL Schema & RLS
-- Run in Supabase SQL Editor or via `supabase db push`.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Authorized Managers Allowlist (paired with Supabase Auth `auth.users`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.managers (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT,
    role TEXT NOT NULL DEFAULT 'manager' CHECK (role IN ('manager', 'admin')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Primary Orders Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number TEXT UNIQUE NOT NULL,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    phone_last4 VARCHAR(4) NOT NULL,
    customer_email TEXT,
    products JSONB NOT NULL DEFAULT '[]'::jsonb,
    total_amount NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
    shipping_fee NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
    payment_method TEXT NOT NULL DEFAULT 'Prepaid' CHECK (payment_method IN ('Prepaid', 'COD')),
    payment_status TEXT NOT NULL DEFAULT 'Pending' CHECK (payment_status IN ('Pending', 'Paid', 'Failed', 'Refunded')),
    order_status TEXT NOT NULL DEFAULT 'Pending' CHECK (
        order_status IN (
            'Pending',
            'Confirmed',
            'Processing',
            'Shipped',
            'Out for Delivery',
            'Delivered',
            'Cancelled'
        )
    ),
    shipping_address TEXT NOT NULL DEFAULT '',
    courier_name TEXT,
    tracking_number TEXT,
    notes TEXT,
    delivered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_orders_phone_last4_digits CHECK (phone_last4 ~ '^[0-9]{4}$')
);

CREATE INDEX IF NOT EXISTS idx_orders_order_number ON public.orders (order_number);
CREATE INDEX IF NOT EXISTS idx_orders_order_status ON public.orders (order_status);
CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON public.orders (payment_status);
CREATE INDEX IF NOT EXISTS idx_orders_phone_last4 ON public.orders (phone_last4);
CREATE INDEX IF NOT EXISTS idx_orders_customer_phone ON public.orders (customer_phone);
CREATE INDEX IF NOT EXISTS idx_orders_created_at_desc ON public.orders (created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. Normalized Order Line Items Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    product_name TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items (order_id);

-- ----------------------------------------------------------------------------
-- 4. Order Modification Audit Logs Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    order_number TEXT NOT NULL,
    action TEXT NOT NULL,
    previous_values JSONB,
    updated_values JSONB,
    actor TEXT NOT NULL,
    actor_role TEXT NOT NULL DEFAULT 'manager' CHECK (actor_role IN ('manager', 'sam', 'system')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_order_id_created ON public.audit_logs (order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_order_number ON public.audit_logs (order_number);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at_desc ON public.audit_logs (created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Triggers for updated_at & derived phone_last4
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_order_timestamps_and_phone()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    digits TEXT;
BEGIN
    digits := regexp_replace(COALESCE(NEW.customer_phone, ''), '\D', '', 'g');
    IF length(digits) >= 4 THEN
        NEW.phone_last4 := right(digits, 4);
    END IF;
    IF TG_OP = 'UPDATE' THEN
        NEW.updated_at := now();
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_sync_fields ON public.orders;
CREATE TRIGGER trg_orders_sync_fields
BEFORE INSERT OR UPDATE ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.sync_order_timestamps_and_phone();

-- ----------------------------------------------------------------------------
-- 6. Manager Authorization Helper & Row Level Security (RLS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_manager()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT (
        EXISTS (
            SELECT 1
            FROM public.managers m
            WHERE m.user_id = auth.uid()
              AND m.is_active = true
        )
        OR COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '') IN ('manager', 'admin')
    );
$$;

REVOKE ALL ON FUNCTION public.is_manager() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_manager() TO authenticated;

ALTER TABLE public.managers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Drop & recreate policies cleanly so script is idempotent
DROP POLICY IF EXISTS "Managers read own or manager roster" ON public.managers;
CREATE POLICY "Managers read own or manager roster"
    ON public.managers
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid() OR public.is_manager());

DROP POLICY IF EXISTS "Authorized managers manage orders" ON public.orders;
CREATE POLICY "Authorized managers manage orders"
    ON public.orders
    FOR ALL
    TO authenticated
    USING (public.is_manager())
    WITH CHECK (public.is_manager());

DROP POLICY IF EXISTS "Authorized managers manage order items" ON public.order_items;
CREATE POLICY "Authorized managers manage order items"
    ON public.order_items
    FOR ALL
    TO authenticated
    USING (public.is_manager())
    WITH CHECK (public.is_manager());

DROP POLICY IF EXISTS "Authorized managers view audit logs" ON public.audit_logs;
CREATE POLICY "Authorized managers view audit logs"
    ON public.audit_logs
    FOR SELECT
    TO authenticated
    USING (public.is_manager());

DROP POLICY IF EXISTS "Authorized managers insert audit logs" ON public.audit_logs;
CREATE POLICY "Authorized managers insert audit logs"
    ON public.audit_logs
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_manager());

-- Enable Realtime broadcasts for orders & audit_logs (only authorized managers receive events under RLS)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'orders'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'audit_logs'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.audit_logs;
    END IF;
END
$$;
