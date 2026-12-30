import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const storefront = await readFile(new URL("../baran-storefront-catalog.js", import.meta.url), "utf8");
const catalogUi = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");

test("dedicated games scope reads all supported live HomsCard game SKUs without mixing apps or wallets", () => {
  assert.match(gateway, /new Set\(\["all", "games", "pubg", "freefire", "jawaker", "apps", "wallets"\]\)/);
  assert.match(gateway, /homscardRequest\("\/products\.php", "GET"\)/);
  assert.match(gateway, /const isGameCatalogItem = !isWalletCategory && !isTelecomCategory && !isAppCategory/);
  assert.match(gateway, /gameCategories\.has\(categoryKey\).*category\.startsWith\("ألعاب"\)/s);
  assert.match(gateway, /catalogSection === "all" \|\| catalogSection === "games"/);
  assert.match(gateway, /\["all", "games", "pubg", "freefire", "jawaker"\]\.includes\(catalogSection\)/);
  assert.match(gateway, /const scopedApps = !isCustomSection && \(catalogSection === "all" \|\| catalogSection === "apps"\)/);
});

test("uncategorized supported games are grouped by product title without admitting code or account products", () => {
  assert.ok(gateway.includes('name: "Clash of Clans"'));
  assert.ok(gateway.includes('name: "Clash Royale"'));
  assert.ok(gateway.includes('name: "Brawl Stars"'));
  assert.ok(gateway.includes('name: "Call of Duty"'));
  assert.ok(gateway.includes('source_category: publicText(storefrontGameCategory, 80)'));
  assert.ok(gateway.includes('excludedGameIdentity'));
});

test("unselected and incomplete game products are preview-only and do not receive a customer sale price", () => {
  const start = gateway.indexOf("const previewProduct = {");
  const end = gateway.indexOf("const audit = latestAudit.get(id);", start);
  assert.ok(start >= 0 && end > start);
  const preview = gateway.slice(start, end);
  assert.match(preview, /price_review_required: true/);
  assert.match(preview, /preview_only: true/);
  assert.match(preview, /available: item\?\.available === true/);
  assert.doesNotMatch(preview, /sale_unit_syp|price_syp|sale_unit_usd|price_usd/);
  assert.match(gateway, /preview_only: !selectedLocalProduct/);
  assert.match(gateway, /\.\.\.\(selectedLocalProduct && hasSupplierCost && hasQuantityLimits/);
});

test("admin-selected variable games retain the guarded selected-product checkout path", () => {
  assert.match(gateway, /selectedLocalVariable = !!pricing && !!pricing\.productCode/);
  assert.match(gateway, /pricing\.productActive === true && pricing\.catalogVisible === true/);
  assert.match(gateway, /selectedLocalProduct = selectedLocalVariable/);
  assert.match(gateway, /baran_homscard_selected_purchase_allows/);
  assert.match(gateway, /live\.available!==true/);
  assert.match(catalogUi, /const isSelectedHomsCardProduct=/);
  assert.match(catalogUi, /detailsBuy\.disabled=product\.preview_only===true\|\|!\(fixedGame\|\|selectedProduct\)\|\|product\.available===false/);
});

test("catalog cache version invalidates pre-fix PUBG and games snapshots", () => {
  assert.match(catalogUi, /CATALOG_CACHE_PREFIX="baran_homscard_catalog_section_v2_"/);
});

test("live game products appear as native game cards instead of a separate full-catalog entry", () => {
  assert.doesNotMatch(storefront, /كتالوج الألعاب الكامل/);
  assert.match(storefront, /catalog_section:"games"/);
  assert.match(storefront, /liveGameCategories/);
  assert.match(storefront, /id:"games:"\+encodeURIComponent\(item.name\)/);
  assert.match(catalogUi, /startsWith\("custom:games:"\)/);
  assert.match(catalogUi, /customGameName/);
  assert.match(catalogUi, /fixedSkuSet=new Set/);
  assert.match(catalogUi, /fixedGameProducts:\(\["pubg","freefire","jawaker","games"\]/);
  assert.match(catalogUi, /products:\(\["jawaker","games"\]/);
});

test("the full-games catalog UI keeps preview products non-purchasable", () => {
  assert.match(catalogUi, /preview_only===true/);
  assert.match(catalogUi, /detailsBuy\.disabled=product\.preview_only===true\|\|!\(fixedGame\|\|selectedProduct\)\|\|product\.available===false/);
  assert.match(catalogUi, /if\(isApprovedFixedGame\(activeProduct\)\|\|isSelectedHomsCardProduct\(activeProduct\)\)openCheckout\(activeProduct\)/);
});

test("customer game cards are restricted to approved HomsCard categories while preserving PUBG and Free Fire routing", () => {
  for (const token of [
    'const approvedGameKey=value=>',
    '"pubg"',
    '"yalla-ludo"',
    '"jawaker"',
    '"freefire"',
    '"whiteout-survival"',
    '"lords-mobile"',
    '"mobile-legends"',
    '"billiards"',
    '"ludo-club"',
    '"delta-force"',
    '].filter(item=>approvedGameKey(item.name))',
    'const key=gameKey(name)'
  ]) assert.ok(storefront.includes(token), "missing approved game catalog rule: "+token);
  assert.match(storefront, /return null;/);
  assert.match(storefront, /const destination=\["freefire","pubg"\]/);
});

test("switching game details invalidates pending quotes and previous checkout review state", () => {
  assert.match(catalogUi, /function openProductDetails\(product\)\{\s*quoteSequence\+\+;[\s\S]*?const modal=ensureModal\(\);\s*\$\("baranIaReviewInfo"\)\.replaceChildren\(\)/);
  assert.match(catalogUi, /function openCheckout\(product\)\{\s*if\(!product\)return;\s*quoteSequence\+\+;[\s\S]*?const modal=ensureModal\(\);\s*\$\("baranIaReviewInfo"\)\.replaceChildren\(\)/);
  assert.match(catalogUi, /if\(quoteTimer\)clearTimeout\(quoteTimer\);quoteTimer=null;/);
  assert.match(catalogUi, /\$\("baranIaReviewInfo"\)\.replaceChildren\(\)/);
  assert.match(catalogUi, /activeProduct!==requestedProduct\|\|lastOrderId!==requestedOrderId/);
  assert.match(catalogUi, /function closeCheckout\(\)\{quoteSequence\+\+/);
});
