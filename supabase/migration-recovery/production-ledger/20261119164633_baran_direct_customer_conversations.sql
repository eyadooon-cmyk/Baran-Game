create table if not exists public.baran_direct_conversations (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  started_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message text,
  last_message_at timestamptz,
  unique(customer_id)
);
create index if not exists baran_direct_conversations_last_message_idx
  on public.baran_direct_conversations(last_message_at desc nulls last);

create table if not exists public.baran_direct_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.baran_direct_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id),
  sender_role text not null check (sender_role in ('admin','customer')),
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists baran_direct_messages_conversation_idx
  on public.baran_direct_messages(conversation_id, created_at);

alter table public.baran_direct_conversations enable row level security;
alter table public.baran_direct_messages enable row level security;
revoke all on public.baran_direct_conversations from anon, authenticated;
revoke all on public.baran_direct_messages from anon, authenticated;
comment on table public.baran_direct_conversations is 'Private one-to-one admin/customer conversations. Access only through authenticated baran-direct-chat Edge Function.';
comment on table public.baran_direct_messages is 'Private messages for Baran direct conversations. Access only through authenticated baran-direct-chat Edge Function.';