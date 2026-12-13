import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const ui = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
const connector = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");
const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261202100000_allow_telecom_product_category.sql", import.meta.url), "utf8");

test("HomsCard intake requires every supplier, input, and delivery check before preparing a product", () => {
  assert.match(ui, /requiredCheckKeys=\["catalog_freshness","available","supplier_price","classification","product_page","page_availability","input_contract","delivery_method"\]/);
  assert.match(ui, /requiredCheckKeys\.every\(key=>checks\.some\(check=>check\.key===key\)\)/);
  assert.match(ui, /checks\.every\(check=>check\.key==="mapping"\|\|check\.ok\)/);
  const intakeStart = ui.indexOf("async function quickIntakeProduct");
  const intakeEnd = ui.indexOf("async function renderStorefrontPlacementPicker", intakeStart);
  const intake = ui.slice(intakeStart, intakeEnd);
  assert.match(intake, /اعتماد وربط هذا المنتج/);
  assert.match(intake, /runButton\.addEventListener\("click"/);
  assert.doesNotMatch(intake, /await prepareManualLink\(/);
  assert.match(ui, /الشراء مفعّل لهذا المنتج/);
  assert.match(ui, /لا ينشئ طلباً ولا يخصم رصيداً/);
});

test("connector rejects excluded account, domain, code, and voucher products and validates local categories", () => {
  assert.match(connector, /allowedLocalCategories = new Set\(\["game","app","wallet","telecom"\]\)/);
  assert.match(connector, /HOMSCARD_CATEGORY_EXCLUDED/);
  assert.match(connector, /domains\?/);
  assert.match(connector, /بيع حسابات/);
  assert.match(connector, /وهو مستبعد من BARAN GAME/);
  assert.match(connector, /التصنيف المحلي المختار غير مسموح/);
});

test("telecom is explicitly admitted by the product category constraint", () => {
  assert.match(migration, /'telecom'/);
  assert.match(migration, /'game'.*'wallet'.*'telecom'/s);
});

test("Tango and TopTop are recognized app categories while variable quantity products require valid bounds", () => {
  assert.ok(gateway.includes('"tango", "top top", "toptop"'));
  assert.match(gateway, /appCategories\.has\(categoryKey\)/);
  assert.match(gateway, /productType === "quantity" \? Number\(limits\.min\)/);
  assert.match(gateway, /productType === "quantity" && localGroup === "homscard_variable"/);
  assert.match(gateway, /Number\.isSafeInteger\(min\).*Number\.isSafeInteger\(max\)/s);
});

test("Tango and TopTop app catalog supports supplier-defined variable quantities without creating orders", () => {
  assert.ok(gateway.includes('"tango", "top top", "toptop"'));
  assert.ok(gateway.includes('productType === "quantity"'));
  assert.ok(gateway.includes("Number(limits.min)"));
  assert.ok(gateway.includes("Number(limits.max)"));
  assert.ok(gateway.includes("preview_only: true"));
});
