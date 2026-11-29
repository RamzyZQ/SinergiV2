-- ============================================================================
-- Seed file: supabase/seed.sql
-- Minimal idempotent seed for local `supabase db reset`.
-- Note: Admin accounts are provisioned through Supabase Auth signup + user_roles.
-- ============================================================================

DO $$
BEGIN
  -- Keep seed idempotent across repeated `supabase db reset` runs.
  IF to_regclass('public.scholarship_periods') IS NOT NULL THEN
    RAISE NOTICE 'SINERGI local database ready.';
  END IF;
END
$$;
