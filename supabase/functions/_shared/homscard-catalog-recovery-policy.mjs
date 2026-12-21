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
