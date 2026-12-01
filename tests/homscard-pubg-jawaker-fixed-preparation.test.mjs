import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261201150000_prepare_pubg_jawaker_fixed_checkout.sql", import.meta.url), "utf8");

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
  for (const sku of ["78","79","80","81","82","83","89","90","91","649","1289","1290","865"]) {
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

test("Jawaker variable SKU 865 remains independently gated and audit-bound", () => {
  const start = migration.indexOf("create or replace function public.baran_create_homscard_variable_order");
  const end = migration.indexOf("revoke all on function public.baran_create_homscard_variable_order", start);
  const variable = migration.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(variable, /p_product_id <> '865'/);
  assert.match(variable, /p_payment_currency is null or p_payment_currency not in/);
  assert.match(variable, /baran_purchase_control_allows\('jawaker','homscard',p_product_id\)/);
  assert.match(variable, /v_category like 'جواكر%'/);
  assert.match(variable, /page_status='success'/);
  assert.match(variable, /now\(\)-interval '24 hours'/);
  assert.match(variable, /v_params->>0/);
  assert.match(variable, /player\\s\*id/);
  assert.match(variable, /market_exchange_rate\*\(1\+ss\.fx_buffer_percent\/100\)\/100/);
  assert.match(variable, /p\.product_code='JAWAKER_TOKENS'/);
  assert.match(variable, /v_product_markup/);
  assert.match(variable, /coalesce\(v_product_markup,ss\.product_markup_percent\)/);
  assert.match(variable, /v_catalog_visible is distinct from false/);
  assert.match(variable, /v_mapping_input/);
  assert.match(variable, /sp\.currency='USD' and sp\.unit_cost>0/);
  assert.match(variable, /player\[ _\]\*id/);
  assert.match(migration, /update public\.supplier_products sp[\s\S]*sp\.supplier_sku='865'[\s\S]*coalesce\(sp\.input_schema,'\[\]'::jsonb\)='\[\]'::jsonb/);
  assert.match(variable, /round\(v_sale_unit\*p_quantity,4\)/);
  assert.match(variable, /v_exchange_rate is null/);
  assert.match(migration, /alter column unit_price_usd type numeric\(18,8\)/);
  assert.match(migration, /alter column unit_price_syp type numeric\(18,6\)/);
  assert.match(variable, /round\(v_sale_unit\*v_rate\*p_quantity,2\)/);
  assert.match(variable, /unit_price_usd,unit_price_syp,total_price_usd,total_price_syp/);
  assert.doesNotMatch(variable, /insert into public\.products/i);
  assert.doesNotMatch(variable, /update public\.supplier_products/i);
  assert.match(variable, /v_prepare->>'supplier_id'/);
  assert.match(variable, /v_attempt_id is null or v_supplier_uuid is null/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.baran_create_homscard_variable_order[\s\S]*TO service_role/i);
  assert.match(variable, /round\(v_sale_unit\*v_rate\*p_quantity,2\)/);
  assert.match(migration, /\('product','865',false/);
});


test("both checkout RPCs write immutable order price snapshots", () => {
  assert.match(migration, /exchange_rate,unit_price_usd,unit_price_syp,total_price_usd,total_price_syp/);
  assert.match(migration, /v_exchange_rate/);
});
