import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261202170000_remove_legacy_homscard_checkout_rpcs.sql", import.meta.url), "utf8");
const variableUi = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");
const packageAuditMigration = await readFile(new URL("../supabase/migrations/20261230163000_allow_api_verified_pubg_packages.sql", import.meta.url), "utf8");

test("one HomsCard game catalog is driven by visible local products and preferred supplier mappings", () => {
  assert.match(gateway, /\.eq\("catalog_visible", true\)/);
  assert.match(gateway, /\.eq\("catalog_group", "homscard_fixed"\)\.eq\("category", "game"\)/);
  assert.match(gateway, /const selectedLocal = product\.catalog_group === "homscard_fixed"/);
  assert.match(gateway, /const sku = String\(mapping\.supplier_sku \?\? ""\)\.trim\(\)/);
  assert.match(gateway, /liveById\.get\(sku\)/);
  assert.match(gateway, /live\.available !== true/);
  assert.match(gateway, /live\.product_type \?\? ""\)\.toLowerCase\(\) !== "package"/);
  assert.match(gateway, /price_verified_live: true/);
});

test("game sections are resolved from verified supplier/local identity, not SKU or product-code allowlists", () => {
  assert.match(gateway, /const gameScope = \/\(pubg\|ببجي\)\/i\.test\(sectionIdentity\)/);
  assert.match(gateway, /catalogSection === gameScope/);
  assert.match(gateway, /item\.game_scope === catalogSection/);
  assert.match(gateway, /const gameIdentityMatches = \(item: any\)/);
  assert.doesNotMatch(gateway, /HOMSCARD_APPROVED_FIXED_SKUS_BY_CODE|HOMSCARD_APPROVED_FREEFIRE_FIXED_SKUS|HOMSCARD_APPROVED_VARIABLE_GAME_SKUS/);
  assert.doesNotMatch(gateway, /String\(item\.product_id\) === "865"/);
});

test("new variable game products are not restricted to Jawaker SKU 865", () => {
  assert.match(gateway, /const scopedProducts = isCustomSection[\s\S]*result\.filter\(gameIdentityMatches\)/);
  assert.match(gateway, /result\.filter\(gameIdentityMatches\)/);
  assert.match(gateway, /selectedLocalVariable/);
  assert.match(gateway, /catalogGroup === "homscard_variable"/);
});

test("fixed game margin is validated in saved SYP and not vetoed by internal USD reference", () => {
  assert.match(gateway, /const minimumSaleSyp = Number\(\(liveCostAtMarketSyp \* \(1 \+ productMarkup \/ 100\)\)\.toFixed\(2\)\)/);
  assert.match(gateway, /savedSaleSyp \+ 0\.001 < minimumSaleSyp/);
  assert.doesNotMatch(gateway, /minimumSaleUsd/);
});

test("API-verified fixed game packages can use the verified Player ID mapping without an old page scrape", () => {
  assert.match(packageAuditMigration, /ai\.page_status='not_checked'/);
  assert.match(packageAuditMigration, /v_product\.category='game'/);
  assert.match(packageAuditMigration, /v_product\.catalog_group='homscard_fixed'/);
  assert.match(packageAuditMigration, /product_type/);
  assert.match(packageAuditMigration, /NOT \(/);
  assert.doesNotMatch(packageAuditMigration, /UPDATE public\.(orders|products)|DELETE FROM public\.fx_rate_snapshots/i);
});

test("fixed game availability reflects a fresh HomsCard balance without hiding verified prices", () => {
  assert.match(gateway, /readFreshHomscardBalance/);
  assert.match(gateway, /baran_homscard_admin_monitor_snapshot/);
  assert.match(gateway, /now - checkedAt > 10 \* 60 \* 1000/);
  assert.match(gateway, /supplierBalanceEvidence\.balance >= supplierBalanceCost/);
  assert.match(gateway, /availability_state: supplierAvailabilityState/);
  assert.match(gateway, /price_verified_live: true/);
});

test("all managed game products use the selected-product quote, create and status-check routes", () => {
  assert.match(variableUi, /action:"homscard_selected_quote"/);
  assert.match(variableUi, /action:"homscard_selected_create_order"/);
  assert.match(variableUi, /action:"homscard_selected_check_order"/);
  assert.doesNotMatch(variableUi, /action:"homscard_fixed_quote"|action:"homscard_fixed_create_order"|action:"homscard_variable_create_order"/);
  assert.doesNotMatch(variableUi, /APPROVED_FIXED_GAME_CODES|APPROVED_FIXED_FREEFIRE_CODES|approvedPubgCodes|approvedJawakerCodes/);
  assert.match(variableUi, /\["homscard_fixed","homscard_variable"\]/);
});

test("legacy create-order HTTP actions fail closed and cannot dispatch orders", () => {
  const start = gateway.indexOf("// Retire duplicate legacy create-order endpoints.");
  const end = gateway.indexOf('if (body?.action === "homscard_selected_quote"', start);
  assert.ok(start >= 0 && end > start);
  const retired = gateway.slice(start, end);
  assert.match(retired, /LEGACY_CHECKOUT_RETIRED/);
  assert.match(retired, /charged:false,order_created:false/);
  assert.doesNotMatch(retired, /baran_create_homscard_|homscardDispatchOrder/);
  assert.match(retired, /homscard_fixed_create_order" \|\| body\?\.action === "homscard_variable_create_order"/);
  assert.doesNotMatch(gateway, /admin\.rpc\("baran_create_homscard_(fixed|variable)_order"/);
});

test("obsolete hard-coded database checkout RPCs are dropped while the selected RPC is retained", () => {
  assert.match(migration, /drop function if exists public\.baran_create_homscard_fixed_order/);
  assert.match(migration, /drop function if exists public\.baran_create_homscard_variable_order/);
  assert.match(migration, /comment on function public\.baran_create_homscard_selected_order/);
  assert.match(gateway, /baran_create_homscard_selected_order/);
  assert.doesNotMatch(gateway, /baran_create_homscard_fixed_order|baran_create_homscard_variable_order/);
});

test("live supplier identity, Player ID, price floor and selected purchase controls remain mandatory", () => {
  assert.match(gateway, /params\.length!==1/);
  assert.match(gateway, /player\\s\*id/);
  assert.doesNotMatch(gateway, /Math\.abs\(cost-Number\(mapping\.unit_cost\)\)>0\.000001/);
  assert.match(gateway, /HOMSCARD_LIVE_COST_MARGIN_BLOCKED/);
  assert.match(gateway, /p_verified_supplier_unit_cost:cost/);
  assert.match(gateway, /baran_homscard_selected_purchase_allows/);
  assert.match(gateway, /Number\(product\.price_usd\) \+ 0\.000001 < expectedSaleUsd/);
  assert.match(gateway, /Number\(selectedProduct\.price_usd\) \+ 0\.000001 >= Number\(\(cost \* 1\.02\)\.toFixed\(8\)\)/);
  assert.match(gateway, /baran_create_homscard_selected_order/);
  assert.match(gateway, /homscardDispatchOrder\(admin,created/);
});
