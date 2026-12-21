-- Read-only verification after the combined HomsCard proposal bundle is applied.
DO $verify$
DECLARE
  v_signature text;
  v_oid oid;
  v_security_definer boolean;
  v_signatures text[] := ARRAY[
    'public.baran_homscard_selected_purchase_allows(text)',
    'public.baran_admin_set_freefire_launch(boolean,uuid,text)',
    'public.baran_admin_homscard_execution_snapshot()',
    'public.baran_admin_set_homscard_execution(boolean,uuid,text)',
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)'
  ];
BEGIN
  IF to_regprocedure('public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: cache-priced legacy six-argument HomsCard checkout overload still exists';
  END IF;

  FOREACH v_signature IN ARRAY v_signatures LOOP
    v_oid := to_regprocedure(v_signature);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'FAIL: required HomsCard function signature missing: %',v_signature;
    END IF;

    SELECT p.prosecdef INTO v_security_definer
      FROM pg_proc p WHERE p.oid=v_oid;

    IF v_security_definer IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'FAIL: SECURITY DEFINER missing on %',v_signature;
    END IF;

    IF has_function_privilege('anon',v_oid,'EXECUTE')
       OR has_function_privilege('authenticated',v_oid,'EXECUTE')
       OR NOT has_function_privilege('service_role',v_oid,'EXECUTE')
       OR EXISTS (
         SELECT 1
           FROM pg_proc p
           CROSS JOIN LATERAL aclexplode(p.proacl) a
          WHERE p.oid=v_oid
            AND a.privilege_type='EXECUTE'
            AND a.grantee NOT IN (p.proowner,'service_role'::regrole::oid)
       ) THEN
      RAISE EXCEPTION 'FAIL: unexpected function ACL on %',v_signature;
    END IF;
  END LOOP;
END;
$verify$;

SELECT 'PASS: five candidate HomsCard functions exist as SECURITY DEFINER and are executable only by service_role (plus owner); legacy cache-priced checkout overload is absent.' AS result;
