import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/20261224200000_separate_supplier_cost_fx_from_retail_rate.sql", import.meta.url), "utf8");

test("Saved SYP retail prices are independent from FX and legacy protection settings", () => {
  assert.match(migration, /NEW\.unit_price_syp := v_price_syp/);
  assert.match(migration, /NEW\.total_price_syp := round\(v_price_syp \* NEW\.quantity,2\)/);
  assert.match(migration, /sync_product_syp_prices\(\)[\s\S]*?RETURN NEW/);
  assert.match(migration, /sync_homscard_product_syp_price_floor\(\)[\s\S]*?RETURN NEW/);
  assert.match(migration, /protected-rate settings/);
  assert.doesNotMatch(migration, /UPDATE public\.orders\s+SET/i);
  assert.doesNotMatch(migration, /UPDATE public\.admin_finance_entries/i);
});

test("USD supplier cost uses a separate immutable two-source market snapshot", () => {
  assert.match(migration, /supplier_cost_exchange_rate_snapshot numeric\(20,6\)/);
  assert.match(migration, /supplier_cost_fx_source_a_id bigint REFERENCES public\.fx_rate_snapshots\(id\)/);
  assert.match(migration, /supplier_cost_fx_source_b_id bigint REFERENCES public\.fx_rate_snapshots\(id\)/);
  assert.match(migration, /supplier_cost_fx_captured_at timestamptz/);
  assert.match(migration, /s\.provider IN \('Liraty','LiraScope'\)/);
  assert.match(migration, /s\.fetched_at>=now\(\)-interval '8 hours'/);
  assert.match(migration, /s\.source_updated_at>=now\(\)-interval '24 hours'/);
  assert.match(migration, /v_source_count<>2 OR v_row_count<>2/);
  assert.match(migration, /v_divergence>2/);
  assert.match(migration, /NEW\.supplier_cost_exchange_rate_snapshot := round\(v_cost_rate,6\)/);
  assert.match(migration, /لم ننشئ الطلب ولم نخصم الرصيد/);
});

test("Both automated and manual fulfilment use the order-time supplier-cost FX snapshot", () => {
  assert.match(migration, /apply_order_supplier_cost_fx_to_fulfillment/);
  assert.match(migration, /BEFORE INSERT OR UPDATE OF supplier_cost_currency,supplier_cost_exchange_rate/);
  assert.match(migration, /NEW\.supplier_cost_exchange_rate := v_snapshot/);
  assert.match(migration, /Legacy orders keep their old rate/);
});

test("Captured order FX evidence cannot be rewritten and historical records stay unchanged", () => {
  assert.match(migration, /prevent_order_supplier_cost_fx_snapshot_change/);
  assert.match(migration, /BEFORE UPDATE OF supplier_cost_exchange_rate_snapshot/);
  assert.match(migration, /OLD\.supplier_cost_exchange_rate_snapshot IS DISTINCT FROM NEW\.supplier_cost_exchange_rate_snapshot/);
  assert.match(migration, /قيد تسوية منفصل/);
  assert.doesNotMatch(migration, /UPDATE public\.orders\s+SET/i);
  assert.doesNotMatch(migration, /DELETE FROM public\.(orders|admin_finance_entries)/i);
});

test("Telecom retail prices are read from saved SYP prices while supplier cost FX stays separate", () => {
  assert.match(migration, /NEW\.unit_price_syp := v_price_syp/);
  assert.match(migration, /NEW\.supplier_cost_exchange_rate_snapshot := round\(v_cost_rate,6\)/);
  assert.doesNotMatch(migration, /current_rate := 1\.5/);
});
