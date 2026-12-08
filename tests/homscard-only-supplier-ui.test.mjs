import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../admin-homscard-only.css", import.meta.url), "utf8");
const operations = readFileSync(new URL("../admin-operations.js", import.meta.url), "utf8");

test("supplier workspace removes the retired supplier AI and alternative adapters", () => {
  assert.doesNotMatch(html, /id="supplierManagerAi"/);
  const adapter = html.match(/<select id="opsApiAdapter">([\s\S]*?)<\/select>/)?.[1] || "";
  assert.match(adapter, /value="homscard"/);
  assert.doesNotMatch(adapter, /rtc_market|flow1st|generic_rest|custom/);
});

test("HomsCard product mapping and customer input schema remain available", () => {
  for (const id of ["opsSupplierSelect","opsProductSelect","opsSupplierSku","opsUnitCost","opsSupplierInputSchema","opsSaveSupplierProduct"]) {
    assert.ok(html.includes(id), "missing required HomsCard mapping control: " + id);
  }
  assert.match(html, /ربط منتجات HomsCard/);
});

test("legacy supplier registry is hidden without deleting stored supplier links", () => {
  assert.match(html, /id="opsSupplierRegistryForm"/);
  assert.match(css, /#supplierDirectoryGroup #opsSupplierRegistryForm[\s\S]*?display:none!important/);
  assert.match(css, /#supplierDirectoryGroup/);
  assert.match(html, /id="opsSupplierProducts"/);
});

test("HomsCard API settings remain present and focused on the approved provider", () => {
  assert.match(html, /إعداد اتصال HomsCard/);
  assert.match(html, /id="supplierApiSettingsGroup"/);
  assert.match(html, /id="opsApiSupplierSelect"/);
  assert.match(html, /id="opsApiCreatePath"/);
});

test("generic supplier directory is read-only and does not render dead edit or toggle actions", () => {
  const start = operations.indexOf("function renderOpsSuppliers");
  const end = operations.indexOf("async function opsRegisterShamCashWebhook", start);
  assert.ok(start >= 0 && end > start);
  const renderer = operations.slice(start, end);
  assert.match(renderer, /بيانات المورد للعرض فقط/);
  assert.doesNotMatch(renderer, /تعديل بيانات المورد|إيقاف المورد|إعادة تفعيل المورد|opsToggleSupplierStatus/);
  assert.match(renderer, /تعديل حقول الطلب/);
});
