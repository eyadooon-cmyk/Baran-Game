
do $fix$
declare v_oid oid; v_def text;
begin
  for v_oid in
    select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prokind='f'
      and p.proname in ('baran_award_order_loyalty_points','baro_award_manual_order_loyalty_points')
  loop
    v_def:=pg_get_functiondef(v_oid);
    v_def:=replace(v_def,
      'Safety cap: reward value cannot exceed 10% of realized gross profit.',
      'Safety cap: with 1,000 points worth $0.10, reward value cannot exceed 1% of realized gross profit.');
    execute v_def;
  end loop;
end
$fix$;
