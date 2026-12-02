import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const ui = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
const connector = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261202100000_allow_telecom_product_category.sql", import.meta.url), "utf8");

test("catalog intake asks the admin to choose a local category before preparing a draft", () => {
  assert.match(ui, /اختر تصنيف المنتج في BARAN/);
  assert.match(ui, /local_category:localCategory/);
  assert.match(ui, /اعتماد التصنيف المختار وتجهيز المسودة/);
  assert.ok(ui.includes("فري\\s*فاير"));
  assert.ok(ui.includes("اصطناعي|"));
  assert.ok(ui.includes("vpn|شبكة افتراضية"));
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
