-- Allow anonymous clients to query the notifications endpoint without a PostgREST
-- permission error. RLS remains enabled and there is intentionally NO anon policy,
-- so anonymous users still receive zero rows. Authenticated users retain the
-- existing recipient_id = auth.uid() policy.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'baran_notifications'
      AND c.relrowsecurity = true
  ) THEN
    RAISE EXCEPTION 'Refusing anon SELECT grant: RLS is not enabled on public.baran_notifications';
  END IF;
END;
$$;

GRANT SELECT ON TABLE public.baran_notifications TO anon;
