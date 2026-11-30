import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const controls = await readFile(new URL("../supabase/migrations/20261201000100_independent_purchase_controls.sql", import.meta.url), "utf8");
const seed = await readFile(new URL("../supabase/migrations/20261201000200_prepare_freefire_fixed_products.sql", import.meta.url), "utf8");
const approvedPrices = await readFile(new URL("../supabase/migrations/20261201000300_approve_freefire_sale_prices.sql", import.meta.url), "utf8");
const ui = await readFile(new URL("../baran-purchase-controls.js", import.meta.url), "utf8");

test("only the five approved Free Fire package SKUs can pass the fixed-order allowlist", () => {
  assert.match(gateway, /new Set\(\["95", "96", "92", "93", "94"\]\)/);
  assert.doesNotMatch(gateway, /new Set\(\["95", "96", "92", "93", "94", "483", "484"\]\)/);
  for (const [code, sku] of [["FREEFIRE_ROBOT_110","95"],["FREEFIRE_ROBOT_210","96"],["FREEFIRE_ROBOT_583","92"],["FREEFIRE_ROBOT_1188","93"],["FREEFIRE_ROBOT_2420","94"]]) {
    assert.match(gateway, new RegExp('"' + code + '"\\s*,\\s*"' + sku + '"'));
  }
  assert.match(gateway, /baran_purchase_control_allows/);
  assert.match(gateway, /PURCHASE_CONTROL_BLOCKED/);
});

test("purchase controls are seeded fail-closed and restrict the allowed key set", () => {
  assert.match(controls, /default false/i);
  assert.match(controls, /'game','pubg',false/);
  assert.match(controls, /'game','jawaker',false/);
  assert.match(controls, /'product','94',false/);
  assert.doesNotMatch(controls, /'product','483'/);
  assert.doesNotMatch(controls, /'product','484'/);
});

test("Free Fire product skeletons stay inactive, hidden, and have no customer price before approval", () => {
  for (const code of ["FREEFIRE_ROBOT_110","FREEFIRE_ROBOT_210","FREEFIRE_ROBOT_583","FREEFIRE_ROBOT_1188","FREEFIRE_ROBOT_2420"]) {
    assert.ok(seed.includes(code));
  }
  assert.ok(seed.includes("price_usd, price_syp"));
  assert.ok(seed.includes("0,0,false"));
  assert.match(seed, /catalog_visible=false/);
  assert.match(seed, /is_active=false/);
});

test("restored legacy automatic pricing uses the supplier cost plus existing markup and FX formula", () => {
  for (const expected of ["110=$0.99","210=$1.99","583=$4.97","1188=$9.93","2420=$19.86"]) {
    assert.ok(restoredPrices.includes(expected));
  }
  assert.ok(restoredPrices.includes("round(sp.unit_cost * (1 + coalesce(p.markup_percent, ss.product_markup_percent) / 100), 2)"));
  assert.ok(restoredPrices.includes("ss.market_exchange_rate * (1 + ss.fx_buffer_percent / 100) / 100"));
  assert.ok(restoredPrices.includes("is_active = false"));
  assert.ok(restoredPrices.includes("catalog_visible = false"));
  assert.ok(restoredPrices.includes("v_count <> 5"));
});

test("admin control UI calls the protected Edge Function and asks for a reason", () => {
  assert.match(ui, /baran-purchase-controls/);
  assert.match(ui, /action:"snapshot"/);
  assert.match(ui, /action:"set"/);
  assert.match(ui, /prompt\(/);
});
