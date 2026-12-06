import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const helper = await readFile(new URL("../baran-homscard-player-name-check.js", import.meta.url), "utf8");
const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const variable = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");

test("optional player-name lookup reuses the existing PUBG and Free Fire checkers", () => {
  assert.match(helper, /baran-pubg-check/);
  assert.match(helper, /baran-freefire-check/);
  assert.match(helper, /client\.functions\.invoke\(endpoints\[game\]/);
  assert.match(helper, /data\.player\.username/);
});

test("player-name lookup is optional and does not gate checkout", () => {
  assert.match(helper, /التحقق اختياري/);
  assert.match(helper, /يمكنك متابعة الطلب دون الفحص/);
  assert.doesNotMatch(helper, /purchase\.disabled|quoteButton\.disabled|input\.required\s*=/);
  assert.match(variable, /BaranPlayerNameCheck\?\.attach/);
});

test("player checker loads before the single active HomsCard checkout interface", () => {
  const checker = index.indexOf("baran-homscard-player-name-check.js");
  const variableCheckout = index.indexOf("baran-homscard-instant-apps-20261127-v3.js");
  assert.ok(checker >= 0 && checker < variableCheckout);
  assert.equal(index.indexOf("baran-homscard-fixed-checkout.js"), -1);
});test("Jawaker variable tokens stay inside the Jawaker store and retain six-decimal unit pricing", () => {
  assert.match(variable, /normalized==="جواكر"\|\|\/jawaker\|جواكر\/i\.test/);
  assert.match(variable, /const digits=String\(product\?\.product_type\|\|""\)\.toLowerCase\(\)==="quantity"\?6:2/);
  assert.match(variable, /maximumFractionDigits:digits/);
  assert.match(variable, /ل\.س جديدة/);
  assert.match(variable, /baran_homscard_catalog_section_v2_/);
  assert.match(variable, /host\.hidden=false/);
  assert.match(variable, /لا توجد منتجات متاحة حالياً ضمن هذا القسم/);
});

test("retired product manager is removed while approved player checkers remain available", async () => {
  const playerLoader = await readFile(new URL("../baran-game-player-checks.js", import.meta.url), "utf8");
  assert.doesNotMatch(index, /GAME PRICES|gameProductCatalog|serviceProductCatalog|loadCatalog\\(/);
  assert.doesNotMatch(index, /products\\.js|manage-products\\.html/);
  assert.match(playerLoader, /import\\("\\.\\/freefire-check\\.js"\\)/);
  assert.match(playerLoader, /import\\("\\.\\/pubg-check\\.js"\\)/);
  assert.doesNotMatch(playerLoader, /BARAN_EXTRA_GAME_STORES|loadBaranExtraGameCatalog|yalla-ludo|ludo-club|billiards|whiteout|mobile-legends/);
});

test("Jawaker and other game products use the unified selected-product path without SKU-865 restrictions", async () => {
  const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
  assert.match(gateway, /source_category: publicText\(rawCategory, 80\)/);
  assert.match(gateway, /category === "جواكر" \? "ألعاب" : publicText\(rawCategory, 80\)/);
  assert.match(gateway, /LEGACY_CHECKOUT_RETIRED/);
  assert.match(gateway, /homscard_selected_create_order/);
  assert.match(gateway, /baran_homscard_selected_purchase_allows/);
  assert.doesNotMatch(gateway, /HOMSCARD_APPROVED_VARIABLE_GAME_SKUS|String\(item\.product_id\) === "865"/);
  assert.match(gateway, /charged: false/);
});