import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");

test("store search loads its catalog through the public read-only server gate", () => {
  const start = html.indexOf("async function loadBaranStoreSearchProducts()");
  const end = html.indexOf("async function searchStore(", start);
  assert.ok(start >= 0 && end > start, "store search loader must exist");
  const loader = html.slice(start, end);
  assert.match(loader, /sb\.functions\.invoke\("baran-order-gateway",\{body:\{action:"baran_store_search_catalog"\}\}\)/);
  assert.doesNotMatch(loader, /\.from\("products"\)/);
});

test("search catalog is public but remains a read-only server action", () => {
  assert.match(gateway, /const isPublicStoreSearchCatalog = body\?\.action === "baran_store_search_catalog"/);
  assert.match(gateway, /!isPublicStorefrontCategories && !isPublicStoreSearchCatalog/);
  const start = gateway.indexOf('if (body?.action === "baran_store_search_catalog")');
  const end = gateway.indexOf('if (body?.action === "catalog_report")', start);
  assert.ok(start >= 0 && end > start, "search catalog action must exist");
  const action = gateway.slice(start, end);
  assert.match(action, /\.eq\("is_active", true\)\.eq\("catalog_visible", true\)/);
  assert.match(action, /mapping\.is_preferred === true/);
  assert.match(action, /String\(mapping\.currency \?\? ""\)\.toUpperCase\(\) === "USD"/);
  assert.match(action, /cached\?\.product_data\?\.available === true/);
  assert.match(action, /age <= 60 \* 60 \* 1000/);
  assert.match(action, /Number\.isFinite\(cost\) && cost > 0 && Number\.isFinite\(Number\(mapping\.unit_cost\)\) && Number\(mapping\.unit_cost\) > 0/);
  assert.match(action, /linked\.length !== 1/);
  assert.match(action, /select\("product_id,supplier_id,supplier_sku,is_preferred,unit_cost,currency"\)/);
  assert.match(action, /String\(linked\[0\]\.supplier_id\) !== String\(supplier\.id\)/);
  assert.match(action, /Unknown suppliers stay hidden/);
  assert.doesNotMatch(action, /\.eq\("supplier_id", supplier\.id\)/);
  assert.doesNotMatch(action, /\.insert\(|\.update\(|\.delete\(|order\.php|wallet_transactions|baran_create_homscard/);
});

test("Jawaker customer catalog returns only active and explicitly visible products", () => {
  const start = html.indexOf("// Load only Jawaker products here");
  const end = html.indexOf("catch(error)", start);
  assert.ok(start >= 0 && end > start, "Jawaker catalog query must exist");
  const loader = html.slice(start, end);
  assert.match(loader, /\.eq\("is_active",true\)\.eq\("catalog_visible",true\)/);
});

test("category-based service catalogs require both active state and manager visibility approval", () => {
  const start = html.indexOf("async function loadBaranServiceCatalog(");
  const end = html.indexOf("\nfunction ", start + 10);
  assert.ok(start >= 0 && end > start, "service catalog loader must exist");
  const loader = html.slice(start, end);
  assert.match(loader, /\.eq\("category",category\)\.eq\("is_active",true\)\.eq\("catalog_visible",true\)/);
});
