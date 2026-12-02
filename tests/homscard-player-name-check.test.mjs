import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const helper = await readFile(new URL("../baran-homscard-player-name-check.js", import.meta.url), "utf8");
const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const fixed = await readFile(new URL("../baran-homscard-fixed-checkout.js", import.meta.url), "utf8");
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
  assert.match(fixed, /BaranPlayerNameCheck\?\.attach/);
  assert.match(variable, /BaranPlayerNameCheck\?\.attach/);
  assert.match(fixed, /purchase\.disabled=true/);
});

test("player checker loads before both HomsCard checkout interfaces", () => {
  const checker = index.indexOf("baran-homscard-player-name-check.js");
  const variableCheckout = index.indexOf("baran-homscard-instant-apps-20261127-v3.js");
  const fixedCheckout = index.indexOf("baran-homscard-fixed-checkout.js");
  assert.ok(checker >= 0 && checker < variableCheckout);
  assert.ok(checker < fixedCheckout);
});


test("Jawaker variable tokens stay inside the Jawaker store and retain six-decimal unit pricing", () => {
  assert.match(variable, /normalized==="جواكر"\|\|\/jawaker\|جواكر\/i\.test/);
  assert.match(variable, /const digits=String\(product\?\.product_type\|\|""\)\.toLowerCase\(\)==="quantity"\?6:2/);
  assert.match(variable, /maximumFractionDigits:digits/);
  assert.match(variable, /ل\.س جديدة/);
  assert.match(variable, /baran_homscard_catalog_section_v1_/);
  assert.match(variable, /host\.hidden=false/);
  assert.match(variable, /لا توجد منتجات متاحة حالياً ضمن هذا القسم/);
});

test("legacy non-approved game catalog is removed from customer storefront", async () => {
  const products = await readFile(new URL("../products.js", import.meta.url), "utf8");
  assert.doesNotMatch(index, /GAME PRICES|gameProductCatalog|serviceProductCatalog|loadCatalog\(/);
  assert.doesNotMatch(products, /BARAN_EXTRA_GAME_STORES|loadBaranExtraGameCatalog|yalla-ludo|ludo-club|billiards|whiteout|mobile-legends/);
  assert.doesNotMatch(products, /باقة ثابتة من كتالوج حمص كارد|الأسعار من كتالوج حمص كارد/);
});

test("Jawaker legacy variable order remains blocked while selected-SKU checkout is separately guarded", async () => {
  const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
  assert.match(gateway, /source_category: publicText\(rawCategory, 80\)/);
  assert.match(gateway, /category === "جواكر" \? "ألعاب" : publicText\(rawCategory, 80\)/);
  assert.match(gateway, /code: "HOMSCARD_READ_ONLY"/);
  assert.match(gateway, /body\?\.action === "homscard_variable_create_order"/);
  assert.match(gateway, /HOMSCARD_APPROVED_VARIABLE_GAME_SKUS = new Set\(\["865"\]\)/);
  assert.match(gateway, /homscard_selected_create_order/);
  assert.match(gateway, /baran_homscard_selected_purchase_allows/);
  assert.match(gateway, /charged: false/);
});
