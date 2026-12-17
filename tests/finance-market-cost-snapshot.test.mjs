import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const migration = read("../supabase/migrations/20261218010000_finance_market_cost_snapshot.sql");
const admin = read("../supabase/functions/baran-admin/index.ts");
const operations = read("../admin-operations.js");

test("Supplier cost FX is captured from two fresh, agreeing market providers in new SYP per USD", () => {
  assert.match(migration, /DISTINCT ON \(provider\)/);
  assert.match(migration, /provider IN \('Liraty','LiraScope'\)/);
  assert.match(migration, /min\(q\.fetched_at\)>=now\(\)-interval '8 hours'/);
  assert.match(migration, /max\(q\.fetched_at\)<=now\(\)/);
  assert.match(migration, /count\(q\.source_updated_at\)=2/);
  assert.match(migration, /min\(q\.source_updated_at\)>=now\(\)-interval '8 hours'/);
  assert.match(migration, /max\(q\.source_updated_at\)<=now\(\)/);
  assert.match(migration, /abs\(max\(q\.sell_old\)-min\(q\.sell_old\)\)[\s\S]*<= 2/);
  assert.match(migration, /round\(avg\(q\.sell_old\)\/100,6\)/);
  assert.doesNotMatch(migration, /supplier_cost_exchange_rate\s*=\s*v_order\.exchange_rate/);
  assert.doesNotMatch(migration, /coalesce\(v_order\.exchange_rate,0\)<=0/);
});

test("Missing live FX never blocks a confirmed supplier success or invents converted profit", () => {
  assert.match(migration, /finance_conversion_status text NOT NULL DEFAULT 'legacy_unverified'/);
  assert.match(migration, /'legacy_unverified'/);
  assert.match(migration, /finance_conversion_status=CASE WHEN v_market_rate>0 THEN 'complete' ELSE 'pending_fx' END/);
  assert.match(migration, /No FX quote must never block a confirmed supplier success/);
  assert.match(migration, /IF v_cost_usd IS NOT NULL THEN/);
  assert.match(migration, /IF v_cost_syp IS NOT NULL THEN/);
  assert.match(migration, /v_f\.supplier_cost_currency IS NULL/);
  assert.match(migration, /v_f\.supplier_cost_exchange_rate>0 THEN v_f\.supplier_cost_exchange_rate ELSE NULL/);
  assert.match(migration, /finance_conversion_status=CASE[\s\S]*'pending_fx'/);
  assert.doesNotMatch(migration, /v_cost_syp\s*:=\s*round\(v_f\.supplier_total_cost\s*\*\s*coalesce\(/);
});

test("Checkout sale snapshots and historical orders are not rewritten by this migration", () => {
  assert.doesNotMatch(migration, /CREATE OR REPLACE FUNCTION public\.set_order_price_snapshot/);
  assert.doesNotMatch(migration, /UPDATE public\.orders\s+SET\s+(exchange_rate|unit_price_usd|unit_price_syp|total_price_usd|total_price_syp)/);
  assert.doesNotMatch(migration, /UPDATE public\.order_fulfillment\s+SET[\s\S]{0,300}WHERE order_id IS NULL/);
  assert.match(migration, /supplier_cost_exchange_rate IS[\s\S]*NEW SYP per USD/);
});

test("Admin exposes pending conversion while still showing native USD profit", () => {
  assert.match(admin, /supplier_cost_fx_provider,supplier_cost_fx_fetched_at,finance_conversion_status/);
  assert.match(operations, /if\(canShowUsdProfit&&Number\.isFinite\(costUsd\)&&order\.total_price_usd!==null\)/);
  assert.match(operations, /finance_conversion_status==="pending_fx"/);
  assert.match(operations, /canShowUsdProfit=costCurrency==="USD"\|\|fulfillment\.finance_conversion_status!=="legacy_unverified"/);
  assert.match(operations, /finance_conversion_status==="legacy_unverified"/);
  assert.match(operations, /لم تتوفر قراءة سوق موثوقة وقت التنفيذ/);
});


test("Repeated completed-status updates do not duplicate the finance audit event", () => {
  assert.match(migration, /IF TG_OP='UPDATE' AND OLD\.status IS DISTINCT FROM NEW\.status THEN[\s\S]*INSERT INTO public\.admin_audit_log/);
});
