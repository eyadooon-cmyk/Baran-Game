import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261212090000_fix_homscard_checkout_fresh_catalog_cost.sql", import.meta.url),
  "utf8",
);
const fnStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order");
assert.ok(fnStart >= 0, "checkout RPC replacement must exist");
const fn = migration.slice(fnStart);

test("checkout validates supplier cost from the fresh catalog cache, not stale audit price", () => {
  assert.match(fn, /FROM public\.baran_homscard_catalog_cache c/);
  assert.match(fn, /c\.product_id=v_mapping\.supplier_sku/);
  assert.match(fn, /v_catalog\.last_seen_at < now\(\)-interval '60 minutes'/);
  assert.match(fn, /v_catalog\.is_present IS NOT TRUE/);
  assert.match(fn, /v_catalog\.product_data->>'available'/);
  assert.match(fn, /v_cost:=nullif\(v_catalog\.product_data->>'price',''\)::numeric/);
  assert.match(fn, /abs\(v_cost-v_mapping\.unit_cost\)>0\.000001/);
  assert.doesNotMatch(fn, /v_cost:=nullif\(v_audit\.product_data->>'price'/);
});

test("stale, missing, unavailable, zero-cost, and mismatched cache snapshots fail closed before wallet debit", () => {
  const cacheGuard = fn.indexOf("SELECT c.product_data,c.last_seen_at,c.is_present");
  const priceGuard = fn.indexOf("v_cost:=nullif(v_catalog.product_data->>'price'");
  const walletInsert = fn.indexOf("INSERT INTO public.wallets");
  const walletDebit = fn.indexOf("UPDATE public.wallets SET");
  assert.ok(cacheGuard >= 0 && priceGuard > cacheGuard);
  assert.ok(walletInsert > priceGuard && walletDebit > priceGuard);
  assert.match(fn, /v_cost IS NULL OR v_cost<=0 OR abs\(v_cost-v_mapping\.unit_cost\)>0\.000001/);
  assert.match(fn, /كتالوج المورد غير حديث أو المنتج غير متاح/);
  assert.match(fn, /تكلفة الربط لا تطابق آخر سعر في كتالوج المورد/);
});

test("audit remains required for successful page evidence, product type, quantity bounds, and Player ID contract", () => {
  assert.match(fn, /FROM public\.baran_homscard_audit_items ai/);
  assert.match(fn, /ai\.page_status='success'/);
  assert.match(fn, /v_audit\.product_data->>'product_type'/);
  assert.match(fn, /v_audit\.product_data#>>'{qty_values,min}'/);
  assert.match(fn, /v_audit\.product_data#>>'{qty_values,max}'/);
  assert.match(fn, /v_audit\.page_data->>'text'/);
  assert.match(fn, /jsonb_array_length\(v_params\)<>1/);
});

test("the fix preserves idempotency, purchase controls, pricing floors, and supplier dispatch safeguards", () => {
  for (const token of [
    "pg_advisory_xact_lock",
    "client_request_id",
    "baran_homscard_selected_purchase_allows",
    "v_product.price_usd",
    "v_product.price_syp",
    "baran_supplier_prepare_order",
    "supplier_order_uuid",
    "wallet_transactions",
  ]) assert.ok(fn.includes(token), "missing preserved checkout safeguard: " + token);
  // CREATE OR REPLACE preserves the existing function ACL; this migration must not rewrite grants.
  assert.match(fn, /SECURITY DEFINER/);
  assert.match(fn, /SET search_path TO ''/);
  assert.doesNotMatch(migration, /\b(?:GRANT|REVOKE)\s+(?:ALL|EXECUTE)\s+ON\s+FUNCTION\s+public\.baran_create_homscard_selected_order/i);
});
