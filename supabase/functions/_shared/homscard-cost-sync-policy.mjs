const excludedAutomaticCostProductCodes = new Set([
  // These are subscription products, not part of the automatic game catalog.
  "JAWAKER_PREMIUM_SILVER",
  "JAWAKER_PREMIUM_PLUS",
]);

export function isEligibleHomsCardAutoCostMapping(localProduct) {
  if (!localProduct || typeof localProduct !== "object") return false;
  const productCode = String(localProduct.product_code ?? "").trim().toUpperCase();
  if (excludedAutomaticCostProductCodes.has(productCode)) return false;
  return ["game", "telecom"].includes(localProduct.category);
}
