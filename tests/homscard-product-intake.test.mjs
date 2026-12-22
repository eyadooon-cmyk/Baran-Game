import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const connector = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");
const intelligence = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
const start = connector.indexOf('if (action === "quick_intake")');
const end = connector.indexOf('if (action === "prepare_link")', start);
assert.ok(start >= 0 && end > start, "quick intake must be a dedicated admin connector action");
const intake = connector.slice(start, end);

test("quick intake reads one cached identity but fetches the exact live reseller SKU and price", () => {
  assert.match(intake, /from\("baran_homscard_catalog_cache"\)/);
  assert.match(intake, /\.eq\("product_id", productId\)/);
  assert.match(intake, /\.eq\("is_present", true\)/);
  assert.match(intake, /fetchHomsCardLiveProduct\(apiToken, hmacSecret, productId\)/);
  assert.match(connector, /\/products\.php\?products_id=/);
  assert.match(connector, /HOMSCARD_LIVE_PRODUCT_EXACT_SKU_MISSING/);
  assert.doesNotMatch(intake, /action:\s*["']products["']/);
});

test("quick intake reuses a verified page when product identity is unchanged", () => {
  assert.match(intake, /identity_fingerprint === fingerprint/);
  assert.match(intake, /JSON.stringify\(oldIdentity\) === JSON.stringify\(identity\)/);
  assert.match(intake, /select\("product_name,product_data,page_data,page_status,audit_data,updated_at"\)/);
  assert.match(intake, /row.page_status !== "success" \|\| row.page_data\?\.extraction_status !== "extracted"/);
  assert.match(intake, /row\.page_data\?\.availability === "unavailable"/);
  assert.match(intake, /page_checked_at/);
  assert.doesNotMatch(intake, /pageAgeMs <= 5 \* 60 \* 1000/);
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

test("admin catalog exposes the one-selection automatic product activation flow", () => {
  assert.match(intelligence, /تفعيل الشراء تلقائياً/);
  assert.match(intelligence, /يفحص المنتج ويقرأ نوع التنفيذ وحقول HomsCard ويبني الربط والتكلفة تلقائياً/);
  assert.match(intelligence, /action:"quick_intake",product_id:String\(row\.product_id\)/);
  assert.match(connector, /لم يمكن تحديد قسم المنتج تلقائياً من بيانات HomsCard/);
  assert.match(intelligence, /action:"prepare_link",product_id:String\(row\.product_id\)/);
});

test("one-click prepare_link requires a fresh successful quick-intake audit and unchanged product identity", () => {
  const start = connector.indexOf('if (action === "prepare_link")');
  const end = connector.indexOf('if (!apiToken) return json', start);
  assert.ok(start >= 0 && end > start, "prepare_link must be an isolated admin action");
  const link = connector.slice(start, end);
  assert.match(link, /q\?\.identity_fingerprint === sourceFingerprint/);
  assert.match(link, /age <= 45 \* 60 \* 1000/);
  assert.match(link, /sourceIdentity = \{ id: productId/);
  assert.match(link, /requiredCheckKeys = \["catalog_freshness","available","supplier_price","classification","product_page","page_availability","input_contract","delivery_method"\]/);
  assert.match(link, /checks\.every\(\(check: any\) => check\.key === "mapping" \|\| check\.ok === true\)/);
  assert.doesNotMatch(link, /pageAge <= 5 \* 60 \* 1000/);
  assert.match(link, /page_data\?\.extraction_status === "extracted"/);
  assert.match(link, /page_data\?\.availability !== "unavailable"/);
});

test("existing HomsCard links rebuild missing input_schema from the current supplier Player ID contract", () => {
  const start = connector.indexOf('if (action === "prepare_link")');
  const end = connector.indexOf('if (!apiToken) return json', start);
  const link = connector.slice(start, end);
  assert.match(link, /Build the checkout schema from the supplier's current API contract/);
  assert.match(link, /const inputSchema = params\.map/);
  assert.match(link, /inputSchemaReady = inputSchema\.length === 1/);
  assert.match(link, /unit_cost: supplierPrice, currency: "USD", is_preferred: true, input_schema: inputSchema/);
  assert.doesNotMatch(link, /existingInputSchema/);
});

test("selected package/quantity with one verified Player ID is activated and gets an audited SKU-only control", () => {
  assert.match(connector, /const canAutoApprove = \["package","quantity"\]/);
  assert.match(connector, /catalog_group: canAutoApprove \? catalogGroup : null/);
  assert.match(connector, /p_scope: "product", p_scope_key: productId, p_enabled: true/);
  assert.match(connector, /p_actor_id: authData\.user\.id/);
  assert.match(connector, /status: canAutoApprove \? "selected_ready" : "draft_created"/);
  assert.match(connector, /store and supplier master switches remain independent/);
  assert.match(connector, /product_approved: canAutoApprove/);
});

test("one-click linking prices and maps a selected product while keeping global checkout switches independent", () => {
  const start = connector.indexOf('if (action === "prepare_link")');
  const end = connector.indexOf('if (!apiToken) return json', start);
  const link = connector.slice(start, end);
  assert.match(link, /product_code: productCode, category, name: productName/);
  assert.match(link, /price_usd: salePriceUsd, price_syp: salePriceSyp, is_active: canAutoApprove, catalog_visible: canAutoApprove/);
  assert.match(link, /category === "telecom" \? 2/);
  assert.match(link, /category === "game" && !isProtectedLegacyGame \? 10 : defaultMarkup/);
  assert.match(link, /fx_buffer_percent/);
  assert.match(link, /purchase_enabled: false/);
  assert.match(link, /unit_cost: supplierPrice, currency: "USD", is_preferred: true/);
  assert.match(link, /input_schema: inputSchema/);
  assert.match(link, /qty min:/);
  assert.match(link, /qty max:/);
  assert.match(link, /supplier_sku: productId/);
  assert.match(link, /HOMSCARD_/);
  assert.match(link, /status: "selected_ready"/);
  assert.match(link, /\.delete\(\)\.eq\("id", created\.id\)/);
  assert.doesNotMatch(link, /baran_purchase_controls|orders|wallet_transactions|dispatch/i);
});

test("admin HTML requests the new one-click intake script instead of the stale cached asset", () => {
  assert.match(loader, /homscard-intelligence\.js\?v=20261202-smart-controls-v3/);
  assert.doesNotMatch(html, /homscard-intelligence\.js\?v=20261202-one-click-draft-link-v1/);
});

test("catalog one-selection action runs intake then activates only a verified selected SKU", () => {
  assert.match(intelligence, /async function quickIntakeProduct/);
  assert.match(intelligence, /action:"quick_intake"/);
  assert.match(intelligence, /requiredCheckKeys=\["catalog_freshness","available","supplier_price","classification","product_page","page_availability","input_contract","delivery_method"\]/);
  assert.match(intelligence, /async function prepareManualLink/);
  assert.match(intelligence, /action:"prepare_link"/);
  assert.match(intelligence, /linked\.status==="selected_ready"/);
  assert.match(intelligence, /تم اعتماد SKU هذا فقط/);
  assert.match(intelligence, /لا طلب، لا شحن، ولا خصم رصيد أثناء التجهيز/);
});

test("HomsCard known catalog families are inferred from supplier category, name, and description without a manual picker", () => {
  const start = connector.indexOf('if (action === "prepare_link")');
  const end = connector.indexOf('if (!apiToken) return json', start);
  const link = connector.slice(start, end);
  for (const token of ["فري", "ببجي", "جواكر", "delta", "بطاقات فيزا", "itunes", "netflix", "livu", "محافظ", "سيرياتيل", "syriatel", "telecom"]) {
    assert.ok(link.toLowerCase().includes(token.toLowerCase()), "missing category family token: " + token);
  }
  assert.match(link, /بيع حسابات|دومينات|domains/);
  assert.match(link, /\[d\.category, d\.name, d\.description, verified\.page_data\?\.text\]/);
  assert.match(link, /clash\\s\*of\\s\*clans|كلاش/);
  assert.match(link, /8\\s\*ball|roblox/);
  assert.match(link, /allowedLocalCategories/);
  assert.doesNotMatch(link, /تصنيف المورد غير واضح بما يكفي/);
  assert.match(link, /price_usd: salePriceUsd, price_syp: salePriceSyp, is_active: canAutoApprove, catalog_visible: canAutoApprove/);
  assert.match(link, /category === "telecom" \? 2/);
  assert.match(link, /category === "game" && !isProtectedLegacyGame \? 10 : defaultMarkup/);
  assert.match(link, /fx_buffer_percent/);
  assert.match(link, /purchase_enabled: false/);
});

test("existing Syriatel mapping is classified from the current supplier identity during one-click repair", () => {
  const start = connector.indexOf('if (action === "prepare_link")');
  const end = connector.indexOf('if (!apiToken)', start);
  const link = connector.slice(start, end);
  assert.match(link, /supplierTelecomIdentity = \/\(سيرياتيل\|syriatel\|mtn/);
  assert.match(link, /if \(supplierTelecomIdentity\) category = "telecom"/);
  assert.match(link, /linkedCategoryMatches/);
});

test("existing imported single USD mapping with zero sale price is promoted and auto-activated", () => {
  const start = connector.indexOf('if (action === "prepare_link")');
  const end = connector.indexOf('if (!apiToken)', start);
  const link = connector.slice(start, end);
  assert.match(link, /single USD mapping with a matching local product is repairable/);
  assert.match(link, /&& linkedCategoryMatches/);
  assert.match(link, /product_markup_percent/);
  assert.match(link, /const calculatedSalePriceUsd = Number\(\(supplierPrice \* \(1 \+ markupPercent \/ 100\)\)/);
  assert.match(link, /price_usd: salePriceUsd, price_syp: salePriceSyp/);
  assert.match(link, /Math\.max\(Number\(linkedProduct\?\.price_usd/);
  assert.match(link, /Math\.max\(Number\(linkedProduct\?\.price_syp/);
  assert.match(link, /catalog_visible: true, catalog_group: catalogGroup/);
  assert.match(link, /status: "selected_ready"/);
});


test("existing Syriatel SKU is reclassified as telecom during verified one-click repair even when its local product was wrongly stored as a game", () => {
  const start = connector.indexOf('if (action === "prepare_link")');
  const end = connector.indexOf('if (!apiToken)', start);
  const link = connector.slice(start, end);
  assert.match(link, /if \(supplierTelecomIdentity\) category = "telecom"/);
  assert.match(link, /linkedProduct\.category === "game"/);
  assert.match(link, /\.update\(\{\s*\.\.\.pricePatch, category, is_active: true, catalog_visible: true, catalog_group: catalogGroup/);
  assert.match(link, /category: linkedProduct\.category/);
  assert.match(link, /category === "telecom" \? 2/);
});


test("quick intake stores direct reseller API data and prepare_link uses that exact audited payload", () => {
  assert.match(connector, /async function fetchHomsCardLiveProduct/);
  assert.match(intake, /d = await fetchHomsCardLiveProduct\(apiToken, hmacSecret, productId\)/);
  const start = connector.indexOf('if (action === "prepare_link")');
  const end = connector.indexOf('if (!apiToken) return json', start);
  const link = connector.slice(start, end);
  assert.match(link, /select\("product_data,page_data,audit_data,updated_at"\)/);
  assert.match(link, /d = verified\.product_data \?\? d/);
  assert.match(link, /const valid = \(existingMappings \?\? \[\]\)\.length === 1/);
  assert.doesNotMatch(link, /existingMappings\[0\]\.is_preferred === true/);
  assert.match(link, /is_preferred: true, input_schema: inputSchema/);
  assert.match(link, /linkedMarkup > 0 \? linkedMarkup : defaultMarkup/);
});
