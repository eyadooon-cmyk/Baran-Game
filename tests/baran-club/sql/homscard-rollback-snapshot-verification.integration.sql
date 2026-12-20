-- Read-only verification after applying the exact production rollback snapshot in disposable PostgreSQL.
DO $verify$
DECLARE
  v_signature text;
  v_oid oid;
  v_def text;
  v_signatures text[] := ARRAY[
    'public.baran_homscard_selected_purchase_allows(text)',
    'public.baran_admin_set_freefire_launch(boolean,uuid,text)',
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)',
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)'
  ];
BEGIN
  FOREACH v_signature IN ARRAY v_signatures LOOP
    v_oid := to_regprocedure(v_signature);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'FAIL: rollback did not restore %',v_signature;
    END IF;
    IF NOT (SELECT prosecdef FROM pg_proc WHERE oid=v_oid) THEN
      RAISE EXCEPTION 'FAIL: rollback lost SECURITY DEFINER on %',v_signature;
    END IF;
    IF has_function_privilege('anon',v_oid,'EXECUTE')
       OR has_function_privilege('authenticated',v_oid,'EXECUTE')
       OR NOT has_function_privilege('service_role',v_oid,'EXECUTE')
       OR EXISTS (
         SELECT 1 FROM pg_proc p
         CROSS JOIN LATERAL aclexplode(p.proacl) a
         WHERE p.oid=v_oid AND a.privilege_type='EXECUTE'
           AND a.grantee NOT IN (p.proowner,'service_role'::regrole::oid)
       ) THEN
      RAISE EXCEPTION 'FAIL: rollback ACL is not service_role-only for %',v_signature;
    END IF;
  END LOOP;

  v_def := pg_get_functiondef('public.baran_homscard_selected_purchase_allows(text)'::regprocedure);
  IF position('scope=''game''' in lower(v_def))>0 THEN
    RAISE EXCEPTION 'FAIL: rollback did not restore the original three-scope purchase helper';
  END IF;

  v_def := lower(pg_get_functiondef('public.baran_admin_set_freefire_launch(boolean,uuid,text)'::regprocedure));
  IF position('execution_enabled=false' in replace(v_def,' ',''))=0
     OR position('(''game'',''pubg'',false)' in replace(v_def,' ',''))=0
     OR position('(''game'',''jawaker'',false)' in replace(v_def,' ',''))=0 THEN
    RAISE EXCEPTION 'FAIL: rollback did not restore the exact original broad Free Fire stop behavior';
  END IF;

  IF to_regprocedure('public.baran_admin_set_homscard_execution(boolean,uuid,text)') IS NOT NULL
     OR to_regprocedure('public.baran_admin_homscard_execution_snapshot()') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: candidate-only HomsCard execution RPCs remain after rollback';
  END IF;
END;
$verify$;

SELECT 'PASS: rollback restored all four production RPC definitions and service-role-only ACLs, and removed the two candidate-only RPCs.' AS result;
