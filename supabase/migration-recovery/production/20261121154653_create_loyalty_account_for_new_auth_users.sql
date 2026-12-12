create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  insert into public.profiles (id)
  values (new.id)
  on conflict (id) do nothing;

  insert into public.wallets (user_id)
  values (new.id)
  on conflict do nothing;

  insert into public.customer_loyalty (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$function$;