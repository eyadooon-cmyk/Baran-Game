import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { inspectRecentCompleteHomsCardSnapshot } from "../supabase/functions/_shared/homscard-catalog-snapshot-policy.mjs";

const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const catalogStart = gateway.indexOf('if ((body?.action === "homscard_app_catalog" || body?.action === "homscard_variable_catalog"))');
const catalogEnd = gateway.indexOf('if (body?.action === "homscard_app_quote")', catalogStart);
assert.ok(catalogStart >= 0 && catalogEnd > catalogStart, "variable catalog handler must remain bounded");
const catalog = gateway.slice(catalogStart, catalogEnd);

test("full HomsCard catalog fetch is briefly cached and concurrent requests are coalesced", () => {
  assert.match(gateway, /HOMSCARD_FULL_CATALOG_TTL_MS = 20_000/);
  assert.match(gateway, /getHomscardFullCatalog\(\)/);
  assert.match(gateway, /if \(homscardFullCatalogPending\) return homscardFullCatalogPending/);
  assert.match(gateway, /homscardFullCatalogCache\.expiresAt > Date\.now\(\)/);
  assert.match(gateway, /response\.http_status === 200[\s\S]*?response\.payload\?\.status === "OK"[\s\S]*?Array\.isArray\(response\.payload\?\.data\)/);
  assert.match(catalog, /liveResponse = await getHomscardFullCatalog\(\)/);
  assert.doesNotMatch(catalog, /liveResponse = await homscardRequest\("\/products\.php\?available=1"/);
});

test("variable-game audits are fetched only for selected local SKUs, never for a hard-coded Jawaker ID", () => {
  assert.match(catalog, /const selectedVariableSkus =/);
  assert.match(catalog, /catalog_group === "homscard_variable"/);
  assert.match(catalog, /\.in\("product_id", selectedVariableSkus\)/);
  assert.match(catalog, /latestAudit\.set\(String\(row\.product_id\), row\)/);
  assert.doesNotMatch(catalog, /\.eq\("product_id", "865"\)/);
  assert.doesNotMatch(catalog, /isJawakerToken|product_id\) === "865"/);
});test("game sections load only visible HomsCard game products and filter by verified identity", () => {
  assert.match(catalog, /catalogSection !== "apps" && catalogSection !== "wallets"/);
  assert.match(catalog, /\.eq\("catalog_visible", true\)/);
  assert.match(catalog, /\.eq\("catalog_group", "homscard_fixed"\)\.eq\("category", "game"\)/);
  assert.match(catalog, /const gameScope =/);
  assert.match(catalog, /item\.game_scope === catalogSection/);
  assert.doesNotMatch(catalog, /product_code\.like\.PUBG_|product_code\.like\.FREEFIRE_|product_code\.like\.JAWAKER_|product_code\.like\.HOMSCARD_/);
  assert.match(catalog, /catalogSection === "all" \|\| catalogSection === "wallets"/);
  assert.match(catalog, /catalogSection === "apps" \? !isAppCategory : isAppCategory/);
  assert.match(catalog, /catalogSection !== "all" && !\["games","pubg","freefire","jawaker","apps"\]\.includes\(catalogSection\)/);
});test("all selected game packages and variable products use one live selected-product preflight", () => {
  assert.match(gateway, /\/products\.php\?products_id=/);
  assert.match(gateway, /HOMSCARD_SELECTED_PRODUCT_PREFLIGHT_FAILED/);
  assert.match(gateway, /homscard_selected_quote/);
  assert.match(gateway, /homscard_selected_create_order/);
  assert.match(gateway, /homscardDispatchOrder\(/);
  assert.doesNotMatch(gateway, /homscard_variable_quote|homscard_fixed_quote|HOMSCARD_VARIABLE_ORDER_PREFLIGHT_FAILED/);
});

test("live HomsCard cost drift does not invalidate a selected mapping; fixed-package sale floor still covers live cost plus markup", () => {
  const selectedReadyStart = gateway.indexOf("const selectedReady =");
  const selectedReadyEnd = gateway.indexOf("const image =", selectedReadyStart);
  assert.ok(selectedReadyStart >= 0 && selectedReadyEnd > selectedReadyStart, "selected product eligibility must remain bounded");
  const eligibility = gateway.slice(selectedReadyStart, selectedReadyEnd);
  assert.match(eligibility, /Number\.isFinite\(cost\) && cost > 0/);
  assert.match(eligibility, /Number\.isFinite\(supplierCost\) && supplierCost > 0/);
  assert.doesNotMatch(eligibility, /Math\.abs\(cost - supplierCost\)/);
  assert.doesNotMatch(gateway, /Math\.abs\(cost - Number\(mapping\.unit_cost\)\)/, "cached catalog eligibility must tolerate supplier price drift");

  const packagePricingStart = gateway.indexOf('if (productType === "package")', selectedReadyEnd);
  const packagePricingEnd = gateway.indexOf('} else {', packagePricingStart);
  assert.ok(packagePricingStart >= 0 && packagePricingEnd > packagePricingStart, "fixed package pricing guard must remain bounded");
  const packagePricing = gateway.slice(packagePricingStart, packagePricingEnd);
  assert.match(packagePricing, /const expectedUsd = Number\(\(cost \* \(1 \+ markup \/ 100\)\)\.toFixed\(2\)\)/);
  assert.match(packagePricing, /saleUsd \+ 0\.000001 < expectedUsd/);
});

test("HomsCard catalog diagnostics keep review states informational and supplier failure metadata bounded", () => {
  assert.match(gateway, /console\.info\("BARAN_FREEFIRE_CUSTOM_SECTION_REVIEW"/);
  assert.match(gateway, /console\.info\("BARAN_FREEFIRE_CUSTOM_SECTION_PRICE_REVIEW"/);
  assert.doesNotMatch(gateway, /console\.error\("BARAN_FREEFIRE_CUSTOM_SECTION_(?:REVIEW|PRICE_REVIEW)"/);
  assert.match(gateway, /HOMSCARD_PRODUCTS_RESPONSE_DIAGNOSTIC/);
  const requestStart = gateway.indexOf("async function homscardRequest");
  const requestEnd = gateway.indexOf("// Read the complete supplier catalog", requestStart);
  const requestBlock = gateway.slice(requestStart, requestEnd);
  assert.match(requestBlock, /json_parse_ok: jsonParseOk/);
  assert.match(requestBlock, /response_body_length: raw\.length/);
  assert.match(requestBlock, /payload_keys: payloadKeys/);
  assert.doesNotMatch(requestBlock, /console\.error\([^\n]*raw\b/);
  assert.doesNotMatch(requestBlock, /console\.error\([^\n]*token\b/i);
});


test("game catalog can use only a complete successful sync snapshot within 35 minutes", () => {
  const now = Date.parse("2026-12-22T12:35:00.000Z");
  const run = { status: "success", product_count: 2, started_at: "2026-12-22T12:00:00.000Z", completed_at: "2026-12-22T12:05:00.000Z" };
  const rows = ["92", "94"].map(product_id => ({
    product_id, is_present: true, last_seen_at: "2026-12-22T12:04:00.000Z",
    product_data: { id: Number(product_id), name: "Free Fire", price: 1.25, available: true, product_type: "package", params: ["Player ID"] },
  }));
  assert.equal(inspectRecentCompleteHomsCardSnapshot({ run, rows, now }).valid, true);
  assert.equal(inspectRecentCompleteHomsCardSnapshot({ run: { ...run, completed_at: "2026-12-22T11:59:00.000Z" }, rows, now }).reason, "invalid_run_window");
  assert.equal(inspectRecentCompleteHomsCardSnapshot({ run: { ...run, completed_at: "2026-12-22T11:59:00.000Z", started_at: "2026-12-22T11:50:00.000Z" }, rows, now }).reason, "snapshot_expired");
  assert.equal(inspectRecentCompleteHomsCardSnapshot({ run: { ...run, product_count: 3 }, rows, now }).reason, "incomplete_row_count");
  assert.equal(inspectRecentCompleteHomsCardSnapshot({ run: { ...run, status: "failed" }, rows, now }).reason, "run_not_successful");
  assert.equal(inspectRecentCompleteHomsCardSnapshot({ run, rows: [rows[0], { ...rows[1], product_data: { ...rows[1].product_data, id: 999 } }], now }).reason, "invalid_cached_product");
});

test("recent snapshot fallback is game-catalog display-only and does not replace live checkout preflight", () => {
  assert.match(gateway, /allowRecentGameSnapshot = body\?\.action === "homscard_variable_catalog"/);
  assert.match(gateway, /\["games", "pubg", "freefire", "jawaker"\]\.includes\(catalogSection\)/);
  assert.match(gateway, /catalog_source: catalogSource/);
  assert.match(gateway, /HOMSCARD_SELECTED_PRODUCT_PREFLIGHT_FAILED/);
  assert.match(gateway, /homscardRequest\("\/products\.php\?products_id="/);
});
