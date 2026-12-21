import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeHomsCardCatalog, normalizeHomsCardCatalogProduct } from "../supabase/functions/_shared/homscard-catalog-contract.mjs";
import { inspectHomsCardMappedProductBatch, inspectHomsCardMappedProductDetail, normalizeHomsCardMappedProductDetail, selectHomsCardMappedRecoverySkus } from "../supabase/functions/_shared/homscard-catalog-recovery-policy.mjs";

const syncSource = await readFile(new URL("../supabase/functions/baran-homscard-catalog-sync/index.ts", import.meta.url), "utf8");
const connectorSource = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");
const recoverySource = await readFile(new URL("../supabase/functions/_shared/homscard-catalog-recovery-policy.mjs", import.meta.url), "utf8");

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
  assert.ok(syncSource.includes("selectHomsCardMappedRecoverySkus"));
  assert.ok(syncSource.includes("inspectHomsCardMappedProductBatch"));
  assert.ok(syncSource.includes("recovery_candidates: recoveryCandidateCount"));
  assert.ok(syncSource.includes("recovery_failure_counts: recoveryFailureCounts"));
  assert.ok(syncSource.includes("Object.prototype.hasOwnProperty.call(recoveryFailureCounts, reason)"));
  for (const reason of ["provider_status", "data_missing", "exact_sku_missing", "invalid_row_type", "invalid_name", "invalid_price", "normalization_error"]) {
    assert.ok(syncSource.includes(`${reason}: 0`));
  }
  assert.ok(syncSource.includes('missingMappedSkus.join(",")'));
  assert.ok(syncSource.includes("inspectHomsCardMappedProductBatch"));
  assert.ok(!syncSource.includes(".update({ is_present: false })"));
  assert.ok(!syncSource.includes('event_type: "product_removed"'));
});

test("catalog fallback policy is wired into the Edge Function and enforces its eligibility guards", () => {
  assert.ok(recoverySource.includes("mapping?.is_preferred !== true"));
  assert.ok(recoverySource.includes("product?.is_active === true && product?.catalog_visible === true"));
  assert.ok(recoverySource.includes('String(row.id ?? "").trim() === expectedSku'));
  assert.ok(recoverySource.includes("normalizeHomsCardCatalogProduct(exactMatch)"));
  assert.ok(recoverySource.includes("Math.min(20"));
});

test("supplier cost refresh remains based only on the complete bulk catalog", () => {
  assert.ok(syncSource.includes("catalogProducts.map((p: any): [string, any] => [String(p.id), p.data])"));
});


test("mapped recovery selects only cached, preferred, active, visible SKUs omitted from bulk", () => {
  const mappings = [
    { product_id: "active", supplier_sku: "92", is_preferred: true },
    { product_id: "active", supplier_sku: "92", is_preferred: true },
    { product_id: "active", supplier_sku: "93", is_preferred: false },
    { product_id: "inactive", supplier_sku: "94", is_preferred: true },
    { product_id: "hidden", supplier_sku: "95", is_preferred: true },
    { product_id: "active", supplier_sku: "96", is_preferred: true },
    { product_id: "active", supplier_sku: "97", is_preferred: true },
    { product_id: "active", supplier_sku: "../1", is_preferred: true },
  ];
  const localProducts = [
    { id: "active", is_active: true, catalog_visible: true },
    { id: "inactive", is_active: false, catalog_visible: true },
    { id: "hidden", is_active: true, catalog_visible: false },
  ];
  const bulkProducts = [{ id: "96" }];
  const cachedProducts = ["92", "93", "94", "95", "96"].map((product_id) => ({ product_id }));
  assert.deepEqual(selectHomsCardMappedRecoverySkus({
    mappings, localProducts, bulkProducts, cachedProducts,
  }), ["92"]);
});

test("the five known missing Free Fire SKUs are eligible for mapped recovery", () => {
  const skus = ["92", "93", "94", "95", "96"];
  const mappings = skus.map((supplier_sku, index) => ({
    product_id: "freefire-" + index,
    supplier_sku,
    is_preferred: true,
  }));
  const localProducts = skus.map((_, index) => ({
    id: "freefire-" + index,
    is_active: true,
    catalog_visible: true,
  }));
  const cachedProducts = skus.map((product_id) => ({ product_id }));
  assert.deepEqual(selectHomsCardMappedRecoverySkus({
    mappings, localProducts, cachedProducts, bulkProducts: [],
  }), skus);
});

test("mapped recovery enforces the hard 20-SKU cap even when caller requests more", () => {
  const mappings = Array.from({ length: 25 }, (_, i) => ({
    product_id: String(i), supplier_sku: String(100 + i), is_preferred: true,
  }));
  const localProducts = Array.from({ length: 25 }, (_, i) => ({
    id: String(i), is_active: true, catalog_visible: true,
  }));
  const cachedProducts = Array.from({ length: 25 }, (_, i) => ({ product_id: String(100 + i) }));
  const selected = selectHomsCardMappedRecoverySkus({
    mappings, localProducts, cachedProducts, limit: 50,
  });
  assert.equal(selected.length, 20);
  assert.equal(selected[0], "100");
  assert.equal(selected.at(-1), "119");
});

