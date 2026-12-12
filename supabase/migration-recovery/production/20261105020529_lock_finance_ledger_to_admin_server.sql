create policy admin_finance_entries_deny_client_access
on public.admin_finance_entries
for all
to anon, authenticated
using (false)
with check (false);