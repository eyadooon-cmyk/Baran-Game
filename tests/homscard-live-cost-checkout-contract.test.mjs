import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const candidate = await readFile(new URL("../supabase/migration-recovery/candidates/20261214120000_homscard_live_cost_checkout_contract.sql", import.meta.url), "utf8");

test("selected checkout passes the verified live HomsCard cost to the transactional RPC", () => {
  assert.match(gateway, /p_verified_supplier_unit_cost:cost/);
  assert.match(gateway, /HOMSCARD_SELECTED_PRODUCT_PREFLIGHT_FAILED/);
  assert.doesNotMatch(gateway, /Math\.abs\(cost-Number\(mapping\.unit_cost\)\)/);
});

test("live supplier cost is compared with the saved SYP retail price using the live market FX reference", () => {
  assert.match(gateway, /from\("fx_rate_state"\)/);
  assert.match(gateway, /async function readFreshMarketFxEvidence/);
  assert.match(gateway, /const marketFxEvidence = await readFreshMarketFxEvidence\(admin\)/);
  assert.match(gateway, /const marketRateNew = Number\(marketFxEvidence\?\.sellNew\)/);
  assert.match(gateway, /const costAtMarketSyp=Number\(\(cost\*marketRateNew\)\.toFixed\(2\)\)/);
  assert.match(gateway, /const savedRetailUnitSyp=Number\(product\.price_syp\)/);
  assert.match(gateway, /savedRetailUnitSyp\+0\.001>=costAtMarketSyp/);
  assert.match(gateway, /const saleSyp=Number\(\(savedRetailUnitSyp\*quantity\)\.toFixed\(2\)\)/);
  assert.match(gateway, /HOMSCARD_LIVE_COST_MARGIN_BLOCKED/);
});

test("SQL candidate validates the live cost and uses it for margin and balance checks", () => {
  assert.match(candidate, /p_verified_supplier_unit_cost numeric/);
  assert.match(candidate, /v_cost:=p_verified_supplier_unit_cost/);
  assert.match(candidate, /v_cost\*\(1\+v_markup\/100\)/);
  assert.match(candidate, /v_estimated_cost:=p_verified_supplier_unit_cost\*v_order\.quantity/);
  assert.doesNotMatch(candidate, /UPDATE public\.supplier_products/i);
  assert.doesNotMatch(candidate, /UPDATE public\.products/i);
});

test("new overloads are service-role-only and existing signatures remain untouched", () => {
  assert.match(candidate, /REVOKE ALL ON FUNCTION public\.baran_supplier_prepare_order\(uuid,numeric\)\s+FROM PUBLIC, anon, authenticated/i);
  assert.match(candidate, /GRANT EXECUTE ON FUNCTION public\.baran_supplier_prepare_order\(uuid,numeric\)\s+TO service_role/i);
  assert.match(candidate, /REVOKE ALL ON FUNCTION public\.baran_create_homscard_selected_order\(uuid,text,integer,text,text,uuid,numeric\)\s+FROM PUBLIC, anon, authenticated/i);
  assert.match(candidate, /GRANT EXECUTE ON FUNCTION public\.baran_create_homscard_selected_order\(uuid,text,integer,text,text,uuid,numeric\)\s+TO service_role/i);
});

test("selected catalog products remain eligible when the live cost differs from the sync mapping", () => {
  const start = gateway.indexOf("const selectedLocalVariable =");
  const end = gateway.indexOf("const cost = Number(item?.price);", start);
  assert.ok(start >= 0 && end > start, "selected catalog eligibility block must exist");
  const eligibility = gateway.slice(start, end);
  assert.match(eligibility, /pricing\.supplierCurrency === "USD"/);
  assert.match(eligibility, /Number\(pricing\.supplierUnitCost\) > 0/);
  assert.doesNotMatch(eligibility, /Math\.abs\(Number\(item\?\.price\) - Number\(pricing\.supplierUnitCost\)\)/);
});


test("telecom checkout keeps its live supplier-cost guard but the catalog exposes only saved SYP retail prices", () => {
  const start = gateway.indexOf("const selectedForCheckout = Boolean(selectedProduct && selectedMapping)");
  const end = gateway.indexOf("// Only manager-approved local SYP retail prices are customer-visible.", start);
  assert.ok(start >= 0 && end > start, "telecom checkout eligibility block must exist");
  const eligibility = gateway.slice(start, end);
  assert.match(eligibility, /Number\(selectedProduct\.price_usd\) \+ 0\.000001 >= Number\(\(cost \* 1\.02\)\.toFixed\(8\)\)/);
  assert.match(eligibility, /Math\.ceil\(cost \* 1\.02 \* 150/);
  assert.doesNotMatch(eligibility, /Math\.abs\(Number\(selectedMapping\.unit_cost\) - cost\)/);
  const catalogPrice = gateway.slice(end, gateway.indexOf("const image", end));
  assert.match(catalogPrice, /if \(!selectedForCheckout\) \{\s*excludedUnmatched\+\+;\s*continue;/);
  assert.match(catalogPrice, /const salePriceSyp = Number\(selectedProduct\.price_syp\)/);
  assert.doesNotMatch(catalogPrice, /Math\.ceil\(cost \* 1\.02 \* 150/);
});
