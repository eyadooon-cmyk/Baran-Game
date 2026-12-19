-- Candidate only: NOT a deployable migration.
-- Read-only exact-match resolver for HomsCard attempt identity.
-- Returns one row only when exactly one attempt matches all three supplied identifiers.
-- No INSERT/UPDATE/DELETE, locks, supplier calls, financial operations, or side effects.
CREATE OR REPLACE FUNCTION public.baran_resolve_homscard_attempt_identity(
  p_order_id uuid,
  p_supplier_id uuid,
  p_supplier_uuid uuid
)
RETURNS TABLE(attempt_id uuid, order_id uuid, supplier_id uuid, supplier_order_uuid uuid)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT
    (array_agg(a.id))[1],
    (array_agg(a.order_id))[1],
    (array_agg(a.supplier_id))[1],
    (array_agg(a.supplier_order_uuid))[1]
  FROM private.baran_supplier_order_attempts a
  WHERE coalesce(auth.jwt()->>'role','') = 'service_role'
    AND p_order_id IS NOT NULL
    AND p_supplier_id IS NOT NULL
    AND p_supplier_uuid IS NOT NULL
    AND a.order_id = p_order_id
    AND a.supplier_id = p_supplier_id
    AND a.supplier_order_uuid = p_supplier_uuid
  HAVING count(*) = 1;
$function$;

REVOKE ALL ON FUNCTION public.baran_resolve_homscard_attempt_identity(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.baran_resolve_homscard_attempt_identity(uuid,uuid,uuid) TO service_role;
GRANT SELECT (id, order_id, supplier_id, supplier_order_uuid) ON private.baran_supplier_order_attempts TO service_role;
