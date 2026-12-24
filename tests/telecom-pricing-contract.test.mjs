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
  assert.ok(catalog.includes("Number(selectedProduct.price_usd) + 0.000001 >= Number((cost * 1.02).toFixed(8))"));
  assert.ok(catalog.includes("Math.ceil(cost * 1.02 * 150"));
  assert.ok(catalog.includes("Number(selectedProduct.price_syp)"));
  assert.ok(catalog.includes("can_purchase: false"));
  assert.ok(catalog.includes("charged: false"));
  assert.ok(catalog.includes("order_created: false"));
});

test("telecom selected quote uses the saved SYP retail price without recalculating it", () => {
  assert.ok(gateway.includes('const savedRetailUnitSyp=Number(product.price_syp);'));
  assert.ok(gateway.includes('const saleSyp=Number((savedRetailUnitSyp*quantity).toFixed(2));'));
  assert.ok(gateway.includes('product.category==="telecom"\n        ? Number.isFinite(savedRetailUnitSyp)&&savedRetailUnitSyp>0'));
  assert.equal(gateway.includes("Math.ceil(expectedUnitSale*150"), false);
  assert.ok(gateway.includes("const expectedSaleUsd = Number((cost * 1.02).toFixed(8));"));
  assert.ok(gateway.includes("Number(product.price_usd) + 0.000001 < expectedSaleUsd"));
  assert.ok(gateway.includes("const savedRetailUnitSyp=Number(product.price_syp);"));
  assert.equal(gateway.includes('Number((Number(product.price_syp)*quantity).toFixed(2))'), false);
  assert.equal(gateway.includes("Math.ceil(expectedUnitSale*150"), false);
});

test("database candidate updates both checkout overloads and preserves non-telecom FX", () => {
  assert.ok(candidate.includes("baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)"));
  assert.ok(candidate.includes("baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)"));
  assert.ok(candidate.includes("CASE WHEN v_product.category=''telecom'' THEN 1.5"));
  assert.ok(candidate.includes("product_category = 'telecom'"));
  assert.ok(candidate.includes("current_rate := 1.5"));
  assert.ok(candidate.includes("NEW.category = ''telecom'' THEN ceil(NEW.price_usd * 150)"));
  assert.ok(candidate.includes("new.unit_price_syp := greatest(ceil(current_price * 150)"));
  assert.ok(candidate.includes("new.total_price_syp := round(new.unit_price_syp * new.quantity, 2)"));
  assert.ok(candidate.includes("EXECUTE v_rewritten"));
  assert.ok(candidate.includes("sync_homscard_product_usd_price"));
  assert.ok(candidate.includes("ceil(greatest(coalesce(p.price_usd,0),round(NEW.unit_cost*1.02,8))*150)"));
  assert.ok(candidate.includes("market_exchange_rate*(1+ss.fx_buffer_percent/100)/100"));
  assert.doesNotMatch(candidate, /abs\\(v_product\\.price_usd-v_expected_sale\\)/);
});

test("storefront displays customer currency without disclosing supplier costs or margin", () => {
  assert.ok(storefront.includes("أسعار الباقات بالليرة السورية الجديدة."));
  assert.doesNotMatch(storefront, /هامش الاتصالات|هامش.*2%|تكلفة المورد/);
  assert.doesNotMatch(storefront, /غير المعتمدة للربط|المعاينة فقط/);
});
