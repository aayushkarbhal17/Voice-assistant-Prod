-- ============================================================================
-- Aura Skincare / Aria AI Voice Agent — Migration 004
-- Adds:
--   1. Authoritative `public.products` catalog table (with RLS + initial seed)
--   2. Cancellation & idempotency columns on `public.orders`
--   3. Allows 'aria' in `public.audit_logs.actor_role` check constraint
-- Safe & idempotent: can be run repeatedly in Supabase SQL Editor.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Products Catalog Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sku TEXT UNIQUE NOT NULL,
    name TEXT UNIQUE NOT NULL,
    category TEXT NOT NULL DEFAULT 'Skincare',
    price_inr NUMERIC(10, 2) NOT NULL CHECK (price_inr >= 0),
    stock_quantity INTEGER NOT NULL DEFAULT 50 CHECK (stock_quantity >= 0),
    is_available BOOLEAN NOT NULL DEFAULT true,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_available ON public.products (is_available);

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authorized managers manage products" ON public.products;
CREATE POLICY "Authorized managers manage products"
    ON public.products
    FOR ALL
    TO authenticated
    USING (public.is_manager())
    WITH CHECK (public.is_manager());

INSERT INTO public.products (sku, name, category, price_inr, stock_quantity, is_available, description)
VALUES
    ('AURA-SKU-01', 'Vitamin C Serum (30ml)', 'Serums', 699, 50, true, 'Brightening 15% Vitamin C antioxidant serum for daily glow.'),
    ('AURA-SKU-02', 'Hydrating Sunscreen SPF 50', 'Sun Care', 499, 50, true, 'Lightweight broad-spectrum PA++++ sunscreen with hyaluronic acid.'),
    ('AURA-SKU-03', 'Green Tea Face Wash + Toner', 'Cleansers', 850, 40, true, 'Gentle clarifying green tea cleanser and balancing toner duo.'),
    ('AURA-SKU-04', 'Night Repair Cream', 'Moisturizers', 1250, 35, true, 'Ceramide & peptide overnight barrier recovery cream.'),
    ('AURA-SKU-05', 'Skincare Gift Box', 'Gift Sets', 2799, 25, true, 'Curated luxury skincare hamper with gift wrapping.'),
    ('AURA-SKU-06', 'Rose Toner (glass bottle)', 'Toners', 450, 45, true, 'Alcohol-free steam-distilled rose water mist in a glass bottle.')
ON CONFLICT (name) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Cancellation & Idempotency Fields on `public.orders`
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
    ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_orders_idempotency_key
    ON public.orders (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3. Allow 'aria' actor_role alongside legacy 'sam' in `public.audit_logs`
-- ----------------------------------------------------------------------------
ALTER TABLE public.audit_logs DROP CONSTRAINT IF EXISTS audit_logs_actor_role_check;
ALTER TABLE public.audit_logs
    ADD CONSTRAINT audit_logs_actor_role_check
    CHECK (actor_role IN ('manager', 'aria', 'sam', 'system'));
