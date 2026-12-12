
create table if not exists public.customer_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  feedback_type text not null check (feedback_type in ('review','suggestion','support')),
  subject text,
  message text not null,
  rating smallint,
  order_id uuid references public.orders(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending','in_progress','approved','rejected','completed')),
  admin_reply text,
  reviewed_at timestamptz,
  reviewer_id uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_feedback_message_length check (char_length(btrim(message)) between 10 and 2000),
  constraint customer_feedback_subject_length check (subject is null or char_length(btrim(subject)) between 3 and 120),
  constraint customer_feedback_type_fields check (
    (feedback_type = 'review' and rating between 1 and 5 and order_id is not null and (subject is null or char_length(btrim(subject)) <= 120))
    or
    (feedback_type in ('suggestion','support') and rating is null and order_id is null and subject is not null)
  ),
  constraint customer_feedback_reply_length check (admin_reply is null or char_length(admin_reply) <= 2000)
);

create unique index if not exists customer_feedback_one_review_per_order
  on public.customer_feedback(order_id) where feedback_type = 'review';
create index if not exists customer_feedback_user_created_idx
  on public.customer_feedback(user_id, created_at desc);
create index if not exists customer_feedback_status_created_idx
  on public.customer_feedback(status, created_at desc);

alter table public.customer_feedback enable row level security;

revoke all on public.customer_feedback from anon, authenticated;
grant select, insert on public.customer_feedback to authenticated;

drop policy if exists customer_feedback_select_own on public.customer_feedback;
create policy customer_feedback_select_own
  on public.customer_feedback for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists customer_feedback_insert_own on public.customer_feedback;
create policy customer_feedback_insert_own
  on public.customer_feedback for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and status = 'pending'
    and admin_reply is null
    and reviewed_at is null
    and reviewer_id is null
  );

create or replace function public.validate_customer_feedback()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.feedback_type = 'review' then
    if not exists (
      select 1
      from public.orders o
      where o.id = new.order_id
        and o.user_id = (select auth.uid())
        and lower(o.status) in ('completed','fulfilled','delivered')
    ) then
      raise exception 'A review is allowed only for your completed order';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.validate_customer_feedback() from public, anon, authenticated;
create trigger customer_feedback_validate_review
  before insert on public.customer_feedback
  for each row execute function public.validate_customer_feedback();
