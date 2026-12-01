import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const admin = await readFile(new URL("../admin-operations.js", import.meta.url), "utf8");
const connector = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");

test("telecom audit is limited to the explicit MTN and Syriatel SKU set", () => {
  const match = admin.match(/const HOMSCARD_TELECOM_PAGE_AUDIT_IDS=Object\.freeze\((\[[^\]]+\])\);/);
  assert.ok(match, "the targeted telecom SKU list must exist");
  const ids = JSON.parse(match[1]);
  assert.equal(ids.length, 20);
  assert.deepEqual(ids, [
    "1365","1366","1367","192","315","581","583","585","586","587",
    "589","590","591","592","593","594","596","597","598","625"
  ]);
});

test("telecom audit restores saved product data and never reloads the supplier catalog", () => {
  const start = admin.indexOf("async function homscardInspectTelecomProductPages()");
  const end = admin.indexOf("window.homscardInspectTelecomProductPages=", start);
  assert.ok(start >= 0 && end > start);
  const fn = admin.slice(start, end);
  assert.ok(fn.indexOf('action:"get_latest_audit"') < fn.indexOf('action:"product_pages"'));
  assert.match(fn, /products_id:HOMSCARD_TELECOM_PAGE_AUDIT_IDS/);
  assert.doesNotMatch(fn, /homscardCatalogCache|homscard_app_catalog|homscard_variable_catalog/);
  assert.match(fn, /missing\.length/);
  assert.match(fn, /لم يبدأ أي اتصال بصفحات المورد/);
});

test("telecom page results are saved in a separate audit run without checkout", () => {
  const start = admin.indexOf("async function homscardInspectTelecomProductPages()");
  const end = admin.indexOf("window.homscardInspectTelecomProductPages=", start);
  const fn = admin.slice(start, end);
  assert.match(fn, /const runId=crypto\.randomUUID\(\)/);
  assert.match(fn, /action:"save_audit_batch"/);
  assert.match(fn, /catalog_count:auditRows\.length/);
  assert.match(fn, /page_status:product\.page_status/);
  assert.doesNotMatch(fn, /homscard_variable_create_order|homscard_fixed_create_order|wallet_transactions/);
});

test("admin exposes the targeted telecom page-audit button without loading the catalog", () => {
  const start = admin.indexOf("function homscardEnsureTelecomPageAuditUi()");
  const end = admin.indexOf("function homscardInitSupplierSnapshot()", start);
  assert.ok(start >= 0 && end > start);
  const ui = admin.slice(start, end);
  assert.match(ui, /opsHomsTelecomPageAuditButton/);
  assert.match(ui, /button\.onclick=homscardInspectTelecomProductPages/);
  assert.match(ui, /button\.disabled=false/);
  assert.doesNotMatch(ui, /homscardCatalogCache|homscard_app_catalog/);
  assert.match(admin, /homscardInitSupplierSnapshot\(\)[\s\S]*homscardEnsureTelecomPageAuditUi\(\)/);
  assert.match(admin, /const syriatel=products\.find\(product=>String\(product\.id\)==="625"\)/);
  assert.match(admin, /نوع المورد/);
});

test("connector product_pages remains a read-only public-page metadata action", () => {
  const start = connector.indexOf('} else if (action === "product_pages")');
  const end = connector.indexOf('} else if (action === "products")', start);
  assert.ok(start >= 0 && end > start);
  const handler = connector.slice(start, end);
  assert.match(handler, /ids\.length > 25/);
  assert.match(handler, /product\.php\?id=/);
  assert.match(handler, /Public product-page metadata only\. Read-only; no order or payment action/);
});


test("Syriatel package audit selects saved package SKUs and excludes bills and cash", () => {
  const start = admin.indexOf("async function homscardInspectSyriatelPackagePages()");
  const end = admin.indexOf("window.homscardInspectSyriatelPackagePages=", start);
  assert.ok(start >= 0 && end > start);
  const fn = admin.slice(start, end);
  assert.ok(fn.indexOf('action:"get_latest_audit"') < fn.indexOf('action:"product_pages"'));
  assert.match(fn, /سيريتل\|سيرياتيل\|syriatel/);
  assert.match(fn, /product_type[\s\S]*package/);
  assert.match(fn, /فواتير\|كاش\|cash\|invoice/);
  assert.match(fn, /i\+=20/);
  assert.match(fn, /action:"save_audit_batch"/);
  assert.doesNotMatch(fn, /homscardCatalogCache|homscard_variable_create_order|homscard_fixed_create_order|wallet_transactions/);
});

test("admin exposes a separate Syriatel package audit button", () => {
  const start = admin.indexOf("function homscardEnsureTelecomPageAuditUi()");
  const end = admin.indexOf("function homscardInitSupplierSnapshot()", start);
  assert.ok(start >= 0 && end > start);
  const ui = admin.slice(start, end);
  assert.match(ui, /opsHomsSyriatelPackageAuditButton/);
  assert.match(ui, /syriatelButton\.onclick=homscardInspectSyriatelPackagePages/);
});
