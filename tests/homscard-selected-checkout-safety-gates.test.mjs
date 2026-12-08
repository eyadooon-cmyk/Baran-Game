import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261208190000_homscard_selected_checkout_safety_gates.sql", import.meta.url),
  "utf8",
);
const selectedCheckout = await readFile(
  new URL("../supabase/migrations/20261202065022_20261202100000_homscard_selected_product_checkout.sql", import.meta.url),
  "utf8",
);

test("selected checkout requires the exact game switch for PUBG, Free Fire, and Jawaker", () => {
  assert.match(migration, /'PUBG_MOBILE_%' THEN 'pubg'/);
  assert.match(migration, /'FREEFIRE_ROBOT_%' THEN 'freefire'/);
  assert.match(migration, /ai\.product_id = sp\.supplier_sku/);
  assert.match(migration, /product_name, ''\) ~\* '\(فري/);
  assert.match(migration, /product_data->>'category'/);
  assert.match(migration, /product_data->>'name'/);
  assert.match(migration, /'JAWAKER_%' THEN 'jawaker'/);
  assert.match(migration, /sp\.category <> 'game' OR sp\.game_key IS NOT NULL/);
  assert.match(migration, /c\.scope = 'game' AND c\.scope_key = sp\.game_key/);
  assert.match(migration, /count\(\*\) = CASE WHEN bool_or\(sp\.category = 'game'\) THEN 4 ELSE 3 END/);
});

test("selected checkout fails closed when supplier health or latest balance evidence is stale or low", () => {
  assert.match(migration, /cfg\.last_health_check_at >= now\(\) - interval '10 minutes'/);
  assert.match(migration, /cfg\.last_balance_check_at >= now\(\) - interval '10 minutes'/);
  assert.match(migration, /latest_balance\.checked_at >= now\(\) - interval '10 minutes'/);
  assert.match(migration, /latest_balance\.status = 'ok'/);
  assert.match(migration, /ORDER BY b\.checked_at DESC\s+LIMIT 1/);
  assert.match(migration, /latest_balance\.balance > greatest\(/);
  assert.match(migration, /cfg\.last_balance > greatest\(/);
});

test("safety migration does not rewrite live supplier thresholds, switch states, prices, or wallets", () => {
  assert.doesNotMatch(migration, /UPDATE\s+private\.baran_supplier_api_configs/i);
  assert.doesNotMatch(migration, /UPDATE\s+private\.baran_purchase_controls/i);
  assert.doesNotMatch(migration, /UPDATE\s+public\.products/i);
  assert.doesNotMatch(migration, /UPDATE\s+public\.(wallets|wallet_transactions)/i);
  assert.match(selectedCheckout, /IF NOT public\.baran_homscard_selected_purchase_allows\(v_mapping\.supplier_sku\)/);
});
