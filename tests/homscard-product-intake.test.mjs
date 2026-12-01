import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const connector = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");
const intelligence = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
const start = connector.indexOf('if (action === "quick_intake")');
const end = connector.indexOf('if (!apiToken) return json', start);
assert.ok(start >= 0 && end > start, "quick intake must be a dedicated admin connector action");
const intake = connector.slice(start, end);

test("quick intake reads one cached HomsCard product and never downloads the whole catalog", () => {
  assert.match(intake, /from\("baran_homscard_catalog_cache"\)/);
  assert.match(intake, /\.eq\("product_id", productId\)/);
  assert.match(intake, /\.eq\("is_present", true\)/);
  assert.doesNotMatch(intake, /reseller\/products\.php|action:\s*["']products["']/);
});

test("quick intake reuses a verified page when product identity is unchanged", () => {
  assert.match(intake, /identity_fingerprint === fingerprint/);
  assert.match(intake, /JSON.stringify\(oldIdentity\) === JSON.stringify\(identity\)/);
  assert.match(intake, /select\("product_name,product_data,page_data,page_status,audit_data,updated_at"\)/);
  assert.match(intake, /row.page_status !== "success" \|\| row.page_data\?\.extraction_status !== "extracted"/);
  assert.match(intake, /row\.page_data\?\.availability === "unavailable"/);
  assert.match(intake, /page_checked_at/);
  assert.match(intake, /pageAgeMs <= 5 \* 60 \* 1000/);
  assert.match(intake, /page_checked_at: new Date\(\)\.toISOString\(\)/);
  assert.match(intake, /row\.page_data\?\.extraction_status !== "extracted"/);
  assert.match(intake, /page_reused: pageReused/);
  assert.match(intake, /تفاصيل الصفحة موثقة ومحفوظة؛ لم نعد جلبها/);
});

test("classification requires explicit API product type and valid quantity bounds", () => {
  assert.match(intake, /productType === "package"/);
  assert.match(intake, /productType === "quantity" && validBounds/);
  assert.match(intake, /variable_quantity_incomplete/);
  assert.match(intake, /"unresolved"/);
});

test("ready state requires availability, positive price, valid type, verified page, and preferred USD mapping", () => {
  for (const key of ["catalog_freshness", "available", "supplier_price", "classification", "product_page", "page_availability", "mapping"]) {
    assert.match(intake, new RegExp('key: "' + key + '"'));
  }
  assert.match(intake, /mapping\.is_preferred === true/);
  assert.match(intake, /String\(mapping\.currency\)\.toUpperCase\(\) === "USD"/);
  assert.match(intake, /localProduct\.is_active === true/);
  assert.match(intake, /status: blockers\.length \? "needs_review" : "ready_for_manual_approval"/);
});

test("quick intake stores an audit snapshot only and explicitly cannot activate purchase or fulfillment", () => {
  assert.match(intake, /baran_homscard_audit_runs/);
  assert.match(intake, /baran_homscard_audit_items/);
  assert.match(intake, /purchase_enabled: false/);
  assert.match(intake, /order_created: false/);
  assert.match(intake, /supplier_order_sent: false/);
  assert.match(intake, /wallet_charged: false/);
  assert.doesNotMatch(intake, /\.from\("(?:products|supplier_products|baran_purchase_controls)"\)\s*\.(?:insert|update|delete)/);
  assert.doesNotMatch(intake, /homscardDispatchOrder|homscard_create_order|baran_create_homscard/);
});

test("admin catalog exposes a one-product quick-intake action and explains that it is not purchase activation", () => {
  assert.match(intelligence, /فحص سريع واعتماد مبدئي/);
  assert.match(intelligence, /action:"quick_intake",product_id:String\(row\.product_id\)/);
  assert.match(intelligence, /لا طلب، لا شحن، لا خصم رصيد، ولا تفعيل تلقائي للشراء/);
});
