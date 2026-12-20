\set ON_ERROR_STOP on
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
  v_page jsonb;
  v_other jsonb;
  v_cursor timestamptz:=null;
  v_cursor_id uuid:=null;
  v_seen_ids text[]:='{}';
  v_event_id text;
  v_item jsonb;
  v_page_count integer:=0;
  v_all text:='';
begin
  loop
    v_page:=public.baran_club_get_my_activity(2,v_cursor,v_cursor_id);
    v_page_count:=v_page_count+1;
    if v_page_count>20 then
      raise exception 'FAIL: customer activity pagination did not terminate';
    end if;
    if v_page->>'status'<>'ok'
       or jsonb_array_length(v_page->'items')=0 then
      raise exception 'FAIL: customer activity page is empty or invalid: %',v_page;
    end if;

    for v_item in select value from jsonb_array_elements(v_page->'items')
    loop
      v_event_id:=v_item->>'event_id';
      if v_event_id is null or v_event_id=any(v_seen_ids) then
        raise exception 'FAIL: customer activity pagination returned missing or duplicate event id: %',v_item;
      end if;
      v_seen_ids:=array_append(v_seen_ids,v_event_id);
    end loop;
    v_all:=v_all||v_page::text;

    if (v_page->>'has_more')::boolean is true then
      v_cursor:=(v_page->'next_cursor'->>'occurred_at')::timestamptz;
      v_cursor_id:=(v_page->'next_cursor'->>'event_id')::uuid;
      if v_cursor is null or v_cursor_id is null then
        raise exception 'FAIL: next activity cursor is missing: %',v_page;
      end if;
    else
      if jsonb_typeof(v_page->'next_cursor')<>'null' then
        raise exception 'FAIL: terminal activity page unexpectedly returned a cursor: %',v_page;
      end if;
      exit;
    end if;
  end loop;

  if cardinality(v_seen_ids)<3 then
    raise exception 'FAIL: pagination fixture did not cover multiple activity pages: %',v_seen_ids;
  end if;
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
