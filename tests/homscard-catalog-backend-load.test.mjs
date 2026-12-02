import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const catalogStart = gateway.indexOf('if ((body?.action === "homscard_app_catalog" || body?.action === "homscard_variable_catalog"))');
const catalogEnd = gateway.indexOf('if (body?.action === "homscard_app_quote")', catalogStart);
assert.ok(catalogStart >= 0 && catalogEnd > catalogStart, "variable catalog handler must remain bounded");
const catalog = gateway.slice(catalogStart, catalogEnd);

test("full HomsCard catalog fetch is briefly cached and concurrent requests are coalesced", () => {
  assert.match(gateway, /HOMSCARD_AVAILABLE_CATALOG_TTL_MS = 20_000/);
  assert.match(gateway, /getHomscardAvailableCatalog\(\)/);
  assert.match(gateway, /if \(homscardAvailableCatalogPending\) return homscardAvailableCatalogPending/);
  assert.match(gateway, /homscardAvailableCatalogCache\.expiresAt > Date\.now\(\)/);
  assert.match(gateway, /response\.http_status === 200[\s\S]*?response\.payload\?\.status === "OK"[\s\S]*?Array\.isArray\(response\.payload\?\.data\)/);
  assert.match(catalog, /liveResponse = await getHomscardAvailableCatalog\(\)/);
  assert.doesNotMatch(catalog, /liveResponse = await homscardRequest\("\/products\.php\?available=1"/);
});

test("only Jawaker reads its one required page-audit row; no full 1000-row audit scan", () => {
  assert.match(catalog, /catalogSection === "all" \|\| catalogSection === "jawaker"/);
  assert.match(catalog, /\.eq\("product_id", "865"\)\.eq\("page_status", "success"\)/);
  assert.match(catalog, /\.limit\(1\)/);
  assert.doesNotMatch(catalog, /\.limit\(1000\)/);
});

test("section requests skip unrelated fixed products, wallet mappings, and product processing", () => {
  assert.match(catalog, /catalogSection !== "apps" && catalogSection !== "wallets"/);
  assert.match(catalog, /catalogSection === "pubg"\) fixedRowsQuery = fixedRowsQuery\.or\(/);
  assert.match(catalog, /catalogSection === "freefire"\) fixedRowsQuery = fixedRowsQuery\.or\(/);
  assert.match(catalog, /catalogSection === "jawaker"\) fixedRowsQuery = fixedRowsQuery\.or\(/);
  assert.match(catalog, /product_code\.like\.PUBG_%/);
  assert.match(catalog, /product_code\.like\.FREEFIRE_%/);
  assert.match(catalog, /product_code\.like\.JAWAKER_%/);
  assert.match(catalog, /product_code\.like\.HOMSCARD_%/);
  assert.match(catalog, /catalogSection === "all" \|\| catalogSection === "wallets"/);
  assert.match(catalog, /catalogSection === "apps" \? !isAppCategory : isAppCategory/);
  assert.match(catalog, /catalogSection !== "all" && !\["pubg","freefire","jawaker","apps"\]\.includes\(catalogSection\)/);
});

test("catalog performance changes do not replace the live single-product quote and order preflight paths", () => {
  assert.match(gateway, /\/products\.php\?products_id=/);
  assert.match(gateway, /HOMSCARD_VARIABLE_ORDER_PREFLIGHT_FAILED/);
  assert.match(gateway, /homscard_variable_create_order/);
  assert.match(gateway, /homscardDispatchOrder\(/);
});
