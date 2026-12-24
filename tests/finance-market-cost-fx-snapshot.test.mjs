import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/20261224200000_separate_supplier_cost_fx_from_retail_rate.sql", import.meta.url), "utf8");

test("Supplier-cost FX is stored separately from the protected retail exchange rate", () => {
  assert.match(migration, /supplier_cost_exchange_rate_snapshot numeric\(20,6\)/);
  assert.match(migration, /supplier_cost_fx_source_a_id bigint REFERENCES public\.fx_rate_snapshots\(id\)/);
  assert.match(migration, /supplier_cost_fx_source_b_id bigint REFERENCES public\.fx_rate_snapshots\(id\)/);
  assert.match(migration, /supplier_cost_fx_captured_at timestamptz/);
  assert.match(migration, /new\.exchange_rate := current_rate/);
  assert.match(migration, /current_rate := market_rate \/ 100/);
  assert.doesNotMatch(migration, /current_rate := market_rate \* \(1 \+ fx_buffer \/ 100\) \/ 100/);
  assert.match(migration, /v_commercial_rate:=v_settings\.market_exchange_rate;/);
  assert.match(migration, /protected sale rate/);
  assert.match(migration, /greatest\(round\(current_price \* current_rate\), coalesce\(current_price_syp, 0\)\)/);
});

test("Only a fresh, agreeing two-source market sell quote is accepted for supplier cost", () => {
  assert.match(migration, /s\.provider IN \('Liraty','LiraScope'\)/);
  assert.match(migration, /s\.fetched_at >= now\(\) - interval '8 hours'/);
  assert.match(migration, /s\.source_updated_at >= now\(\) - interval '24 hours'/);
  assert.match(migration, /count\(DISTINCT s\.provider\)::integer/);
  assert.match(migration, /count\(\*\)::integer/);
  assert.match(migration, /v_source_count <> 2[\s\S]*v_source_rows <> 2/);
  assert.match(migration, /v_divergence > 2/);
  assert.match(migration, /avg\(s\.sell_new\)/);
  assert.match(migration, /\(max\(s\.sell_new\) - min\(s\.sell_new\)\) \/ avg\(s\.sell_new\) \* 100/);
  assert.doesNotMatch(migration, /\(max\(s\.sell_new\) - min\(s\.sell_new\)\) \/ avg\(s\.sell_old\)/);
  assert.match(migration, /v_fx_status NOT IN/);
  assert.match(migration, /'success','rate_decrease_pending'/);
  assert.match(migration, /v_last_success_at < v_fx_batch_at/);
  assert.match(migration, /new\.supplier_cost_exchange_rate_snapshot := round\(v_cost_market_rate, 6\)/);
  assert.doesNotMatch(migration, /supplier_cost_exchange_rate_snapshot :=[^;]*fx_buffer/);
});

test("Missing or stale FX evidence blocks a new HomsCard order before wallet debit", () => {
  assert.match(migration, /تعذر تثبيت سعر السوق الفعلي لتكلفة المورد/);
  assert.match(migration, /لم ننشئ الطلب ولم نخصم الرصيد/);
  assert.match(migration, /USING errcode = '55000'/);
});

test("Successful fulfillment uses the order-time market-cost snapshot, not the protected retail rate", () => {
  assert.match(migration, /supplier_cost_exchange_rate=coalesce\(v_order\.supplier_cost_exchange_rate_snapshot,v_order\.exchange_rate\)/);
  assert.match(migration, /pg_get_functiondef\([\s\S]*baran_supplier_finalize_order/);
  assert.match(migration, /baran_admin_record_manual_fulfillment\(uuid,uuid,text,text,text,numeric,text\)/);
  assert.match(migration, /v_rate := coalesce\(v_order\.supplier_cost_exchange_rate_snapshot,v_order\.exchange_rate,0\)/);
});

test("The migration never rewrites historical orders or finance entries", () => {
  assert.match(migration, /New orders only: historical orders and completed finance entries are never rewritten/);
  assert.doesNotMatch(migration, /UPDATE public\.orders\s+SET/i);
  assert.doesNotMatch(migration, /UPDATE public\.admin_finance_entries/i);
  assert.doesNotMatch(migration, /DELETE FROM public\.(orders|admin_finance_entries)/i);
});

test("Telecom keeps its separate fixed conversion policy", () => {
  assert.match(migration, /IF product_category = 'telecom' THEN\s+current_rate := 1\.5/);
  assert.match(migration, /AND product_category <> 'telecom'/);
  assert.match(migration, /Telecom retains its separately approved fixed conversion policy/);
});

test("Order-time supplier cost FX evidence is immutable after creation", () => {
  assert.match(migration, /prevent_order_supplier_cost_fx_snapshot_change/);
  assert.match(migration, /BEFORE UPDATE OF supplier_cost_exchange_rate_snapshot/);
  assert.match(migration, /OLD\.supplier_cost_exchange_rate_snapshot IS DISTINCT FROM NEW\.supplier_cost_exchange_rate_snapshot/);
  assert.match(migration, /قيد تسوية منفصل/);
});
