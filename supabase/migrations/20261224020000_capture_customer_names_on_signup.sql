-- Preserve customer names at account creation and backfill existing Google names.
-- Phone numbers remain optional and are not inferred or fabricated.

update public.profiles as profile
set full_name = coalesce(
  nullif(btrim(auth_user.raw_user_meta_data ->> 'full_name'), ''),
  nullif(btrim(auth_user.raw_user_meta_data ->> 'name'), ''),
  nullif(btrim(auth_user.raw_user_meta_data ->> 'display_name'), '')
)
from auth.users as auth_user
where auth_user.id = profile.id
  and nullif(btrim(coalesce(profile.full_name, '')), '') is null
  and coalesce(
    nullif(btrim(auth_user.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(auth_user.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(auth_user.raw_user_meta_data ->> 'display_name'), '')
  ) is not null;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  customer_name text;
begin
  customer_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), '')
  );

  insert into public.profiles as existing_profile (id, full_name)
  values (new.id, customer_name)
  on conflict (id) do update
    set full_name = coalesce(
      nullif(btrim(existing_profile.full_name), ''),
      excluded.full_name
    );

  insert into public.wallets (user_id)
  values (new.id)
  on conflict do nothing;

  insert into public.customer_loyalty (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$function$;
