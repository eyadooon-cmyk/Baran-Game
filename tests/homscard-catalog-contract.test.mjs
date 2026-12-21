import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeHomsCardCatalog, normalizeHomsCardCatalogProduct } from "../supabase/functions/_shared/homscard-catalog-contract.mjs";

const syncSource = await readFile(new URL("../supabase/functions/baran-homscard-catalog-sync/index.ts", import.meta.url), "utf8");
const connectorSource = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");

test("canonical contract preserves unknown provider semantics", () => {
  const product = normalizeHomsCardCatalogProduct({ id: 95, name: "Free Fire 110", price: "0.97" });
  assert.equal(product.id, "95");
  assert.equal(product.data.price, 0.97);
  assert.equal(product.data.available, null);
  assert.equal(product.data.availability, "unknown");
  assert.equal(product.data.product_type, null);
  assert.deepEqual(product.data.params, []);
});

test("canonical contract normalizes known values and bounds descriptions", () => {
  const product = normalizeHomsCardCatalogProduct({
    id: "96", name: "Free Fire 210", price: 1.25, available: true,
    category: " games ", product_type: " package ", image: "https://cdn.example/item.png",
    description: "x".repeat(4500), params: [{ name: "player_id" }], qty_values: [1, 2],
  });
  assert.equal(product.data.availability, "available");
  assert.equal(product.data.category, "games");
  assert.equal(product.data.product_type, "package");
  assert.equal(product.data.description.length, 4000);
  assert.equal(product.data.image, "https://cdn.example/item.png");
  assert.deepEqual(product.data.params, [{ name: "player_id" }]);
  assert.deepEqual(product.data.qty_values, [1, 2]);
});

test("canonical contract rejects malformed product identity, name, and price", () => {
  for (const input of [
    { id: "../1", name: "x", price: 1 },
    { id: "1", name: " ", price: 1 },
    { id: "1", name: "x", price: -1 },
    { id: "1", name: "x", price: "not-a-price" },
  ]) assert.throws(() => normalizeHomsCardCatalogProduct(input));
});

test("canonical contract rejects invalid and duplicate catalog snapshots", () => {
  assert.throws(() => normalizeHomsCardCatalog({ status: "ERROR", data: [] }));
  assert.throws(() => normalizeHomsCardCatalog({ status: "OK", data: [] }));
  assert.throws(() => normalizeHomsCardCatalog({ status: "OK", data: [
    { id: 1, name: "A", price: 1 }, { id: "1", name: "B", price: 2 },
  ] }), /DUPLICATE_ID/);
});

test("catalog sync and admin connector consume the same canonical contract", () => {
  assert.match(syncSource, /normalizeHomsCardCatalog\(payload\)/);
  assert.match(connectorSource, /normalizeHomsCardCatalog\(data\)/);
});



test("catalog sync never globally removes cache rows from a single bulk snapshot", () => {
  assert.ok(syncSource.includes("missing_from_snapshot: missingFromSnapshot"));
  assert.ok(syncSource.includes("recovered_mapped_products: recoveredMappedProducts"));
  assert.ok(syncSource.includes("/products.php?products_id="));
  assert.ok(syncSource.includes("Bound concurrency to avoid turning a sync into a supplier request burst"));
  assert.ok(!syncSource.includes(".update({ is_present: false })"));
  assert.ok(!syncSource.includes('event_type: "product_removed"'));
});

test("catalog fallback is restricted to active, visible preferred mappings and exact SKU matches", () => {
  assert.ok(syncSource.includes('.eq("is_preferred", true)'));
  assert.ok(syncSource.includes("p.is_active === true && p.catalog_visible === true"));
  assert.ok(syncSource.includes('String(item?.id ?? "").trim() === sku'));
  assert.ok(syncSource.includes("normalizeHomsCardCatalogProduct(matchingRow)"));
  assert.ok(syncSource.includes(".slice(0, 20)"));
});

test("supplier cost refresh remains based only on the complete bulk catalog", () => {
  assert.ok(syncSource.includes("catalogProducts.map((p: any): [string, any] => [String(p.id), p.data])"));
});
