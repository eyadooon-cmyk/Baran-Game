import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const candidate = await readFile(new URL("../supabase/migration-recovery/candidates/20261222150000_telecom_150_pricing_contract.sql", import.meta.url), "utf8");
const storefront = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");

test("telecom catalog only selects a purchasable product when both approved price fields match", () => {
  const start = gateway.indexOf('if (body?.action === "homscard_telecom_catalog")');
  const end = gateway.indexOf('if ((body?.action === "homscard_app_catalog"', start);
  const catalog = gateway.slice(start, end);
  assert.ok(start >= 0 && end > start, "telecom catalog action block exists");
  assert.ok(catalog.includes("Math.abs(Number(selectedProduct.price_usd) - Number((cost * 1.02).toFixed(8))) <= 0.0000001"));
  assert.ok(catalog.includes("Math.ceil(cost * 1.02 * 150"));
  assert.ok(catalog.includes("Number(selectedProduct.price_syp)"));
  assert.ok(catalog.includes("can_purchase: false"));
  assert.ok(catalog.includes("charged: false"));
  assert.ok(catalog.includes("order_created: false"));
});

test("telecom selected quote uses stored SYP sale price and 150 SYP/USD floor", () => {
  assert.ok(gateway.includes('product.category==="telecom"\n        ? Math.ceil(expectedUnitSale*150'));
  assert.ok(gateway.includes('Math.abs(Number(product.price_usd)-expectedUnitSale)<=0.0000001'));
  assert.ok(gateway.includes('Number((Number(product.price_syp)*quantity).toFixed(2))'));
  assert.ok(gateway.includes('product.category!=="telecom"'));
});

test("database candidate updates both checkout overloads and preserves non-telecom FX", () => {
  assert.ok(candidate.includes("baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)"));
  assert.ok(candidate.includes("baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)"));
  assert.ok(candidate.includes("CASE WHEN v_product.category='telecom' THEN 1.5"));
  assert.ok(candidate.includes("product_category = 'telecom'"));
  assert.ok(candidate.includes("current_rate := 1.5"));
  assert.ok(candidate.includes("NEW.category = 'telecom' THEN 1.5"));
  assert.ok(candidate.includes("market_exchange_rate*(1+ss.fx_buffer_percent/100)/100"));
});

test("storefront explains the approved telecom margin without implying store-wide FX buffer", () => {
  assert.ok(storefront.includes("الأسعار بالليرة السورية الجديدة، محسوبة على تكلفة المورد وهامش الاتصالات المعتمد 2%"));
});
