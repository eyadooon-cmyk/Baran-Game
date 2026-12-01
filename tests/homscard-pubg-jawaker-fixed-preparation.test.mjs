import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261201070000_prepare_pubg_jawaker_fixed_checkout.sql", import.meta.url), "utf8");

test("PUBG and Jawaker fixed SKU allowlists are exact", () => {
  const pairs = [
    ["PUBG_MOBILE_60_UC", "78"], ["PUBG_MOBILE_325_UC", "79"],
    ["PUBG_MOBILE_660_UC", "80"], ["PUBG_MOBILE_1800_UC", "81"],
    ["PUBG_MOBILE_3850_UC", "82"], ["PUBG_MOBILE_8100_UC", "83"],
    ["JAWAKER_BOOSTER_RED", "89"], ["JAWAKER_BOOSTER_BLUE", "90"],
    ["JAWAKER_BOOSTER_BLACK", "91"], ["JAWAKER_BOOSTER_GOLD", "649"],
    ["JAWAKER_PREMIUM_SILVER", "1289"], ["JAWAKER_PREMIUM_PLUS", "1290"],
  ];
  for (const [code, sku] of pairs) {
    assert.match(migration, new RegExp("p_product_code = '" + code + "'\\s+and v_mapping\\.supplier_sku = '" + sku + "'"));
  }
  assert.match(migration, /p_product_code like 'PUBG_%' then 'pubg'/);
  assert.match(migration, /p_product_code like 'JAWAKER_%' then 'jawaker'/);
});

test("new PUBG and Jawaker controls are created disabled", () => {
  const insert = migration.slice(migration.indexOf("insert into private.baran_purchase_controls"));
  assert.match(insert, /\('game','pubg',false/);
  assert.match(insert, /\('game','jawaker',false/);
  for (const sku of ["78","79","80","81","82","83","89","90","91","649","1289","1290"]) {
    assert.match(insert, new RegExp("\\('product','" + sku + "',false"));
  }
  assert.match(migration, /on conflict\(scope,scope_key\) do nothing/);
});

test("fixed checkout validates the automatically configured product markup", () => {
  assert.match(migration, /coalesce\(v_product\.markup_percent, ss\.product_markup_percent\)/);
  assert.match(migration, /market_exchange_rate \* \(1 \+ ss\.fx_buffer_percent \/ 100\) \/ 100/);
  assert.match(migration, /v_expected_sale := round\(v_mapping\.unit_cost \* \(1 \+ v_markup \/ 100\), 2\)/);
  assert.match(migration, /v_product\.price_usd \+ 0\.000001 < v_expected_sale/);
  assert.match(migration, /v_product\.price_syp \+ 0\.01 < round\(v_expected_sale \* v_rate, 2\)/);
  assert.doesNotMatch(migration, /abs\(v_product\.price_usd - v_expected_sale\)/);
});

test("the migration keeps atomic wallet/order processing and supplier hard gates", () => {
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /client_request_id/);
  assert.match(migration, /for update/);
  assert.match(migration, /wallet_transactions/);
  assert.match(migration, /baran_supplier_prepare_order/);
  assert.match(migration, /execution_enabled/);
  assert.match(migration, /revoke all on function public\.baran_create_homscard_fixed_order[\s\S]*from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.baran_create_homscard_fixed_order[\s\S]*to service_role/i);
});
