-- ============================================================================
-- Migration: 00017_security_and_notifications_hardening.sql
-- Description:
--   1. H-02: Atomic & admin-guarded publish_period RPC
--   2. H-01: Idempotent notifications per period (period_id + unique index)
--   3. M-03: Restrict audit_logs INSERT policy to admins only (triggers bypass via SECURITY DEFINER)
--   4. Hardening handle_new_user() with explicit search_path & performance composite indexes
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. H-02: Hardened atomic RPC publish_period(p_period_id, p_run_id)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.publish_period(
  p_period_id UUID,
  p_run_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period_status public.period_status;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  -- Lock period row to serialize concurrent publication attempts
  SELECT status
    INTO v_period_status
  FROM public.scholarship_periods
  WHERE id = p_period_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Periode tidak ditemukan.';
  END IF;

  IF v_period_status <> 'calculated' THEN
    RAISE EXCEPTION 'Periode tidak dapat dipublikasikan dari status saat ini (%).', v_period_status;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.calculation_runs cr
    WHERE cr.id = p_run_id
      AND cr.period_id = p_period_id
      AND cr.tipe = 'official'
  ) THEN
    RAISE EXCEPTION 'Perhitungan resmi tidak ditemukan untuk periode ini.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.calculation_results cr
    WHERE cr.run_id = p_run_id
  ) THEN
    RAISE EXCEPTION 'Kalkulasi resmi belum memiliki hasil untuk dipublikasikan.';
  END IF;

  UPDATE public.applications a
  SET status = CASE
      WHEN cr.lolos THEN 'passed'::public.application_status
      ELSE 'not_passed'::public.application_status
    END,
    updated_at = now()
  FROM public.calculation_results cr
  WHERE cr.run_id = p_run_id
    AND cr.application_id = a.id
    AND a.period_id = p_period_id;

  UPDATE public.scholarship_periods
  SET status = 'published',
      updated_at = now()
  WHERE id = p_period_id
    AND status = 'calculated';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Periode sudah dipublikasikan oleh proses lain.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_period(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.publish_period(UUID, UUID) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. H-01: Notifications per-period tracking & idempotency
-- ---------------------------------------------------------------------------
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS period_id UUID REFERENCES public.scholarship_periods(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_user_period_jenis
  ON public.notifications(user_id, period_id, jenis)
  WHERE period_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_period_jenis_created
  ON public.notifications(period_id, jenis, created_at DESC);

-- ---------------------------------------------------------------------------
-- 3. M-03: Restrict manual audit_logs inserts to admin role only
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS audit_logs_insert_authenticated ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_insert_admin ON public.audit_logs;

CREATE POLICY audit_logs_insert_admin ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

-- ---------------------------------------------------------------------------
-- 4. Harden handle_new_user() & add composite performance indexes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, nama)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'nama', ''));

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'student');

  RETURN NEW;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_applications_period_status
  ON public.applications(period_id, status);

CREATE INDEX IF NOT EXISTS idx_calculation_runs_period_tipe_created
  ON public.calculation_runs(period_id, tipe, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_app_status
  ON public.documents(application_id, status_verifikasi);
