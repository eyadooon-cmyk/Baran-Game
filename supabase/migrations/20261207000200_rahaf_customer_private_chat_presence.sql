-- Server-only customer-side heartbeat for Rahaf's private direct conversation.
create table if not exists public.baran_customer_chat_presence (
  customer_user_id uuid primary key references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.baran_direct_conversations(id) on delete cascade,
  session_id uuid not null,
  last_seen_at timestamptz not null default now()
);
create index if not exists baran_customer_chat_presence_conversation_seen_idx
  on public.baran_customer_chat_presence (conversation_id, last_seen_at desc);
alter table public.baran_customer_chat_presence enable row level security;
revoke all on table public.baran_customer_chat_presence from public, anon, authenticated;
grant all on table public.baran_customer_chat_presence to service_role;
comment on table public.baran_customer_chat_presence is
  'Server-only heartbeat used to suppress Rahaf direct-chat phone pushes while she is viewing the conversation.';
