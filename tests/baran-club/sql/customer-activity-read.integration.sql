\\set ON_ERROR_STOP on
-- Customer activity RPC authorization, sanitization, and cursor pagination.
-- Runs only after recovery-due-award.integration.sql in disposable PostgreSQL.

do $$
begin
  if has_function_privilege('authenticated',
      'public.baran_club_get_my_activity(integer,timestamp with time zone,uuid)','EXECUTE') is not true then
    raise exception 'FAIL: authenticated role cannot execute customer activity read';
  end if;
  if has_function_privilege('anon',
      'public.baran_club_get_my_activity(integer,timestamp with time zone,uuid)','EXECUTE') then
    raise exception 'FAIL: anon role can execute customer activity read';
  end if;
  if has_table_privilege('authenticated','baran_club_private.ledger','SELECT')
     or has_table_privilege('authenticated','baran_club_private.recovery_due_events','SELECT') then
    raise exception 'FAIL: authenticated role has direct private ledger access';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
set role authenticated;
do $activity$
declare
  v_first jsonb;
  v_second jsonb;
  v_other jsonb;
  v_cursor timestamptz;
  v_cursor_id uuid;
  v_seen integer;
  v_all text;
begin
  v_first:=public.baran_club_get_my_activity(2,null,null);
  if v_first->>'status'<>'ok'
     or jsonb_array_length(v_first->'items')<>2
     or (v_first->>'has_more')::boolean is not true then
    raise exception 'FAIL: first customer activity page is invalid: %',v_first;
  end if;

  v_cursor:=(v_first->'next_cursor'->>'occurred_at')::timestamptz;
  v_cursor_id:=(v_first->'next_cursor'->>'event_id')::uuid;
  if v_cursor is null or v_cursor_id is null then
    raise exception 'FAIL: next activity cursor is missing';
  end if;

  v_second:=public.baran_club_get_my_activity(2,v_cursor,v_cursor_id);
  if jsonb_array_length(v_second->'items')<>1
     or (v_second->>'has_more')::boolean is not false
     or jsonb_typeof(v_second->'next_cursor')<>'null' then
    raise exception 'FAIL: second customer activity page is invalid: %',v_second;
  end if;

  select count(*) into v_seen
    from jsonb_array_elements(v_first->'items') a
    join jsonb_array_elements(v_second->'items') b
      on a->>'event_id'=b->>'event_id';
  if v_seen<>0 then
    raise exception 'FAIL: activity cursor returned a duplicate event';
  end if;

  v_all:=v_first::text||v_second::text;
  if v_all not like '%recovery_due%' or v_all not like '%recovery_offset%' then
    raise exception 'FAIL: recovery due creation/offset events are missing: %',v_all;
  end if;
  if v_all like '%source_event_key%' or v_all like '%order_id%' or v_all like '%supplier%' then
    raise exception 'FAIL: internal event metadata leaked to customer: %',v_all;
  end if;

  -- A different authenticated customer sees only their own activity.
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);
  v_other:=public.baran_club_get_my_activity(20,null,null);
  if jsonb_array_length(v_other->'items')<>1 then
    raise exception 'FAIL: customer activity scope leaked another member record: %',v_other;
  end if;

  -- No authenticated identity must fail closed.
  perform set_config('request.jwt.claim.sub','',false);
  begin
    perform public.baran_club_get_my_activity(20,null,null);
    raise exception 'FAIL: anonymous activity read was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: anonymous activity read was accepted' then raise; end if;
    if sqlerrm not like '%authenticated customer session is required%' then raise; end if;
  end;
end;
$activity$;
reset role;

select 'BARAN CLUB customer activity read integration: PASS' as result;
