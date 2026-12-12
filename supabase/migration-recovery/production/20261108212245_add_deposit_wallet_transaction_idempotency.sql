
begin;

create schema if not exists baran_private_backup;
revoke all on schema baran_private_backup from public, anon, authenticated;

create table if not exists baran_private_backup.wallet_transactions_before_deposit_idem_20261109 as
select * from public.wallet_transactions;

create table if not exists baran_private_backup.admin_review_deposit_before_idem_20261109 as
select pg_get_functiondef('public.admin_review_deposit(uuid,text,uuid)'::regprocedure) as definition;

alter table public.wallet_transactions
  add column if not exists deposit_request_id uuid;

update public.wallet_transactions wt
set deposit_request_id = (
  coalesce(
    (regexp_match(wt.description, 'deposit request ([0-9a-f-]{36})', 'i'))[1],
    (regexp_match(wt.description, 'الطلب ([0-9a-f-]{36})', 'i'))[1]
  )
)::uuid
where wt.deposit_request_id is null
  and wt.description is not null
  and (
    wt.description ~* 'deposit request [0-9a-f-]{36}'
    or wt.description ~* 'الطلب [0-9a-f-]{36}'
  );

alter table public.wallet_transactions
  add constraint wallet_transactions_deposit_request_id_fkey
  foreign key (deposit_request_id)
  references public.deposit_requests(id)
  on delete restrict;

create unique index wallet_transactions_one_deposit_request_per_type
  on public.wallet_transactions(deposit_request_id, transaction_type)
  where deposit_request_id is not null;

create or replace function public.link_wallet_transaction_to_deposit_request()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_request_text text;
begin
  if new.deposit_request_id is null and new.description is not null then
    v_request_text := coalesce(
      (regexp_match(new.description, 'deposit request ([0-9a-f-]{36})', 'i'))[1],
      (regexp_match(new.description, 'الطلب ([0-9a-f-]{36})', 'i'))[1]
    );
    if v_request_text is not null then
      new.deposit_request_id := v_request_text::uuid;
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists wallet_transactions_link_deposit_request on public.wallet_transactions;
create trigger wallet_transactions_link_deposit_request
before insert on public.wallet_transactions
for each row
execute function public.link_wallet_transaction_to_deposit_request();

commit;
