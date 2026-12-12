
create policy "deny_client_access"
on private.baran_auto_support_secret
for all to anon, authenticated
using (false) with check (false);

create policy "deny_client_access"
on private.baran_auto_support_settings
for all to anon, authenticated
using (false) with check (false);

create policy "deny_client_access"
on private.baran_monitor_alerts
for all to anon, authenticated
using (false) with check (false);

create policy "deny_client_access"
on private.baran_monitor_runs
for all to anon, authenticated
using (false) with check (false);

create policy "deny_client_access"
on public.baran_auto_support_queue
for all to anon, authenticated
using (false) with check (false);

create policy "deny_client_access"
on public.store_announcements
for all to anon, authenticated
using (false) with check (false);

create policy "deny_client_access"
on public.wallet_exchange_settings
for all to anon, authenticated
using (false) with check (false);
