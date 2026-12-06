-- Private, server-only presence for the single Rahaf direct conversation.
-- The dispatcher consults this short-lived heartbeat before sending a phone push.
create table if not exists public.baran_admin_chat_presence (
  admin_user_id uuid primary key references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.baran_direct_conversations(id) on delete cascade,
  session_id uuid not null,
  last_seen_at timestamptz not null default now()
);

create index if not exists baran_admin_chat_presence_conversation_seen_idx
  on public.baran_admin_chat_presence (conversation_id, last_seen_at desc);

alter table public.baran_admin_chat_presence enable row level security;
revoke all on table public.baran_admin_chat_presence from public, anon, authenticated;
grant all on table public.baran_admin_chat_presence to service_role;

comment on table public.baran_admin_chat_presence is
  'Server-only heartbeat for the admin private-chat push suppression; never exposed to customer clients.';
