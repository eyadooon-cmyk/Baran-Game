import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const ui = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
const connector = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");
const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261202100000_allow_telecom_product_category.sql", import.meta.url), "utf8");

test("one product selection automatically classifies, links, prices, and activates eligible HomsCard products", () => {
  assert.match(ui, /اختيار المنتج وتشغيله تلقائياً/);
  assert.match(ui, /checksReady=checks\.length>=6&&checks\.every/);
  assert.match(ui, /await prepareManualLink\(row,suggested,runButton,resultBox,status\)/);
  assert.match(ui, /حدد تصنيف BARAN مرة واحدة لإكمال التشغيل/);
  assert.match(ui, /category\.addEventListener\("change"/);
  assert.match(ui, /local_category:localCategory/);
  assert.match(ui, /المنتجات غير المدعومة تبقى مخفية بأمان/);
});

test("connector validates a user-selected category and keeps excluded supplier sections blocked", () => {
  assert.match(connector, /allowedLocalCategories = new Set\(\["game","app","ai","vpn","gift_card","subscription","wallet","telecom"\]\)/);
  assert.match(connector, /بيع حسابات\|دومينات\|domains/);
  assert.match(connector, /price_usd: 0, price_syp: 0, is_active: false, catalog_visible: false/);
});

test("telecom is the only new product category admitted by the migration", () => {
  assert.match(migration, /'telecom'/);
  assert.match(migration, /'game'.*'wallet'.*'telecom'/s);
});


test("variable-quantity applications such as Tango and TopTop are auto-classified as apps", () => {
  assert.ok(ui.includes("tango|top\\s*top"));
  assert.match(ui, /homscard_variable/);
  assert.match(connector, /\["package","quantity"\]/);
  assert.match(connector, /productType === "quantity" \? "homscard_variable" : "homscard_fixed"/);
  assert.ok(connector.includes("/player\\s*id|"));
});

test("Tango and TopTop live app catalog accepts supplier-defined variable quantities", () => {
  assert.ok(gateway.includes('"tango", "top top", "toptop"'));
  assert.ok(gateway.includes('productType === "quantity"'));
  assert.ok(gateway.includes('Number(limits.min)'));
  assert.ok(gateway.includes('Number(limits.max)'));
  assert.ok(gateway.includes('product_id:Number(supplierSku),order_uuid:supplierUuid,qty:quantity'));
  assert.ok(gateway.includes('...(playerId?{player_id:playerId}:{})'));
  assert.ok(gateway.includes('product.catalog_group!=="homscard_variable"'));
});
