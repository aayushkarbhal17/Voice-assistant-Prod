-- ============================================================================
-- Aura Skincare / Sam AI Voice Agent — Live Manager Escalations & Handoff
-- Run in Supabase SQL Editor after 001_supabase_orders_schema.sql.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.manager_escalations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_name TEXT,
    customer_phone TEXT,
    order_number TEXT,
    issue_summary TEXT NOT NULL,
    escalation_reason TEXT NOT NULL,
    customer_consent BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'Pending' CHECK (
        status IN ('Pending', 'Calling', 'Connected', 'Failed', 'Resolved')
    ),
    manager_phone TEXT NOT NULL,
    call_session_id TEXT NOT NULL,
    telephony_call_sid TEXT,
    call_outcome TEXT,
    resolution_notes TEXT,
    connected_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_manager_escalations_status ON public.manager_escalations (status);
CREATE INDEX IF NOT EXISTS idx_manager_escalations_call_session ON public.manager_escalations (call_session_id);
CREATE INDEX IF NOT EXISTS idx_manager_escalations_created_desc ON public.manager_escalations (created_at DESC);

-- Prevent duplicate active escalations for the same active voice session
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_escalation_per_session
    ON public.manager_escalations (call_session_id)
    WHERE status IN ('Pending', 'Calling', 'Connected');

CREATE OR REPLACE FUNCTION public.touch_manager_escalations_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_manager_escalations_updated_at ON public.manager_escalations;
CREATE TRIGGER trg_manager_escalations_updated_at
BEFORE UPDATE ON public.manager_escalations
FOR EACH ROW
EXECUTE FUNCTION public.touch_manager_escalations_updated_at();

ALTER TABLE public.manager_escalations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authorized managers manage escalations" ON public.manager_escalations;
CREATE POLICY "Authorized managers manage escalations"
    ON public.manager_escalations
    FOR ALL
    TO authenticated
    USING (public.is_manager())
    WITH CHECK (public.is_manager());

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'manager_escalations'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.manager_escalations;
    END IF;
END
$$;
