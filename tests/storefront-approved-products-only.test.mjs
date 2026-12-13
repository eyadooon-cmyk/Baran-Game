import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("store search returns only active products explicitly approved for customer visibility", () => {
  const start = html.indexOf("async function loadBaranStoreSearchProducts()");
  const end = html.indexOf("async function searchStore(", start);
  assert.ok(start >= 0 && end > start, "store search loader must exist");
  const loader = html.slice(start, end);
  assert.match(loader, /\.eq\("is_active",true\)\.eq\("catalog_visible",true\)/);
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

test("customer-facing product listing paths do not silently treat is_active as visibility approval", () => {
  const searchStart = html.indexOf("async function loadBaranStoreSearchProducts()");
  const searchEnd = html.indexOf("async function searchStore(", searchStart);
  const jawakerStart = html.indexOf("// Load only Jawaker products here");
  const jawakerEnd = html.indexOf("catch(error)", jawakerStart);
  const serviceStart = html.indexOf("async function loadBaranServiceCatalog(");
  const serviceEnd = html.indexOf("\nfunction ", serviceStart + 10);
  for (const block of [
    html.slice(searchStart, searchEnd),
    html.slice(jawakerStart, jawakerEnd),
    html.slice(serviceStart, serviceEnd),
  ]) {
    assert.match(block, /catalog_visible/);
  }
});
