-- Integration checks for independent purchase controls.
-- Run after 20261201000100_independent_purchase_controls.sql in an isolated test database.

do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from private.baran_purchase_controls
  where enabled = true;
  if v_count <> 0 then
    raise exception 'Purchase controls must all default to OFF; found % enabled', v_count;
  end if;

  if (select count(*) from private.baran_purchase_controls) <> 10 then
    raise exception 'Expected exactly 10 seeded controls (store, supplier, 3 games, 5 Free Fire SKUs)';
  end if;

  if public.baran_purchase_control_allows('freefire','homscard','95') then
    raise exception 'Free Fire SKU 95 must remain blocked by default';
  end if;
  if public.baran_purchase_control_allows('pubg','homscard','95') then
    raise exception 'Cross-game product key must not pass';
  end if;
  if public.baran_purchase_control_allows('freefire','other-supplier','95') then
    raise exception 'Unapproved supplier must not pass';
  end if;
  if public.baran_purchase_control_allows('freefire','homscard','483') then
    raise exception 'Membership SKU 483 must never be in the allowed control set';
  end if;

  if has_function_privilege('anon','public.baran_set_purchase_control(text,text,boolean,text,uuid)','execute')
     or has_function_privilege('authenticated','public.baran_set_purchase_control(text,text,boolean,text,uuid)','execute') then
    raise exception 'Client roles must not execute the purchase-control mutation RPC';
  end if;
end;
$$;
