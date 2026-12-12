do $migration$
declare
  v_definition text;
begin
  v_definition := pg_get_functiondef('public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text)'::regprocedure);
  if (length(v_definition) - length(replace(v_definition, 'next_retry_at=now()+interval ''5 minutes''', ''))) <> length('next_retry_at=now()+interval ''5 minutes''') then
    raise exception 'Expected exactly one five-minute reconciliation delay in baran_supplier_finalize_order';
  end if;
  v_definition := replace(v_definition, 'next_retry_at=now()+interval ''5 minutes''', 'next_retry_at=now()+interval ''1 minute''');
  execute v_definition;
end;
$migration$;