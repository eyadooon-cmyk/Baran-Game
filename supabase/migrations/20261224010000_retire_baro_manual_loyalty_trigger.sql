-- BARO manual ordering is retired. Remove only its legacy loyalty-award trigger.
-- Keep the historical function and all BARO records intact.
-- Rollback, if explicitly required:
-- CREATE TRIGGER baro_manual_award_loyalty_points
-- AFTER INSERT OR UPDATE OF status, payment_status, supplier_cost_usd,
--   customer_price_usd, customer_price_syp, payment_exchange_rate_snapshot
-- ON public.leo_manual_orders
-- FOR EACH ROW
-- EXECUTE FUNCTION public.baro_award_manual_order_loyalty_points();

DROP TRIGGER IF EXISTS baro_manual_award_loyalty_points
ON public.leo_manual_orders;
