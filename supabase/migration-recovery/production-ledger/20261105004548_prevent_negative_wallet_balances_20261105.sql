
ALTER TABLE public.wallets
  ADD CONSTRAINT wallets_balance_usd_nonnegative CHECK (balance_usd >= 0),
  ADD CONSTRAINT wallets_balance_syp_nonnegative CHECK (balance_syp >= 0);
