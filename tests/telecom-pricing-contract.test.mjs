import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261222103000_align_telecom_150_pricing_contract.sql", import.meta.url), "utf8");

test("telecom catalog only marks a selected product purchasable when both approved price fields match", () => {
  const start = gateway.indexOf('if (body?.action === "homscard_telecom_catalog")');
  const end = gateway.indexOf('if ((body?.action === "homscard_app_catalog"', start);
  const catalog = gateway.slice(start, end);
  assert.match(catalog, /Math.abs(Number(selectedProduct.price_usd) - Number((cost * 1.02).toFixed(8))) <= 0.0000001/);
  assert.match(catalog, /Math.ceil(cost * 1.02 * 150/);
  assert.match(catalog, /Number(selectedProduct.price_syp)/);
  assert.match(catalog, /can_purchase: false/);
  assert.match(catalog, /charged: false/);
  assert.match(catalog, /order_created: false/);
});

test("telecom selected quote uses stored SYP sale price and 150 SYP/USD floor", () => {
  assert.match(gateway, /product.category==="telecom"s*?s*Math.ceil(expectedUnitSale*150/);
  assert.match(gateway, /Math.abs(Number(product.price_usd)-expectedUnitSale)<=0.0000001/);
  assert.match(gateway, /Number((Number(product.price_syp)*quantity).toFixed(2))/);
  assert.match(gateway, /product.category!=="telecom"/);
});

test("database checkout and order snapshots isolate telecom's approved 150 basis", () => {
  assert.match(migration, /v_product.category='telecom' THEN 1.5/);
  assert.match(migration, /product_category = 'telecom'/);
  assert.match(migration, /current_rate := 1.5/);
  assert.match(migration, /market_exchange_rate*(1+ss.fx_buffer_percent/100)/100/);
  assert.match(migration, /new.unit_price_syp := greatest/);
  assert.match(migration, /new.total_price_syp := round(new.unit_price_syp * new.quantity, 2)/);
});
