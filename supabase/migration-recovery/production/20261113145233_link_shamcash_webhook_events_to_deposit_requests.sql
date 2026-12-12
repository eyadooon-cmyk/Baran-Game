alter table private.baran_payment_events
  add column if not exists deposit_request_id uuid references public.deposit_requests(id) on delete set null;

create unique index if not exists baran_payment_events_deposit_request_id_uidx
  on private.baran_payment_events (deposit_request_id)
  where deposit_request_id is not null;

create or replace function public.baran_link_shamcash_event_to_deposit_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.payment_method <> 'sham_cash'
     or new.transfer_reference is null
     or new.transfer_reference !~ '^[0-9]{1,30}$'
     or new.currency not in ('SYP','USD')
     or new.amount is null then
    return new;
  end if;

  update private.baran_payment_events e
     set deposit_request_id = new.id
   where e.provider_key = 'sham_cash'
     and e.deposit_request_id is null
     and e.safe_details->>'transaction_id' = new.transfer_reference
     and upper(coalesce(e.safe_details->>'currency','')) = new.currency
     and coalesce(e.safe_details->>'direction','') = 'incoming'
     and coalesce(e.safe_details->>'amount','') ~ '^[0-9]+(\\.[0-9]+)?$'
     and (e.safe_details->>'amount')::numeric = new.amount;

  return new;
end;
$function$;

revoke all on function public.baran_link_shamcash_event_to_deposit_request() from public, anon, authenticated;

drop trigger if exists baran_link_shamcash_event_after_deposit_insert on public.deposit_requests;
create trigger baran_link_shamcash_event_after_deposit_insert
after insert on public.deposit_requests
for each row execute function public.baran_link_shamcash_event_to_deposit_request();