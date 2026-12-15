import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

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

test("failed HomsCard catalog reads log bounded response metadata without supplier payloads or credentials", () => {
  assert.match(gateway, /HOMSCARD_PRODUCTS_RESPONSE_DIAGNOSTIC/);
  assert.match(gateway, /content_type: response\.headers\.get\("content-type"\)/);
  assert.match(gateway, /json_parse_ok: jsonParseOk/);
  assert.match(gateway, /response_body_length: raw\.length/);
  assert.match(gateway, /payload_keys: payloadKeys/);
  assert.match(gateway, /supplier_error_code:/);
  assert.match(gateway, /request_id: response\.headers\.get/);
  assert.match(gateway, /path === "\/products\.php" && method === "GET"/);
  assert.doesNotMatch(gateway, /console\.error\("HOMSCARD_PRODUCTS_RESPONSE_DIAGNOSTIC",\s*\{[\s\S]{0,700}raw\s*[,}]/);
  assert.doesNotMatch(gateway, /HOMSCARD_PRODUCTS_RESPONSE_DIAGNOSTIC[\s\S]{0,700}(api-token|X-Signature|HOMSCARD_API_TOKEN|HOMSCARD_HMAC_SECRET|player_id)/);
});

test("Free Fire custom-section review diagnostics expose only eligibility and price metadata", () => {
  assert.match(gateway, /BARAN_FREEFIRE_CUSTOM_SECTION_REVIEW/);
  assert.match(gateway, /BARAN_FREEFIRE_CUSTOM_SECTION_PRICE_REVIEW/);
  assert.match(gateway, /supplier_sku: id/);
  assert.match(gateway, /cost_delta:/);
  assert.match(gateway, /input_schema_ready: inputSchemaReady/);
  assert.match(gateway, /required_sale_usd:/);
  assert.doesNotMatch(gateway, /BARAN_FREEFIRE_CUSTOM_SECTION_REVIEW[\\s\\S]{0,1200}(player_id|Authorization|X-Signature|HOMSCARD_API_TOKEN|HOMSCARD_HMAC_SECRET)/);
});