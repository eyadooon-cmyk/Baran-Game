-- admin_users already has a self-only SELECT policy; activate it.
-- This prevents authenticated clients from listing other administrator IDs.
alter table public.admin_users enable row level security;
