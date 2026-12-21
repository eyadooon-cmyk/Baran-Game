/**
 * Full HomsCard import policy.
 * Every valid supplier SKU is retained; readiness is intentionally fail-closed.
 */
const CATEGORY_RULES = [
  [/اتصالات|تشريج مباشر|اكواد\\s*تشريج|أيام\\s*بدون\\s*دولارات|ميغات|سيرياتيل|ام\\s*تي\\s*ان|syriatel|mtn|\\balfa\\b|\\btouch\\b|validity|credit/i, "telecom"],
  [/محافظ|wallet|تحويل دولارات|دولارات الفا/i, "wallet"],
  [/اشتراك|subscription|netflix|شاهد|iptv|\\blook\\b|\\bwatch\\b|شامنا/i, "subscription"],
  [/vpn/i, "vpn"],
  [/بطاقات|gift|psn|itunes|ايتونز|ستيم|steam|فيزا|شي\\s*ان|shein|roblox/i, "gift_card"],
  [/ai|ذكاء|openai|chatgpt|claude|gemini|muse/i, "ai"],
  [/تطبيق|app|domains|livu|sugo|imo|meyo|yoho|tumile|mixu|ddlive|yalla\\s*live|weplay|نجوم\\s*تيلجرام|telegram\\s*stars/i, "app"],
];
const GAME_RULE = /ألعاب|العاب|لعبة|game|ببجي|pubg|فري\\s*فاير|free\\s*fire|جواكر|jawaker|لودو|ludo|بلياردو|billiard|delta force|mobile legends|انتقام\\s*السلاطين|whiteout survival/i;
export function classifyHomsCardProduct(data = {}) {
  const haystack = [data.category, data.product_type, data.name].map(v => String(v ?? "")).join(" ");
  for (const [pattern, category] of CATEGORY_RULES) if (pattern.test(haystack)) return category;
  return "game";
}
export function planHomsCardImport(products = []) {
  if (!Array.isArray(products)) throw new Error("HOMSCARD_IMPORT_INVALID_BATCH");
  const seen = new Set();
  return products.map((item) => {
    const sku = String(item?.id ?? item?.product_id ?? "").trim();
    if (!/^\d{1,10}$/.test(sku)) throw new Error("HOMSCARD_IMPORT_INVALID_SKU");
    if (seen.has(sku)) throw new Error("HOMSCARD_IMPORT_DUPLICATE_SKU");
    seen.add(sku);
    const data = item.data ?? item.product_data ?? item;
    const haystack = [data.category, data.product_type, data.name].map(v => String(v ?? "")).join(" ");
    const cost = Number(data.price);
    const validCost = Number.isFinite(cost) && cost > 0;
    return {
      sku,
      name: String(item.name ?? data.name ?? "").trim().slice(0, 120),
      category: classifyHomsCardProduct(data),
      classification_status: CATEGORY_RULES.some(([pattern]) => pattern.test(haystack)) || GAME_RULE.test(haystack) ? "classified" : "unclassified",
      source_category: String(data.category ?? "").slice(0, 120),
      source_type: String(data.product_type ?? "").slice(0, 80),
      supplier_available: data.available === true ? true : data.available === false ? false : null,
      supplier_availability: data.available === true ? "available" : data.available === false ? "unavailable" : "unknown",
      unit_cost: validCost ? cost : 0,
      pricing_ready: false,
      delivery_ready: false,
      input_ready: false,
      sale_enabled: false,
      params: data.params ?? [],
      qty_values: data.qty_values ?? null,
    };
  });
}
