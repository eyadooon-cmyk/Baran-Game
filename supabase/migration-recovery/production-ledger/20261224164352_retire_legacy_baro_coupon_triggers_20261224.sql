-- Retire only the legacy loyalty-coupon hooks attached to the retired BARO manual-order path.
-- Preserve trigger functions, historical tables/rows, finance, wallet, and current store coupon flows.
alter table public.leo_manual_orders
  disable trigger baro_coupon_completion_margin_guard;

alter table public.leo_manual_orders
  disable trigger baro_release_coupon_on_failed_order;

comment on trigger baro_coupon_completion_margin_guard on public.leo_manual_orders
  is 'Disabled 2026-12-24: legacy BARO loyalty coupon path retired; function retained for audit/rollback.';

comment on trigger baro_release_coupon_on_failed_order on public.leo_manual_orders
  is 'Disabled 2026-12-24: legacy BARO loyalty coupon path retired; function retained for audit/rollback.';