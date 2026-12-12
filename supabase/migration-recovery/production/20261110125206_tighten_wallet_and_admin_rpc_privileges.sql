
revoke all on function public.admin_review_deposit(uuid,text,uuid) from public, anon;
revoke all on function public.baran_staff_find_user(text) from public, anon;
revoke all on function public.baran_staff_list() from public, anon;
revoke all on function public.baran_staff_set_moderator(text,boolean) from public, anon;

revoke insert, update, delete, truncate, references, trigger
on table public.wallets, public.wallet_transactions, public.wallet_transfers,
         public.wallet_exchange_transactions, public.wallet_exchange_settings
from anon, authenticated;

revoke update, delete, truncate, references, trigger
on table public.deposit_requests
from anon, authenticated;

grant select on table public.wallet_transactions to authenticated;
