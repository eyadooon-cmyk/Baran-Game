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
     and coalesce(e.safe_details->>'amount','') ~ '^[0-9]+([.][0-9]+)?$'
     and (e.safe_details->>'amount')::numeric = new.amount;

  return new;
end;
$function$;
revoke all on function public.baran_link_shamcash_event_to_deposit_request() from public, anon, authenticated;