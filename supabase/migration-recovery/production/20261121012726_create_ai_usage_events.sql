create table if not exists public.ai_usage_events (
  id uuid primary key default gen_random_uuid(),
  function_name text not null,
  feature text not null,
  actor_user_id uuid null,
  route text not null default 'openai',
  usage_status text not null default 'attempted' check (usage_status in ('attempted','succeeded','failed')),
  model text null,
  input_tokens bigint not null default 0 check (input_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  total_tokens bigint not null default 0 check (total_tokens >= 0),
  status_code integer null,
  duration_ms integer null,
  error_code text null,
  created_at timestamptz not null default now(),
  completed_at timestamptz null
);
create index if not exists ai_usage_events_created_at_idx on public.ai_usage_events (created_at desc);
create index if not exists ai_usage_events_function_created_idx on public.ai_usage_events (function_name, created_at desc);
create index if not exists ai_usage_events_status_created_idx on public.ai_usage_events (usage_status, created_at desc);
alter table public.ai_usage_events enable row level security;
revoke all on public.ai_usage_events from anon, authenticated;
grant all on public.ai_usage_events to service_role;