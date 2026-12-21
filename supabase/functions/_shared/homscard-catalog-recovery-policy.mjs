import { normalizeHomsCardCatalogProduct } from "./homscard-catalog-contract.mjs";

/**
 * Select only previously cached supplier SKUs belonging to preferred mappings
 * whose local products are active and visible, and which the bulk snapshot omitted.
 * A single incomplete bulk response must never turn into a global catalog deletion.
 */
export function selectHomsCardMappedRecoverySkus({
  mappings = /** @type {Array<Record<string, unknown>>} */ ([]),
  localProducts = /** @type {Array<Record<string, unknown>>} */ ([]),
  bulkProducts = /** @type {Array<Record<string, unknown>>} */ ([]),
  cachedProducts = /** @type {Array<Record<string, unknown>>} */ ([]),
  limit = 20,
} = {}) {
  const safeLimit = Math.max(0, Math.min(20, Number.isInteger(limit) ? limit : 20));
  if (safeLimit === 0) return [];

  const eligibleProductIds = new Set(localProducts
    .filter((product) => product?.is_active === true && product?.catalog_visible === true)
    .map((product) => String(product.id ?? "")));
  const bulkIds = new Set(bulkProducts.map((product) => String(product?.id ?? "")));
  const cachedIds = new Set(cachedProducts.map((product) => String(product?.product_id ?? "")));
  const seen = new Set();
  const selected = [];

  for (const mapping of mappings) {
    if (mapping?.is_preferred !== true) continue;
    if (!eligibleProductIds.has(String(mapping.product_id ?? ""))) continue;
    const sku = String(mapping.supplier_sku ?? "").trim();
    if (!/^\d{1,10}$/.test(sku) || bulkIds.has(sku) || !cachedIds.has(sku) || seen.has(sku)) continue;
    seen.add(sku);
    selected.push(sku);
    if (selected.length >= safeLimit) break;
  }
  return selected;
}

/**
 * Accept a detail response only when the provider positively confirms the exact SKU.
 * Malformed payloads and normalization failures are treated as no recovery.
 */
export function inspectHomsCardMappedProductDetail(payload, sku) {
  const expectedSku = String(sku ?? "").trim();
  if (!/^\d{1,10}$/.test(expectedSku)) return { product: null, reason: "invalid_expected_sku" };
  if (payload?.status !== "OK") return { product: null, reason: "provider_status" };
  const rows = Array.isArray(payload.data)
    ? payload.data
    : payload.data && typeof payload.data === "object" ? [payload.data] : [];
  if (rows.length === 0) return { product: null, reason: "data_missing" };
  const objectRows = rows.filter((row) => row !== null && typeof row === "object" && !Array.isArray(row));
  if (objectRows.length === 0) return { product: null, reason: "invalid_row_type" };
  const exactMatch = objectRows.find((row) => String(row.id ?? "").trim() === expectedSku);
  if (!exactMatch) return { product: null, reason: "exact_sku_missing" };
  if (typeof exactMatch.name !== "string" || !exactMatch.name.trim() || exactMatch.name.length > 500) {
    return { product: null, reason: "invalid_name" };
  }
  const price = Number(exactMatch.price);
  if (!Number.isFinite(price) || price < 0) return { product: null, reason: "invalid_price" };
  try {
    return { product: normalizeHomsCardCatalogProduct(exactMatch), reason: null };
  } catch {
    return { product: null, reason: "normalization_error" };
  }
}

export function normalizeHomsCardMappedProductDetail(payload, sku) {
  return inspectHomsCardMappedProductDetail(payload, sku).product;
}


/**
 * Recover a bounded batch of mapped SKUs from the supplier's documented
 * products_id filter. Only exact, unique SKU matches are accepted.
 */
export function inspectHomsCardMappedProductBatch(payload, skus) {
  const expected = [...new Set((Array.isArray(skus) ? skus : []).map((sku) => String(sku ?? "").trim()))];
  const failureCounts = {
    invalid_expected_sku: 0,
    provider_status: 0,
    data_missing: 0,
    duplicate_sku: 0,
    invalid_row_type: 0,
    invalid_name: 0,
    invalid_price: 0,
    normalization_error: 0,
  };
  const products = [];
  const validSkus = expected.filter((sku) => {
    if (/^\\d{1,10}$/.test(sku)) return true;
    failureCounts.invalid_expected_sku++;
    return false;
  });
  if (payload?.status !== "OK") {
    failureCounts.provider_status += validSkus.length;
    return { products, failureCounts };
  }
  if (!Array.isArray(payload.data)) {
    failureCounts.invalid_row_type += validSkus.length;
    return { products, failureCounts };
  }

  const rowsBySku = new Map();
  let objectRows = 0;
  for (const row of payload.data) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    objectRows++;
    const id = String(row.id ?? "").trim();
    if (!/^\\d{1,10}$/.test(id)) continue;
    const matches = rowsBySku.get(id) ?? [];
    matches.push(row);
    rowsBySku.set(id, matches);
  }

  for (const sku of validSkus) {
    const matches = rowsBySku.get(sku) ?? [];
    if (matches.length === 0) {
      failureCounts[objectRows === 0 && payload.data.length > 0 ? "invalid_row_type" : "data_missing"]++;
      continue;
    }
    if (matches.length !== 1) {
      failureCounts.duplicate_sku++;
      continue;
    }
    const inspected = inspectHomsCardMappedProductDetail({ status: "OK", data: matches }, sku);
    if (inspected.product) {
      products.push(inspected.product);
      continue;
    }
    const reason = inspected.reason ?? "normalization_error";
    if (Object.prototype.hasOwnProperty.call(failureCounts, reason)) failureCounts[reason]++;
    else failureCounts.normalization_error++;
  }
  return { products, failureCounts };
}
