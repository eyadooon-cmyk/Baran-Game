create table if not exists public.baran_visitor_events (
   id bigint generated always as identity primary key,
   session_id uuid not null,
   page_path text not null check (char_length(page_path) between 1 and 180),
   country_code text,
   device_type text not null check (device_type in ('mobile','tablet','desktop','other')),
   created_at timestamptz not null default now()
 );
 create index if not exists baran_visitor_events_created_at_idx on public.baran_visitor_events (created_at desc);
 create index if not exists baran_visitor_events_session_created_idx on public.baran_visitor_events (session_id, created_at desc);
 alter table public.baran_visitor_events enable row level security;
 revoke all on public.baran_visitor_events from anon, authenticated;
 grant all on public.baran_visitor_events to service_role;