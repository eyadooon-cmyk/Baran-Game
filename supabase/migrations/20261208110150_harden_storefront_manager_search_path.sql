-- Harden the admin storefront RPC against object shadowing in SECURITY DEFINER execution.
-- Applied to production as migration 20261208110150.
alter function public.baran_admin_storefront_manager(text, jsonb) set search_path = '';
