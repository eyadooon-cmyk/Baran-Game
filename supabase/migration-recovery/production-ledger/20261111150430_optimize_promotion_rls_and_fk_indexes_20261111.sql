
create index if not exists store_campaigns_coupon_id_idx on public.store_campaigns(coupon_id);
create index if not exists store_campaigns_created_by_idx on public.store_campaigns(created_by);
create index if not exists store_coupons_created_by_idx on public.store_coupons(created_by);

drop policy if exists store_coupons_admin_all on public.store_coupons;
create policy store_coupons_admin_all on public.store_coupons
for all to authenticated
using (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())))
with check (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));

drop policy if exists coupon_redemptions_admin_select on public.coupon_redemptions;
drop policy if exists coupon_redemptions_select_own on public.coupon_redemptions;
create policy coupon_redemptions_select_scoped on public.coupon_redemptions
for select to authenticated
using (
  user_id = (select auth.uid())
  or exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()))
);

drop policy if exists store_campaigns_admin_all on public.store_campaigns;
drop policy if exists store_campaigns_public_read on public.store_campaigns;
create policy store_campaigns_select_scoped on public.store_campaigns
for select to anon, authenticated
using (
  (status = 'published' and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()))
  or (auth.uid() is not null and exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())))
);
create policy store_campaigns_admin_insert on public.store_campaigns
for insert to authenticated
with check (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));
create policy store_campaigns_admin_update on public.store_campaigns
for update to authenticated
using (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())))
with check (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));
create policy store_campaigns_admin_delete on public.store_campaigns
for delete to authenticated
using (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));
