
create schema if not exists private;

create table if not exists private.baran_auto_support_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  process_backlog boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into private.baran_auto_support_settings(id, enabled, process_backlog)
values (true, false, true)
on conflict (id) do nothing;

create table if not exists private.baran_auto_support_secret (
  id boolean primary key default true check (id),
  token text not null,
  created_at timestamptz not null default now()
);
insert into private.baran_auto_support_secret(id, token)
values (true, encode(gen_random_bytes(32), 'hex'))
on conflict (id) do nothing;

create table if not exists public.baran_auto_support_queue (
  id bigint generated always as identity primary key,
  feedback_id uuid not null unique references public.customer_feedback(id) on delete cascade,
  ticket_code text,
  state text not null default 'queued' check (state in ('queued','processing','sent','needs_admin','failed')),
  reason text,
  generated_reply text,
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists baran_auto_support_queue_state_created_idx
  on public.baran_auto_support_queue(state, created_at);

alter table public.baran_auto_support_queue enable row level security;
revoke all on public.baran_auto_support_queue from anon, authenticated;
grant all on public.baran_auto_support_queue to service_role;

alter table private.baran_auto_support_settings enable row level security;
alter table private.baran_auto_support_secret enable row level security;
revoke all on private.baran_auto_support_settings from public, anon, authenticated;
revoke all on private.baran_auto_support_secret from public, anon, authenticated;

create or replace function public.baran_auto_support_enqueue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.feedback_type = 'support' then
    insert into public.baran_auto_support_queue(feedback_id, ticket_code, state)
    values (new.id, new.ticket_code, 'queued')
    on conflict (feedback_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.baran_auto_support_enqueue() from public, anon, authenticated;

drop trigger if exists baran_auto_support_enqueue_ticket on public.customer_feedback;
create trigger baran_auto_support_enqueue_ticket
after insert on public.customer_feedback
for each row execute function public.baran_auto_support_enqueue();

insert into public.baran_auto_support_queue(feedback_id, ticket_code, state)
select f.id, f.ticket_code, 'queued'
from public.customer_feedback f
where f.feedback_type = 'support'
  and f.status in ('pending','in_progress')
  and nullif(btrim(coalesce(f.admin_reply,'')), '') is null
on conflict (feedback_id) do nothing;

create or replace function public.baran_auto_support_check_secret(p_token text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select coalesce(
    p_token is not null
    and length(p_token) >= 32
    and exists (
      select 1 from private.baran_auto_support_secret s
      where s.id = true and s.token = p_token
    ), false
  );
$$;
revoke all on function public.baran_auto_support_check_secret(text) from public, anon, authenticated;
grant execute on function public.baran_auto_support_check_secret(text) to service_role;

create or replace function public.baran_auto_support_is_enabled()
returns boolean
language sql
security definer
set search_path = ''
as $$
  select coalesce((select enabled from private.baran_auto_support_settings where id = true), false);
$$;
revoke all on function public.baran_auto_support_is_enabled() from public, anon, authenticated;
grant execute on function public.baran_auto_support_is_enabled() to service_role;

select cron.schedule(
  'baran-auto-support-worker',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-auto-support-reply',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-baran-cron-secret', (select token from private.baran_auto_support_secret where id = true)
      ),
      body := jsonb_build_object('source', 'cron')
    );
  $job$
);
