
-- Remove table-level privileges not needed by browser clients.
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
ON TABLE public.orders, public.profiles, public.wallet_transactions, public.wallets
FROM anon, authenticated;

-- These functions are internal hooks, not public RPC endpoints.
-- Existing auth/event triggers continue to invoke their functions.
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

-- Keep the single efficient ownership-scoped wallet read policy.
DROP POLICY IF EXISTS "Users can view their own wallet" ON public.wallets;

-- Cover foreign keys used to fetch a user's orders and transaction history.
CREATE INDEX IF NOT EXISTS orders_user_id_idx ON public.orders (user_id);
CREATE INDEX IF NOT EXISTS wallet_transactions_user_id_idx ON public.wallet_transactions (user_id);