test("mapped detail recovery requires successful status and exact SKU identity", () => {
  const valid = { status: "OK", data: [{ id: "92", name: "Free Fire 583", price: "1.25" }] };
  assert.equal(normalizeHomsCardMappedProductDetail({ status: "ERROR", data: valid.data }, "92"), null);
  assert.equal(normalizeHomsCardMappedProductDetail({ status: "OK", data: [{ id: "93", name: "Wrong SKU", price: 1 }] }, "92"), null);
  assert.equal(normalizeHomsCardMappedProductDetail({ status: "OK", data: [{ id: "92", name: "Bad price", price: "NaN" }] }, "92"), null);
  assert.equal(normalizeHomsCardMappedProductDetail(valid, "../92"), null);
  const recovered = normalizeHomsCardMappedProductDetail(valid, "92");
  assert.equal(recovered.id, "92");
  assert.equal(recovered.data.name, "Free Fire 583");
  assert.equal(recovered.data.price, 1.25);
});

test("mapped detail recovery accepts a single-object response only for the exact SKU", () => {
  const recovered = normalizeHomsCardMappedProductDetail({
    status: "OK", data: { id: 95, name: "Free Fire 110", price: "0.97" },
  }, "95");
  assert.equal(recovered.id, "95");
  assert.equal(recovered.data.price, 0.97);
});


test("mapped detail recovery exposes precise safe rejection reasons without returning supplier payloads", () => {
  assert.equal(inspectHomsCardMappedProductDetail({ status: "OK", data: [] }, "92").reason, "data_missing");
  assert.equal(inspectHomsCardMappedProductDetail({ status: "OK", data: ["malformed"] }, "92").reason, "invalid_row_type");
  assert.equal(inspectHomsCardMappedProductDetail({ status: "OK", data: [{ product_id: "92", name: "Free Fire", price: 1 }] }, "92").reason, "exact_sku_missing");
  assert.equal(inspectHomsCardMappedProductDetail({ status: "OK", data: [{ id: "92", price: 1 }] }, "92").reason, "invalid_name");
  assert.equal(inspectHomsCardMappedProductDetail({ status: "OK", data: [{ id: "92", name: "Free Fire", price: "bad" }] }, "92").reason, "invalid_price");
  const accepted = inspectHomsCardMappedProductDetail({ status: "OK", data: [{ id: 92, name: "Free Fire", price: "1.25" }] }, "92");
  assert.equal(accepted.reason, null);
  assert.equal(accepted.product.id, "92");
  assert.deepEqual(Object.keys(accepted), ["product", "reason"]);
});


test("batch mapped recovery restores only exact, unique supplier SKU rows", () => {
  const skus = ["92", "93", "94", "95", "96"];
  const payload = {
    status: "OK",
    data: [
      ...skus.map((id, index) => ({ id, name: "Free Fire " + id, price: String(index + 1), available: true })),
      { id: "999", name: "Unrequested product", price: 1 },
    ],
  };
  const result = inspectHomsCardMappedProductBatch(payload, skus);
  assert.deepEqual(result.products.map((product) => product.id), skus);
  assert.equal(Object.values(result.failureCounts).reduce((sum, count) => sum + count, 0), 0);
});

test("batch mapped recovery rejects missing, duplicate, malformed and provider-error rows", () => {
  const result = inspectHomsCardMappedProductBatch({
    status: "OK",
    data: [
      { id: "92", name: "Duplicate A", price: 1 },
      { id: "92", name: "Duplicate B", price: 1 },
      { id: "93", name: "Bad price", price: "not-a-price" },
      { id: "other", name: "Wrong identity", price: 1 },
    ],
  }, ["92", "93", "94"]);
  assert.deepEqual(result.products, []);
  assert.equal(result.failureCounts.duplicate_sku, 1);
  assert.equal(result.failureCounts.invalid_price, 1);
  assert.equal(result.failureCounts.data_missing, 1);

  const rejected = inspectHomsCardMappedProductBatch({ status: "ERROR", data: [] }, ["92", "93"]);
  assert.equal(rejected.failureCounts.provider_status, 2);
});

test("catalog sync uses one documented comma-separated products_id recovery request", () => {
  assert.ok(syncSource.includes('"/products.php?products_id=" + missingMappedSkus.join(",")'));
  assert.match(syncSource, /inspectHomsCardMappedProductBatch\(detailPayload, missingMappedSkus\)/);
  assert.doesNotMatch(syncSource, /missingMappedSkus\.slice\(offset, offset \+ 5\)/);
});


test("catalog sync emits bounded recovery diagnostics without supplier payloads or secrets", () => {
  assert.ok(syncSource.includes('console.info("HOMSCARD_CATALOG_RECOVERY_DIAGNOSTIC"'));
  for (const field of [
    "bulk_product_count", "recovery_supplier_active", "preferred_mapping_count",
    "recovery_candidate_count", "recovery_candidate_skus", "recovery_http_status",
    "recovery_provider_status", "recovered_mapped_products", "recovery_failure_counts",
  ]) assert.ok(syncSource.includes(field));
  const diagnosticStart = syncSource.indexOf('console.info("HOMSCARD_CATALOG_RECOVERY_DIAGNOSTIC"');
  const diagnosticEnd = syncSource.indexOf("\n    });", diagnosticStart);
  const diagnosticBlock = syncSource.slice(diagnosticStart, diagnosticEnd);
  assert.ok(!diagnosticBlock.includes("HOMSCARD_API_TOKEN"));
  assert.ok(!diagnosticBlock.includes("HOMSCARD_HMAC_SECRET"));
  assert.ok(!diagnosticBlock.includes("detailRaw"));
});
