do $do$ declare ddl text; begin
  ddl := pg_get_functiondef('public.baro_manual_finance_entry_atomic(uuid,uuid,text,text,numeric,text,numeric,text,text,text)'::regprocedure);
  if position($old$  if p_entry_type='opening_balance' and exists (
    select 1 from public.baro_manual_finance_entries
    where currency=p_currency and entry_type='opening_balance' and status='posted'
  ) then
    raise exception using errcode='23505',message='تم تسجيل الرصيد الافتتاحي لهذه العملة مسبقاً.';
  end if;
$old$ in ddl)=0 then raise exception 'Expected opening-balance guard was not found'; end if;
  ddl := replace(ddl, $old$  if p_entry_type='opening_balance' and exists (
    select 1 from public.baro_manual_finance_entries
    where currency=p_currency and entry_type='opening_balance' and status='posted'
  ) then
    raise exception using errcode='23505',message='تم تسجيل الرصيد الافتتاحي لهذه العملة مسبقاً.';
  end if;
$old$, '');
  execute ddl;
end $do$;