/**
 * Canonical HomsCard catalog row normalization.
 * Unknown provider semantics remain unknown; never infer type, availability,
 * quantity rules, or customer-input requirements.
 */
/** @param {any} input @returns {{id: string, name: string, data: Record<string, any>}} */
export function normalizeHomsCardCatalogProduct(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("HOMSCARD_CATALOG_INVALID_ROW");
  const id = String(input.id ?? "");
  if (!/^\d{1,10}$/.test(id)) throw new Error("HOMSCARD_CATALOG_INVALID_ID");
  if (typeof input.name !== "string" || !input.name.trim() || input.name.length > 500) throw new Error("HOMSCARD_CATALOG_INVALID_NAME");
  const price = Number(input.price);
  if (!Number.isFinite(price) || price < 0) throw new Error("HOMSCARD_CATALOG_INVALID_PRICE");
  const available = typeof input.available === "boolean" ? input.available : null;
  const category = typeof input.category === "string" && input.category.trim() ? input.category.trim().slice(0, 120) : null;
  const productType = typeof input.product_type === "string" && input.product_type.trim() ? input.product_type.trim().slice(0, 80) : null;
  const image = typeof input.image === "string" && /^https:\/\//i.test(input.image) ? input.image : null;
  const description = typeof input.description === "string" ? input.description.slice(0, 4000) : null;
  const data = {
    id: Number(id), name: input.name, price, category, available,
    availability: available === true ? "available" : available === false ? "unavailable" : "unknown",
    product_type: productType, qty_values: input.qty_values ?? null,
    params: Array.isArray(input.params) ? input.params : [], image, description,
  };
  return { id, name: data.name, data };
}

/** @param {any} payload @returns {Array<{id: string, name: string, data: Record<string, any>}>} */
export function normalizeHomsCardCatalog(payload) {
  if (!payload || payload.status !== "OK" || !Array.isArray(payload.data) || payload.data.length < 1 || payload.data.length > 10000) {
    throw new Error("HOMSCARD_CATALOG_INVALID_RESPONSE");
  }
  const products = payload.data.map(normalizeHomsCardCatalogProduct);
  const ids = products.map((product) => product.id);
  if (new Set(ids).size !== ids.length) throw new Error("HOMSCARD_CATALOG_DUPLICATE_ID");
  return products;
}
