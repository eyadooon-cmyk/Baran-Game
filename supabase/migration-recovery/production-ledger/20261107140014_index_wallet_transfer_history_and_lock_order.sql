
create index if not exists wallet_transfers_sender_created_idx
  on public.wallet_transfers(sender_id,created_at desc);
create index if not exists wallet_transfers_recipient_created_idx
  on public.wallet_transfers(recipient_id,created_at desc);

create or replace function public.baran_transfer_wallet(
  p_request_id uuid,
  p_recipient_id uuid,
  p_amount numeric,
  p_currency text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  sender_balance numeric;
  sender_name text;
  note_value text := nullif(btrim(coalesce(p_note,'')),'');
  existing public.wallet_transfers%rowtype;
  transfer_row public.wallet_transfers%rowtype;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_request_id is null or p_recipient_id is null or p_recipient_id = actor then
    raise exception 'بيانات التحويل غير صحيحة.';
  end if;
  if p_currency not in ('USD','SYP') then raise exception 'العملة غير مدعومة.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000000000 then
    raise exception 'أدخل مبلغاً صحيحاً.';
  end if;
  if p_currency = 'USD' and p_amount <> round(p_amount,2) then
    raise exception 'مبلغ الدولار يجب ألا يتجاوز منزلتين عشريتين.';
  end if;
  if p_currency = 'SYP' and p_amount <> trunc(p_amount) then
    raise exception 'مبلغ الليرة السورية يجب أن يكون عدداً صحيحاً.';
  end if;
  if note_value is not null and char_length(note_value) > 120 then raise exception 'الملاحظة طويلة جداً.'; end if;
  if not exists (select 1 from auth.users u where u.id = p_recipient_id and u.deleted_at is null) then
    raise exception 'حساب المستلم غير موجود.';
  end if;

  -- Create missing wallet rows in a stable order before acquiring row locks.
  insert into public.wallets(user_id,balance_usd,balance_syp)
  select wallet_user,0,0
  from unnest(array[actor,p_recipient_id]) as wallet_user
  order by wallet_user
  on conflict (user_id) do nothing;

  perform 1 from public.wallets
  where user_id in (actor,p_recipient_id)
  order by user_id
  for update;

  -- Check idempotency only after the sender row lock has serialized concurrent retries.
  select * into existing from public.wallet_transfers
  where id = p_request_id and sender_id = actor;
  if found then
    if existing.recipient_id <> p_recipient_id or existing.amount <> p_amount or
       existing.currency <> p_currency or coalesce(existing.note,'') <> coalesce(note_value,'') then
      raise exception 'رقم العملية مستخدم لعملية تحويل مختلفة.';
    end if;
    return jsonb_build_object('success',true,'transfer_id',existing.id,'amount',existing.amount,
      'currency',existing.currency,'duplicate',true);
  end if;

  select case when p_currency = 'USD' then balance_usd else balance_syp end
    into sender_balance from public.wallets where user_id = actor;
  if sender_balance < p_amount then raise exception 'رصيدك غير كافٍ لإتمام التحويل.'; end if;

  if p_currency = 'USD' then
    update public.wallets set balance_usd = balance_usd - p_amount where user_id = actor;
    update public.wallets set balance_usd = balance_usd + p_amount where user_id = p_recipient_id;
  else
    update public.wallets set balance_syp = balance_syp - p_amount where user_id = actor;
    update public.wallets set balance_syp = balance_syp + p_amount where user_id = p_recipient_id;
  end if;

  select coalesce(nullif(btrim(p.full_name),''), split_part(u.email,'@',1))
    into sender_name from auth.users u left join public.profiles p on p.id=u.id where u.id=actor;

  insert into public.wallet_transfers(id,sender_id,recipient_id,amount,currency,note)
  values(p_request_id,actor,p_recipient_id,p_amount,p_currency,note_value)
  returning * into transfer_row;

  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
  values
    (actor,p_amount,p_currency,'transfer_sent','تحويل صادر · مرجع ' || left(p_request_id::text,8)),
    (p_recipient_id,p_amount,p_currency,'transfer_received',
      'حوالة واردة من ' || coalesce(sender_name,'مستخدم') || ' · مرجع ' || left(p_request_id::text,8));

  insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
  values(p_recipient_id,'customer','wallet_transfer','وصلتك حوالة جديدة',
    'حوّل لك ' || coalesce(sender_name,'مستخدم Baran Game') || ' مبلغ ' ||
    case when p_currency='USD' then to_char(p_amount,'FM999999999999990.00') || ' $'
         else to_char(p_amount,'FM999999999999990') || ' ل.س' end ||
    case when note_value is not null then ' · ' || note_value else '' end,
    'wallet_transfer',p_request_id);

  return jsonb_build_object('success',true,'transfer_id',transfer_row.id,'amount',transfer_row.amount,
    'currency',transfer_row.currency,'duplicate',false);
end;
$$;
revoke all on function public.baran_transfer_wallet(uuid,uuid,numeric,text,text) from public, anon;
grant execute on function public.baran_transfer_wallet(uuid,uuid,numeric,text,text) to authenticated;
