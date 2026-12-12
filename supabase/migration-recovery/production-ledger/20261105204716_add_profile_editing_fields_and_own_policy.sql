alter table public.profiles
  add column if not exists phone text;

alter table public.profiles
  drop constraint if exists profiles_full_name_length;
alter table public.profiles
  add constraint profiles_full_name_length
  check (full_name is null or char_length(btrim(full_name)) between 2 and 80);

alter table public.profiles
  drop constraint if exists profiles_phone_length;
alter table public.profiles
  add constraint profiles_phone_length
  check (phone is null or char_length(btrim(phone)) between 6 and 30);

grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);