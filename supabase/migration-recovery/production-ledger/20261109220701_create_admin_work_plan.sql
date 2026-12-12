create table if not exists public.baran_admin_work_plan (
   id uuid primary key default gen_random_uuid(),
   task_code text not null unique,
   title text not null,
   area text not null,
   priority text not null check (priority in ('high','medium','low')),
   evidence text not null,
   impact text not null,
   next_step text not null,
   success_criteria text not null,
   status text not null default 'new' check (status in ('new','in_review','in_progress','blocked','completed')),
   requires_approval boolean not null default true,
   approval_note text,
   created_by uuid references auth.users(id) on delete set null,
   updated_by uuid references auth.users(id) on delete set null,
   created_at timestamptz not null default now(),
   updated_at timestamptz not null default now(),
   completed_at timestamptz
 );
 create index if not exists baran_admin_work_plan_status_priority_idx
   on public.baran_admin_work_plan (status, priority, created_at);
 alter table public.baran_admin_work_plan enable row level security;
 revoke all on table public.baran_admin_work_plan from anon, authenticated, public;
 grant all on table public.baran_admin_work_plan to service_role;