/**
 * Full HomsCard import policy.
 * Import identity is exact supplier SKU; classification never excludes a row.
 */
const CATEGORY_RULES = [
  [/اتصالات|تشريج مباشر|سيرياتيل|ام\s*تي\s*ان|syriatel|mtn/i, "telecom"],
  [/محافظ|wallet|تحويل دولارات/i, "wallet"],
  [/اشتراك|subscription|netflix|شاهد|iptv/i, "subscription"],
  [/vpn/i, "vpn"],
  [/بطاقات|gift|psn|itunes|ايتونز|ستيم|steam|فيزا/i, "gift_card"],
  [/ai|ذكاء|openai|claude|gemini|muse/i, "ai"],
  [/تطبيق|app|domains|livu|sugo|imo|meyo|yoho/i, "app"],
];
export function classifyHomsCardProduct(data = {}) {
  const sourceCategory = String(data.category ?? "").trim();
  const sourceType = String(data.product_type ?? "").trim();
  const haystack = [sourceCategory, sourceType, data.name].join(" ");
  for (const [pattern, category] of CATEGORY_RULES) if (pattern.test(haystack)) return category;
  return "game";
}
const GAME_RULE = /لعبة|game|ببجي|pubg|فري\\s*فاير|free\\s*fire|جواكر|jawaker|لودو|ludo|بلياردو|billiard|delta force|mobile legends/i;\nexport function planHomsCardImport(products = []) {
  const seen = new Set();
  return products.map((item) => {
    const sku = String(item?.id ?? item?.product_id ?? "").trim();
    if (!/^\d{1,10}$/.test(sku)) throw new Error("HOMSCARD_IMPORT_INVALID_SKU");
    if (seen.has(sku)) throw new Error("HOMSCARD_IMPORT_DUPLICATE_SKU");
    seen.add(sku);
    const data = item.data ?? item.product_data ?? item;
    const cost = Number(data.price);
    const validCost = Number.isFinite(cost) && cost > 0;
    return {
      sku,
      name: String(item.name ?? data.name ?? "").trim().slice(0, 120),
      category: classifyHomsCardProduct(data),
      source_category: String(data.category ?? "").slice(0, 120),
      source_type: String(data.product_type ?? "").slice(0, 80),
      supplier_available: data.available === true,
      supplier_availability: data.available === true ? "available" : data.available === false ? "unavailable" : "unknown",
      unit_cost: validCost ? cost : 0,
      pricing_ready: false,
      delivery_ready: false,
      input_ready: false,
      sale_enabled: false,
      params: Array.isArray(data.params) ? data.params.slice(0, 12) : [],
      qty_values: data.qty_values ?? null,
      raw: data,
    };
  });
}
