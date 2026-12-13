import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const connector = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");
const ui = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261202100000_homscard_catalog_purchase_controls.sql", import.meta.url), "utf8");

test("HomsCard catalog exposes independent SKU purchase state", () => {
  assert.match(connector, /baran_homscard_purchase_control_status/);
  assert.match(connector, /purchase_control_enabled: control\.enabled === true/);
  assert.match(connector, /purchase_allowed: control\.purchase_allowed === true/);
});

test("HomsCard admin can stop one SKU without deleting its mapping or order history", () => {
  const action = connector.slice(connector.indexOf('if (action === "set_product_purchase")'), connector.indexOf('if (action === "quick_intake")'));
  assert.match(action, /p_enabled: false/);
  assert.match(action, /catalog_visible: false/);
  assert.doesNotMatch(action, /\.delete\(/);
  assert.match(ui, /disableProductPurchase/);
});

test("one-click activation never asks for a manual category and keeps unsupported products disabled", () => {
  assert.match(ui, /تفعيل الشراء تلقائياً/);
  assert.match(connector, /لم يمكن تحديد قسم المنتج تلقائياً من بيانات HomsCard/);
  assert.doesNotMatch(ui, /حدد تصنيف BARAN مرة واحدة/);
});

test("purchase state status RPC is service-role-only and defaults missing SKU controls to OFF", () => {
  assert.match(migration, /auth\.jwt\(\)->>'role'.*service_role/s);
  assert.match(migration, /coalesce\(c\.enabled, false\)/);
  assert.match(migration, /revoke all on function/);
});


test("code, voucher, gift-card, account and domain products are excluded from direct top-up activation", () => {
  assert.match(connector, /يعتمد على أكواد أو تسليم حساب\/بطاقة، وهو مستبعد من BARAN GAME/);
  assert.match(connector, /gift\\s\*card/);
  assert.match(connector, /بيع حسابات/);
  assert.ok(connector.includes(String.raw`\baccounts?\b`));
  assert.match(connector, /بطاقات شحن/);
  assert.ok(connector.includes(String.raw`\bcodes?\b`));
  assert.match(connector, /رايزر|razer gold|\bsteam\b|\bpsn\b/i);
});


test("quick intake requires one Player ID field and rejects code-ready or manual fulfillment pages", () => {
  assert.match(connector, /key: "input_contract"/);
  assert.match(connector, /key: "delivery_method"/);
  assert.match(connector, /كود جاهز/);
  assert.match(connector, /تنفيذ يدوي/);
  assert.match(connector, /"input_contract","delivery_method"/);
});


test("prepare_link checks verified HomsCard page text for manual and code delivery before linking", () => {
  const start = connector.indexOf('if (action === "prepare_link")');
  const end = connector.indexOf('if (!apiToken) return json', start);
  const link = connector.slice(start, end);
  assert.match(link, /const rawCategory = \[d\.category, d\.name, d\.description, verified\.page_data\?\.text\]/);
  assert.match(link, /كود جاهز/);
  assert.ok(link.includes(String.raw`manual\s+(?:delivery|fulfillment)`));
  assert.ok(link.includes(String.raw`redeem(?:able)?\s+code`));
});


test("quick intake requires a separate explicit manager click before linking or activation", () => {
  const start = ui.indexOf("async function quickIntakeProduct");
  const end = ui.indexOf("async function renderStorefrontPlacementPicker", start);
  const intake = ui.slice(start, end);
  assert.match(intake, /نجح فحص المورد والتوفر والتكلفة/);
  assert.match(intake, /اعتماد وربط هذا المنتج/);
  assert.match(intake, /runButton\.addEventListener\("click"/);
  assert.doesNotMatch(intake, /await prepareManualLink\(/);
});

test("automated HomsCard intake excludes AI, VPN, gift cards and subscriptions", () => {
  assert.match(connector, /new Set\(\["game","app","wallet","telecom"\]\)/);
  assert.match(connector, /HOMSCARD_CATEGORY_EXCLUDED/);
  assert.doesNotMatch(connector, /allowedLocalCategories = new Set\(\["game","app","ai","vpn","gift_card","subscription"/);
  assert.match(ui, /const allowed=new Set\(\["game","app","wallet","telecom"\]\)/);
});
