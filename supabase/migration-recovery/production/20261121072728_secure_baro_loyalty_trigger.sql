revoke all on function public.baro_award_manual_order_loyalty_points() from public, anon, authenticated;
create index if not exists loyalty_transactions_manual_order_id_idx
  on public.loyalty_transactions(manual_order_id);