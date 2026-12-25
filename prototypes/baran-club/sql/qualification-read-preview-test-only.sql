-- DEPRECATED: this early preview is retained only for history.
-- It used the fulfillment numeric FX rate without resolving immutable source IDs
-- and included a category allowlist. Do not execute it for BARAN CLUB decisions.
-- Use qualification-store-only-preview-test-only.sql instead; that preview
-- resolves orders.supplier_cost_exchange_rate_snapshot and both exact
-- fx_rate_snapshots source IDs. Legacy rows remain explicitly unverified.
select
  'deprecated_use_store_only_preview'::text as status,
  'This query is intentionally retired and classifies no orders.'::text as note;
