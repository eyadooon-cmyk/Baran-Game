
create table if not exists public.admin_treasury_entries (
  id uuid primary key default gen_random_uuid(),
  entry_type text not null,
  title text not null check (length(btrim(title)) between 2 and 160),
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('USD','SYP')),
  reference text,
  notes text not null default '',
  created_by uuid not null,
  created_at timestamptz not null default now()
);
alter table public.admin_treasury_entries drop constraint if exists admin_treasury_entries_entry_type_check;
alter table public.admin_treasury_entries add constraint admin_treasury_entries_entry_type_check
 check(entry_type in ('opening_balance','capital_in','capital_out','cash_in','cash_out','transfer_in','transfer_out','correction_in','correction_out'));
create unique index if not exists admin_treasury_one_opening_per_currency on public.admin_treasury_entries(currency) where entry_type='opening_balance';
create index if not exists admin_treasury_entries_created_at_idx on public.admin_treasury_entries(created_at desc);
alter table public.admin_treasury_entries enable row level security;
revoke all on public.admin_treasury_entries from anon,authenticated;
grant all on public.admin_treasury_entries to service_role;

create or replace function public.admin_treasury_data(p_admin_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_result jsonb;
begin
 if not exists(select 1 from public.admin_users where user_id=p_admin_id) then raise exception 'Administrator access required'; end if;
 select jsonb_build_object(
  'balances',coalesce((
   select jsonb_agg(jsonb_build_object('currency',c.currency,'balance',a.balance,'inflows',a.inflows,'outflows',a.outflows,'today_inflows',a.today_inflows,'today_outflows',a.today_outflows) order by c.currency)
   from (values ('USD'::text),('SYP'::text)) c(currency)
   cross join lateral (
    select
     coalesce(sum(case when e.entry_type in ('opening_balance','capital_in','cash_in','transfer_in','correction_in') then e.amount else -e.amount end),0) as balance,
     coalesce(sum(e.amount) filter(where e.entry_type in ('opening_balance','capital_in','cash_in','transfer_in','correction_in')),0) as inflows,
     coalesce(sum(e.amount) filter(where e.entry_type in ('capital_out','cash_out','transfer_out','correction_out')),0) as outflows,
     coalesce(sum(e.amount) filter(where e.created_at>=date_trunc('day',now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus' and e.entry_type in ('opening_balance','capital_in','cash_in','transfer_in','correction_in')),0) as today_inflows,
     coalesce(sum(e.amount) filter(where e.created_at>=date_trunc('day',now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus' and e.entry_type in ('capital_out','cash_out','transfer_out','correction_out')),0) as today_outflows
    from public.admin_treasury_entries e where e.currency=c.currency
   ) a
  ),'[]'::jsonb),
  'entries',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from
   (select id,entry_type,title,amount,currency,reference,notes,created_at from public.admin_treasury_entries order by created_at desc limit 150)x),'[]'::jsonb)
 ) into v_result;
 return v_result;
end;
$$;

create or replace function public.admin_treasury_add(p_admin_id uuid,p_entry_type text,p_title text,p_amount numeric,p_currency text,p_reference text default null,p_notes text default '')
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_row public.admin_treasury_entries%rowtype;
begin
 if not exists(select 1 from public.admin_users where user_id=p_admin_id) then raise exception 'Administrator access required'; end if;
 if p_entry_type not in ('opening_balance','capital_in','capital_out','cash_in','cash_out','transfer_in','transfer_out','correction_in','correction_out') then raise exception 'Invalid treasury entry type'; end if;
 if p_currency not in ('USD','SYP') then raise exception 'Invalid currency'; end if;
 if p_title is null or length(btrim(p_title)) not between 2 and 160 then raise exception 'Invalid title'; end if;
 if p_amount is null or p_amount<=0 or p_amount>999999999999 then raise exception 'Invalid amount'; end if;
 if p_entry_type='opening_balance' and exists(select 1 from public.admin_treasury_entries where currency=p_currency and entry_type='opening_balance') then raise exception 'Opening balance already recorded for this currency'; end if;
 insert into public.admin_treasury_entries(entry_type,title,amount,currency,reference,notes,created_by)
 values(p_entry_type,btrim(p_title),round(p_amount,2),p_currency,nullif(btrim(coalesce(p_reference,'')),''),btrim(coalesce(p_notes,'')),p_admin_id)
 returning * into v_row;
 insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details,actor_type)
 values(p_admin_id,'treasury_entry_created','admin_treasury_entry',v_row.id::text,jsonb_build_object('entry_type',v_row.entry_type,'title',v_row.title,'amount',v_row.amount,'currency',v_row.currency,'reference',v_row.reference),'admin');
 return jsonb_build_object('id',v_row.id,'entry_type',v_row.entry_type,'amount',v_row.amount,'currency',v_row.currency,'created_at',v_row.created_at);
end;
$$;
revoke all on function public.admin_treasury_data(uuid) from public,anon,authenticated;
revoke all on function public.admin_treasury_add(uuid,text,text,numeric,text,text,text) from public,anon,authenticated;
grant execute on function public.admin_treasury_data(uuid) to service_role;
grant execute on function public.admin_treasury_add(uuid,text,text,numeric,text,text,text) to service_role;
