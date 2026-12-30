import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeHomsCardCatalogProduct } from "../supabase/functions/_shared/homscard-catalog-contract.mjs";
import { parseHomsCardRetryAfterSeconds, classifyHomsCardProfileFailure } from "../supabase/functions/_shared/homscard-profile-health.mjs";
const catalogContract = await readFile(new URL("../supabase/functions/_shared/homscard-catalog-contract.mjs", import.meta.url), "utf8");

const source = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261125110000_add_homscard_supplier_api.sql", import.meta.url), "utf8");
const adminUi = (await readFile(new URL("../admin-operations.js", import.meta.url), "utf8")) + "\n" + (await readFile(new URL("../homscard-admin-workspace.js", import.meta.url), "utf8"));
const indexHtml = await readFile(new URL("../index.html", import.meta.url), "utf8");
const adminLoader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
const intelligenceUi = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
const catalogSyncWorker = await readFile(new URL("../supabase/functions/baran-homscard-catalog-sync/index.ts", import.meta.url), "utf8");
const auditMigration = await readFile(new URL("../supabase/migrations/20261126100000_add_homscard_audit_storage.sql", import.meta.url), "utf8");
const supplierMonitorMigration = await readFile(new URL("../supabase/migrations/20261129145837_homscard_admin_monitor_snapshot_20261129.sql", import.meta.url), "utf8");
const variableOrderMigration = await readFile(new URL("../supabase/migrations/20261127000100_homscard_variable_order_lifecycle.sql", import.meta.url), "utf8");
const orderGateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const reconcileWorker = await readFile(new URL("../supabase/functions/baran-homscard-reconcile/index.ts", import.meta.url), "utf8");
const instantAppsUi = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");
const instantAppsCss = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.css", import.meta.url), "utf8");

test("HomsCard connector is admin-authenticated and keeps credentials server-side", () => {
  assert.match(source, /admin_is_user/);
  assert.match(source, /Deno\.env\.get\("HOMSCARD_API_TOKEN"\)/);
  assert.doesNotMatch(source, /YOUR_API_TOKEN|hc_x{4,}/i);
});

test("HomsCard connector keeps admin-only account and cached catalog monitors read-only", () => {
  assert.match(source, /action === "profile"/);
  assert.match(source, /action === "products"/);
  assert.match(source, /action === "supplier_monitor"/);
  assert.match(source, /action === "catalog_snapshot"/);
  assert.match(source, /Order creation is intentionally disabled/);
  assert.doesNotMatch(source, /\/order\.php/);
});

test("HomsCard account history RPC is restricted to service_role and returns bounded private history", () => {
  assert.match(source, /baran_homscard_admin_monitor_snapshot/);
  assert.match(supplierMonitorMigration, /security definer/i);
  assert.match(supplierMonitorMigration, /auth\.role\(\).*service_role/s);
  assert.match(supplierMonitorMigration, /limit 10/i);
  assert.match(supplierMonitorMigration, /limit 30/i);
  assert.match(supplierMonitorMigration, /revoke all on function .* from public, anon, authenticated/i);
  assert.match(supplierMonitorMigration, /grant execute on function .* to service_role/i);
});

test("HomsCard signed requests avoid deterministic same-second replay signatures", () => {
  for (const candidate of [source, catalogSyncWorker, orderGateway, reconcileWorker]) {
    assert.match(candidate, /function homscardHmacTimestamp\(\): string/);
    assert.match(candidate, /crypto\.getRandomValues\(random\)/);
    assert.match(candidate, /Math\.floor\(Date\.now\(\) \/ 1000\) - \(random\[0\] % 240\)/);
    assert.match(candidate, /homscardHmacTimestamp\(\)/);
  }
});

test("HomsCard connector supports the documented optional HMAC request signature", () => {
  assert.match(source, /HOMSCARD_HMAC_SECRET/);
  assert.match(source, /X-Timestamp/);
  assert.match(source, /X-Signature/);
  assert.match(source, /HMAC/);
});

test("HomsCard canonical contract preserves missing product_type as unknown instead of assuming package", () => {
  assert.match(source, /normalizeHomsCardCatalog\(data\)/);
  assert.match(catalogContract, /productType = typeof input\.product_type === "string"/);
  assert.equal(normalizeHomsCardCatalogProduct({ id: 1, name: "Unknown type", price: 1 }).data.product_type, null);
  assert.equal(normalizeHomsCardCatalogProduct({ id: 2, name: "Known type", price: 1, product_type: "package" }).data.product_type, "package");
});

test("HomsCard product page audit is admin-gated, bounded, and read-only", () => {
  assert.ok(source.includes('action === "product_pages"'));
  assert.ok(source.includes("ids.length > 25"));
  assert.ok(source.includes("https://homscard.com/product.php?id="));
  assert.ok(source.includes("Public product-page metadata only"));
  assert.ok(!source.includes("/order.php"));
});

test("Admin catalog audit can enrich products from HomsCard public product pages", () => {
  assert.ok(adminUi.includes("homscardInspectProductPages"));
  assert.ok(adminUi.includes('action:"product_pages"'));
  assert.ok(adminUi.includes("p.page_text"));
  assert.ok(adminUi.includes("p.page_text"));
});

test("HomsCard catalog loading and summary stay lightweight until an explicit audit action", () => {
  const loadStart = adminUi.indexOf("async function opsTestHomsCard(action)");
  const loadBlock = adminUi.slice(loadStart);
  assert.ok(loadStart >= 0);
  assert.doesNotMatch(loadBlock, /homscardRunAutomaticAudit\(/);
  const snapshotStart = adminUi.indexOf("function homscardRenderSupplierSnapshot");
  const snapshotEnd = adminUi.indexOf("\nfunction homscardEnsureTelecomPageAuditUi", snapshotStart);
  const snapshotBlock = adminUi.slice(snapshotStart, snapshotEnd);
  assert.doesNotMatch(snapshotBlock, /homscardAutoAuditOne\(/);
  const catalogStart = adminUi.indexOf("function renderHomsCardCatalog");
  const catalogEnd = adminUi.indexOf("\nfunction homscardAutoAuditText", catalogStart);
  const catalogBlock = adminUi.slice(catalogStart, catalogEnd);
  assert.doesNotMatch(catalogBlock, /homscardAutoAuditOne\(/);
  assert.match(adminUi, /button\.onclick=homscardRunAutomaticAudit/);
  assert.match(adminUi, /const HOMSCARD_CATALOG_PAGE_SIZE=18/);
});

test("HomsCard audit requires explicit subscription evidence and reports low-confidence items for review", () => {
  assert.match(adminUi, /explicitSubscriptionWords/);
  assert.match(adminUi, /hasExplicitSubscription/);
  assert.match(adminUi, /إشارة زمنية في هوية المنتج فقط/);
  assert.match(adminUi, /needsReview=kind==="غير محسوم"\|\|confidence==="منخفض"/);
  assert.match(adminUi, /تصنيفاً مبدئياً بثقة متوسطة أو أعلى/);
});

test("HomsCard audit results are persisted and restored through admin-gated server actions", () => {
  assert.match(source, /action === "save_audit_batch"/);
  assert.match(source, /action === "get_latest_audit"/);
  assert.match(source, /baran_homscard_audit_items/);
  assert.match(adminUi, /homscardPersistAuditRows/);
  assert.match(adminUi, /homscardRestoreSavedAudit/);
  assert.match(adminUi, /save_audit_batch/);
  assert.match(adminUi, /p\.page_status!=="success"/);
  assert.match(adminUi, /await homscardInspectProductPages\(\)/);
});
test("HomsCard audit tables deny direct client access and allow server role", () => {
  assert.match(auditMigration, /enable row level security/i);
  assert.match(auditMigration, /revoke all .* from anon, authenticated/i);
  assert.match(auditMigration, /grant all .* to service_role/i);
  assert.match(auditMigration, /primary key \(run_id, product_id\)/i);
});
test("HomsCard connector never returns the API token or raw upstream body", () => {
  assert.match(source, /profile\.email/);
  assert.doesNotMatch(source, /return json\(\{[^}]*apiToken/s);
  assert.match(source, /Read-only catalog request/);
});

test("HomsCard migration registers the supplier but keeps integration and execution disabled", () => {
  assert.match(migration, /'HomsCard'/);
  assert.match(migration, /'homscard'/);
  assert.match(migration, /'HOMSCARD_API_TOKEN'/);
  assert.match(migration, /integration_enabled=false/);
  assert.match(migration, /execution_enabled=false/);
  assert.match(migration, /'pending_credentials'/);
});

test("HomsCard HMAC signs the exact full upstream path including the reseller prefix", () => {
  assert.match(source, /timestamp \+ "\\nGET\\n" \+ "\/reseller" \+ path \+ "\\n"/);
});

test("HomsCard catalog includes unavailable products unless available_only is explicitly true", () => {
  assert.match(source, /if \(body\.available_only === true\) query\.set\("available", "1"\)/);
  const unavailable = normalizeHomsCardCatalogProduct({ id: 3, name: "Unavailable", price: 0, available: false });
  const unknown = normalizeHomsCardCatalogProduct({ id: 4, name: "Unknown availability", price: 1 });
  assert.equal(unavailable.data.available, false);
  assert.equal(unavailable.data.availability, "unavailable");
  assert.equal(unknown.data.available, null);
  assert.equal(unknown.data.availability, "unknown");
  assert.match(catalogContract, /availability: available === true \? "available" : available === false \? "unavailable" : "unknown"/);
});
test("HomsCard page extraction captures images and distinguishes upstream error pages", () => {
  assert.match(source, /data-lazy-src/);
  assert.match(source, /images: images\.slice\(0, 30\)/);
  assert.match(source, /extraction_status: upstreamError \? "upstream_error"/);
  assert.match(source, /const valid = extracted\.extraction_status === "extracted"/);
});
test("HomsCard page audit does not mark an error message as successful extraction", () => {
  assert.match(source, /hasProductMarker/);
  assert.match(source, /upstreamError/);
  assert.match(adminUi, /p\.page_extraction_status!==\"extracted\"/);
});
test("Admin loads the full HomsCard catalog and persists page images and availability", () => {
  assert.match(adminUi, /available_only:false/);
  assert.match(adminUi, /images:p\.page_images\|\|\[\]/);
  assert.match(adminUi, /availability:p\.page_availability\|\|"unknown"/);
});

test("Admin catalog cards expose the extracted supplier description, text and image gallery", () => {
  assert.match(adminUi, /تفاصيل صفحة حمص كارد الكاملة/);
  assert.match(adminUi, /homscard-page-image-gallery/);
  assert.match(adminUi, /p\.page_text/);
});

test("HomsCard saved audit combines the latest catalog with previously successful page extractions", () => {
  assert.match(source, /\.limit\(50\)/);
  assert.match(source, /bestPageByProduct/);
  assert.match(source, /page_data:best\.page_data,page_status:"success",page_error:null/);
  assert.match(source, /successful_page_run_id/);
  assert.match(adminUi, /homscardMergeSavedSuccessfulPages/);
  assert.match(adminUi, /Restore only a recent successful page for the exact current product identity/);
  assert.match(adminUi, /لم تُستبدل أي صفحة ناجحة بخطأ مؤقت/);
});

test("HomsCard classification ignores generic page-template text as product evidence", () => {
  assert.match(adminUi, /const identity=homscardAutoAuditText\(\[name,category,pageTitle\]/);
  assert.match(adminUi, /explicitSubscriptionWords\.test\(identity\)/);
  assert.match(adminUi, /hasVariableEvidence=options\.length>0\|\|typeVariable/);
  assert.doesNotMatch(adminUi, /unitPriceEvidence/);
  assert.match(adminUi, /hasPackEvidence=.*identity/);
  assert.match(adminUi, /pageText=homscardAutoAuditText/);
});


test("Restoring HomsCard audit starts a new run and preserves historical audit records", () => {
  assert.match(adminUi, /Reclassification creates a fresh audit run/);
  assert.match(adminUi, /homscardAuditRunId=crypto\.randomUUID\(\);/);
});


test("HomsCard page audit summary reports authoritative totals without hiding unaccounted successes", () => {
  assert.match(adminUi, /const totalSuccessful=homscardCatalogCache\.filter\(p=>p\.page_status===\"success\"\)\.length/);
  assert.match(adminUi, /const totalFailed=homscardCatalogCache\.filter\(p=>p\.page_status===\"failed\"\)\.length/);
  assert.match(adminUi, /const unaccountedSuccessful=Math\.max\(0,totalSuccessful-restored-inspected\)/);
  assert.match(adminUi, /صفحة ناجحة موجودة في السجل ولم تدخل ضمن عدادي الاستعادة والفحص الحالي/);
  assert.match(adminUi, /totalFailed.*homscardCatalogCache\.length/);
});

test("Agreed HomsCard page audit is restricted to the exact 19 approved PUBG, Free Fire and Jawaker SKUs", () => {
  const ids = ["78","79","80","81","82","83","89","90","91","649","1289","1290","95","96","92","93","94","483","484"];
  assert.match(adminUi, /HOMSCARD_AGREED_PRODUCT_IDS=Object\.freeze\(/);
  for (const id of ids) assert.ok(adminUi.includes('"'+id+'"'));
  assert.match(adminUi, /products_id:HOMSCARD_AGREED_PRODUCT_IDS/);
  assert.match(adminUi, /products\.length!==HOMSCARD_AGREED_PRODUCT_IDS\.length/);
  assert.match(adminUi, /approved-19 SKU page audit/);
  assert.match(adminUi, /opsHomsAgreedPageAuditButton/);
  assert.match(adminUi, /homscardPersistAuditRows\(products,auditRows\)/);
});

test("HomsCard intelligence reads, exports, and rechecks only the 17 agreed products", () => {
  const ids = ["78","79","80","81","82","83","92","93","94","95","96","483","865","89","90","91","649"];
  for (const id of ids) assert.ok(intelligenceUi.includes('"'+id+'"'));
  assert.match(intelligenceUi, /const matched=savedRows\.filter\(r=>agreedIds\.has\(r\.product_id\)\)/);
  assert.match(intelligenceUi, /const missing=\[\.\.\.agreedIds\]/);
  assert.match(intelligenceUi, /rows=matched/);
  assert.match(intelligenceUi, /const targets=rows\.filter/);
});

test("HomsCard intelligence trusts API package type without inventing quantity options", () => {
  assert.match(intelligenceUi, /function isApiPackage\(r\)\{return String\(data\(r\)\.product_type\|\|""\)\.toLowerCase\(\)==="package";\}/);
  assert.match(intelligenceUi, /function auditKind\(r\)\{return isApiPackage\(r\)\?"باقة ثابتة \(حسب API\)"/);
  assert.match(intelligenceUi, /function pageUnitPrice\(r\)/);
  assert.match(intelligenceUi, /if\(!isApiPackage\(r\)&&pp!==null/);
  assert.match(intelligenceUi, /نوع المنتج package محدد من بيانات API/);
  assert.match(intelligenceUi, /نوع quantity لكن حدود الكمية ناقصة/);
  assert.match(intelligenceUi, /لا تُحوّل هذه الإشارات إلى حقول إلزامية/);
});
test("Supplier directory supports search, supplier editing, and reversible activation without deleting links", () => {
  assert.match(adminUi, /function opsResetSupplierForm\(\)/);
  assert.match(adminUi, /async function opsToggleSupplierStatus\(supplier\)/);
  assert.match(adminUi, /supplier_id:supplierId\|\|undefined/);
  assert.match(adminUi, /window\.__baranSuppliersCache=suppliers/);
  assert.match(adminUi, /المنتجات المرتبطة:/);
  assert.match(adminUi, /لم تُحذف روابط المنتجات أو الأسعار/);
});

test("Supplier directory search does not rebuild or clear the product-link form", () => {
  assert.match(adminUi, /function renderOpsSuppliers\(suppliers,links,products,searchOnly=false\)/);
  assert.match(adminUi, /if\(searchOnly\)return;\s*const supplierSelect=document\.getElementById\("opsSupplierSelect"\)/);
  assert.match(adminUi, /روابط المورد المفضل/);
  assert.match(indexHtml, /renderOpsSuppliers\(window\.__baranSuppliersCache\|\|\[\],window\.__baranSupplierLinksCache\|\|\[\],window\.__baranProductsCache\|\|\[\],true\)/);
});

test("HomsCard intelligence workspace keeps the bounded safe workflow and searchable catalog change history", () => {
  assert.match(intelligenceUi, /const host=panel\.parentElement;\s*if\(!host\) return;\s*host\.insertBefore\(root,panel\)/);
  assert.match(intelligenceUi, /سجل تغيّرات الكتالوج/);
  assert.match(intelligenceUi, /hci-log-controls/);
  assert.match(intelligenceUi, /action:"status",search:changeLogSearch,event_type:changeLogType/);
  assert.match(intelligenceUi, /products_id:ids/);
  assert.match(intelligenceUi, /action:"get_latest_audit"/);
  assert.match(intelligenceUi, /action:"save_audit_batch"/);
  assert.match(intelligenceUi, /const AGREED_PRODUCT_IDS=Object\.freeze\(\["78","79","80","81","82","83","92","93","94","95","96","483","865","89","90","91","649"\]\)/);
  assert.match(intelligenceUi, /const ids=AGREED_PRODUCT_IDS/);
  assert.match(intelligenceUi, /const targets=working;/);
  assert.match(intelligenceUi, /hciCatalogControls/);
  assert.match(intelligenceUi, /productsView\.append\(smart\)/);
  assert.match(intelligenceUi, /deepRefresh\.hidden=full/);
  assert.match(intelligenceUi, /action:"catalog_snapshot"/);
  assert.match(intelligenceUi, /الكتالوج الكامل · "\+catalogTotal/);
  assert.match(intelligenceUi, /action:"supplier_monitor"/);
  assert.match(intelligenceUi, /سجل آخر 10 قراءات للرصيد/);
  assert.match(intelligenceUi, /حالات الربط والتنفيذ/);
  assert.match(intelligenceUi, /معاينة فقط؛ لا شراء ولا شحن ولا خصم رصيد/);
});

test("HomsCard catalog history search is administrator-only, filtered, and paginated", () => {
  assert.match(catalogSyncWorker, /admin_is_user/);
  assert.match(catalogSyncWorker, /action === "status"/);
  assert.match(catalogSyncWorker, /eventsQuery\.eq\("event_type", eventType\)/);
  assert.match(catalogSyncWorker, /eventsQuery\.or\("product_id\.ilike/);
  assert.match(catalogSyncWorker, /\.range\(offset, offset \+ limit - 1\)/);
  assert.match(catalogSyncWorker, /events_count/);
  assert.match(catalogSyncWorker, /schedule: "\*\/30 \* \* \* \*"/);
});

test("Approved game catalog and live apps are isolated; existing wallet catalog contract is preserved", () => {
  assert.match(orderGateway, /homscard_variable_catalog/);
  assert.match(orderGateway, /app_products: scopedApps/);
  assert.match(orderGateway, /scope: catalogSection/);
  assert.match(orderGateway, /const isAppCategory = !isWalletCategory && !isTelecomCategory && !namedGame/);
  assert.match(orderGateway, /Only locally selected variable game products enter the game storefront/);
  assert.match(orderGateway, /selectedVariableSkus/);
  assert.match(orderGateway, /wallet_products: scopedWallets/);
  assert.match(orderGateway, /can_purchase: false/);
  assert.match(orderGateway, /can_create_order: false/);
  assert.match(instantAppsUi, /appProducts:\(scope==="apps"\|\|.*data\.app_products\)\?data\.app_products:\[\]/);
  assert.match(instantAppsUi, /:category==="تطبيقات"\?catalog\.appProducts:catalog\.products/);
  assert.match(instantAppsUi, /product\.preview_only===true/);
  assert.doesNotMatch(instantAppsUi, /const BARAN_USD_SYP_RATE=15657/);
});

test("HomsCard app checkout displays a server quote without creating an order or charging a wallet", () => {
  assert.match(instantAppsUi, /preview_only===true\?"homscard_app_quote":"homscard_variable_quote"/);
  assert.match(instantAppsUi, /معرّف الحساب/);
  assert.match(instantAppsUi, /الكمية المطلوبة/);
  assert.match(instantAppsUi, /مراجعة السعر/);
  assert.match(instantAppsUi, /product\.requires_target/);
  assert.match(orderGateway, /requires_target/);
  assert.match(orderGateway, /body\?\.action === "homscard_app_quote"/);
  assert.match(orderGateway, /HOMSCARD_APP_LIVE_QUOTE_FAILED/);
  assert.match(orderGateway, /target_label/);
  assert.doesNotMatch(instantAppsUi, /تسليم فوري/);
  assert.match(orderGateway, /mode: "live_read_only_quote"/);
  assert.match(orderGateway, /readFreshMarketFxEvidence\(admin\)/);
  assert.match(orderGateway, /marketRateNew = Number\(marketFxEvidence\?\.sellNew\)/);
  assert.match(orderGateway, /price_is_estimate: true, price_review_required: true, retail_price_saved: false/);
  assert.doesNotMatch(orderGateway, /market_exchange_rate|fx_buffer_percent|sale_usd: saleUsd/);
  assert.match(orderGateway, /can_create_order: false/);
  assert.match(orderGateway, /charged: false/);
  assert.match(instantAppsUi, /الشراء والشحن غير متاحين حالياً/);
  assert.doesNotMatch(instantAppsUi, /action:"homscard_variable_create_order"/);
  assert.match(instantAppsUi, /action:"homscard_selected_check_order"/);
  assert.doesNotMatch(instantAppsUi, /homscard_fixed_check_order|homscard_variable_check_order/);
});

test("Wallet storefront renders only the live API catalog and never mounts the manual wallet cards", () => {
  assert.match(instantAppsUi, /\["pubgStore","PUBG Mobile"\]/);
  assert.match(instantAppsUi, /\["freeFireStore","Free Fire"\]/);
  assert.match(instantAppsUi, /\["appsStore","تطبيقات"\]/);
  assert.match(instantAppsUi, /\["jawakerStore","جواكر"\]/);
  assert.doesNotMatch(instantAppsUi, /\["digitalWalletsStore","محافظ"\]/);
  assert.doesNotMatch(instantAppsUi, /\["telecomStore","اتصالات"\]/);
  assert.match(indexHtml, /action:"homscard_variable_catalog"/);
  assert.match(indexHtml, /data-wallet-live-grid/);
  assert.match(indexHtml, /data-wallet-live-count/);
  assert.match(indexHtml, /count\.textContent=visible\.length\+" خدمة"/);
  const walletFlow = indexHtml.match(/<script id="baran-wallet-two-step-logic-20261129">([\s\S]*?)<\/script>/)?.[1] ?? "";
  assert.match(walletFlow, /body:\{action:"baran_wallet_catalog"\}/);
  assert.match(walletFlow, /liveWalletProducts=Array\.isArray\(data\.products\)\?data\.products:\[\]/);
  assert.match(indexHtml, /visible=liveWalletProducts\.filter\(product=>cfg\[product\.wallet_key\]\?\.available===true\)/);
  assert.match(indexHtml, /baran-wallet-live-empty/);
  assert.match(orderGateway, /can_purchase: false/);
  assert.match(orderGateway, /can_create_order: false/);
  assert.match(instantAppsUi, /async function loadTelecomCostCatalog/);
  assert.match(instantAppsUi, /baran-telecom-cost-catalog/);
});

test("Telecom live catalog exposes only saved SYP retail prices and excludes unapproved supplier rows", () => {
  assert.match(orderGateway, /if \(!selectedForCheckout\) \{\s*excludedUnmatched\+\+;\s*continue;/);
  assert.match(orderGateway, /sale_price_syp: salePriceSyp/);
  assert.match(orderGateway, /saved_syp_retail_price_only/);
  assert.doesNotMatch(orderGateway, /market_exchange_rate|fx_buffer_percent/);
  assert.doesNotMatch(orderGateway, /supplier_cost_usd: cost/);
  assert.match(instantAppsUi, /Number\(p\?\.sale_price_syp\)/);
  assert.doesNotMatch(instantAppsUi, /BARAN_USD_SYP_RATE/);
});

test("mobile-first HomsCard app storefront assets are mounted", () => {
  assert.match(indexHtml, /baran-homscard-instant-apps(?:-[\w-]+)?\.css/);
  assert.match(indexHtml, /baran-homscard-instant-apps(?:-[\w-]+)?\.js/);
  assert.match(instantAppsCss, /@media\(max-width:360px\)/);
  assert.match(instantAppsCss, /\.baran-ia-modal/);
});

test("HomsCard variable order lifecycle is transactionally gated and idempotent", () => {
  assert.match(variableOrderMigration, /baran_create_homscard_variable_order/);
  assert.match(variableOrderMigration, /p_request_id/);
  assert.match(variableOrderMigration, /pg_advisory_xact_lock/);
  assert.match(variableOrderMigration, /client_request_id/);
  assert.match(variableOrderMigration, /integration_enabled or not v_config\.execution_enabled/);
  assert.match(variableOrderMigration, /baran_supplier_prepare_order/);
  assert.match(variableOrderMigration, /supplier_order_uuid uuid not null default gen_random_uuid/);
  assert.match(variableOrderMigration, /grant execute .* to service_role/);
  assert.match(variableOrderMigration, /HOMSCARD_VAR_/);
});
test("HomsCard legacy create-order endpoints are retired behind a single guarded route", () => {
  assert.match(orderGateway, /LEGACY_CHECKOUT_RETIRED/);
  assert.match(orderGateway, /homscard_fixed_create_order/);
  assert.match(orderGateway, /homscard_variable_create_order/);
  assert.match(orderGateway, /can_create_order:false/);
  assert.match(orderGateway, /charged:false/);
  assert.match(orderGateway, /order_created:false/);
  assert.doesNotMatch(orderGateway, /baran_create_homscard_fixed_order|baran_create_homscard_variable_order/);
});test("HomsCard game storefront uses catalog-group selection and the unified selected-product route", () => {
  assert.match(instantAppsUi, /function openProductDetails\(product\)/);
  assert.match(instantAppsUi, /baranIaDetails/);
  assert.match(instantAppsUi, /baranIaDetailImage/);
  assert.match(instantAppsUi, /عرض التفاصيل/);
  assert.match(instantAppsUi, /detailsBuy\.disabled=product\.preview_only===true\|\|!\(fixedGame\|\|selectedProduct\)\|\|product\.available===false/);
  assert.match(instantAppsUi, /catalog_group\|\|""/);
  assert.match(instantAppsUi, /action:"homscard_selected_quote"/);
  assert.match(instantAppsUi, /action:"homscard_selected_create_order"/);
  assert.match(instantAppsUi, /action:"homscard_selected_check_order"/);
  assert.match(instantAppsUi, /purchase\.disabled=true/);
  assert.match(instantAppsUi, /الشراء والشحن غير متاحين حالياً/);
});test("HomsCard quantity shortcuts are derived from each product limits and are not represented as fixed packages", () => {
  assert.match(instantAppsUi, /const vals=\[min,snap\(min\*10\),snap\(min\*100\),max\]/);
  assert.match(instantAppsUi, /اختيارات للكمية وليست باقات ثابتة/);
  assert.doesNotMatch(instantAppsUi, /\[200000,500000,1000000\]/);
});

test("all game purchases share the selected-product validation and independent purchase controls", () => {
  assert.match(orderGateway, /homscard_selected_quote/);
  assert.match(orderGateway, /baran_homscard_selected_purchase_allows/);
  assert.match(orderGateway, /baran_create_homscard_selected_order/);
  assert.match(orderGateway, /LEGACY_CHECKOUT_RETIRED/);
  assert.match(instantAppsUi, /action:"homscard_selected_create_order"/);
  assert.doesNotMatch(instantAppsUi, /homscard_fixed_create_order|homscard_variable_create_order/);
});test("HomsCard telecom catalog reads live reseller products and remains read-only", () => {
  assert.match(orderGateway, /homscardRequest\("\/products\.php\?available=1", "GET"\)/);
  assert.match(orderGateway, /payload\?\.status !== "OK"/);
  assert.match(orderGateway, /item\?\.available !== true/);
  assert.match(orderGateway, /item\?\.product_type !== "package"/);
  assert.match(orderGateway, /sale_price_syp: salePriceSyp/);
  assert.match(orderGateway, /params,/);
  assert.match(orderGateway, /qty_values: qtyValues/);
  assert.match(orderGateway, /image,/);
  assert.match(orderGateway, /mode: "live_read_only_supplier_cost_catalog"/);
  assert.match(orderGateway, /can_purchase: false/);
  assert.match(orderGateway, /can_create_order: false/);
  assert.match(orderGateway, /charged: false/);
  assert.match(orderGateway, /order_created: false/);
  assert.doesNotMatch(orderGateway.slice(orderGateway.indexOf('body?.action === "homscard_telecom_catalog"'), orderGateway.indexOf('if ((body?.action === "homscard_app_catalog" || body?.action === "homscard_variable_catalog"))')), /baran_homscard_audit_items/);
  assert.match(instantAppsUi, /invoke\(\{action:"homscard_telecom_catalog"\}\)/);
  assert.match(instantAppsUi, /تحديث مباشر/);
  assert.match(instantAppsUi, /أسعار الباقات بالليرة السورية الجديدة\./);
  assert.doesNotMatch(instantAppsUi, /هامش الاتصالات|هامش.*2%|تكلفة المورد/);
  assert.match(instantAppsUi, /عرض التفاصيل/);
  assert.match(instantAppsUi, /الانتقال إلى واجهة الشراء/);
  assert.match(instantAppsUi, /buy\.disabled=true/);
  assert.match(instantAppsUi, /baran-telecom-modal-purchase/);
  assert.doesNotMatch(instantAppsUi.slice(instantAppsUi.indexOf("async function loadTelecomCostCatalog"), instantAppsUi.indexOf("function observeSection")), /createOrder|baranIaPurchase|homscard_variable_create_order/);
});

test("Telecom and wallet catalogs are readable by guests while other gateway actions remain authenticated", () => {
  const bodyRead=orderGateway.indexOf("const rawBody = await req.text()");
  const publicGate=orderGateway.indexOf('const isPublicTelecomCatalog = body?.action === "homscard_telecom_catalog"');
  const authGate=orderGateway.indexOf('if (!isPublicTelecomCatalog && !isPublicWalletCatalog && !isPublicVariableCatalog && !isPublicStorefrontCategories && !isPublicStoreSearchCatalog) {',publicGate);
  const adminGuard=orderGateway.indexOf('if (body?.action !== "catalog_report" && !isPublicTelecomCatalog && !isPublicWalletCatalog && !isPublicVariableCatalog && !isPublicStorefrontCategories && !isPublicStoreSearchCatalog)');
  assert.ok(bodyRead>=0&&publicGate>bodyRead&&authGate>publicGate&&adminGuard>authGate);
  assert.match(orderGateway, /Public visitors may read limited storefront catalogs only/);
  assert.match(orderGateway, /const isPublicVariableCatalog = body\?\.action === "homscard_variable_catalog" \|\| body\?\.action === "homscard_app_catalog"/);
  assert.match(orderGateway, /if \(!accessToken\) return json\(\{ error: "سجّل الدخول أولاً\."/);
  assert.match(orderGateway, /if \(body\?\.action === "homscard_telecom_catalog"\)/);
  assert.match(orderGateway, /if \(\(body\?\.action === "homscard_app_catalog" \|\| body\?\.action === "homscard_variable_catalog"\)\)/);
  assert.match(orderGateway, /can_purchase: false/);
  assert.match(orderGateway, /can_create_order: false/);
  assert.match(orderGateway, /charged: false/);
});

test("Telecom checkout requires network identity, Syrian mobile validation, and protected 2% pricing", () => {
  assert.match(orderGateway, /function detectTelecomNetwork/);
  assert.match(orderGateway, /HOMSCARD_TELECOM_CLASSIFICATION_MISMATCH/);
  assert.match(orderGateway, /INVALID_SYRIAN_MOBILE_NUMBER/);
  assert.match(orderGateway, /TELECOM_PRICE_REVIEW_REQUIRED/);
  assert.doesNotMatch(orderGateway, /Math\.abs\(Number\(selectedMapping\.unit_cost\) - cost\) <= 0\.000001/);
  assert.match(orderGateway, /Number\(selectedProduct\.price_usd\) \+ 0\.000001 >= Number\(\(cost \* 1\.02\)\.toFixed\(8\)\)/);
  assert.match(orderGateway, /Math\.ceil\(cost \* 1\.02 \* 150/);
  assert.match(orderGateway, /Number\(selectedProduct\.markup_percent\) === 2/);
  assert.match(orderGateway, /selectedProduct\.category === "telecom"/);
});

test("HomsCard telecom storefront uses saved SYP prices; supplier USD cost is only a checkout guard", () => {
  assert.match(orderGateway, /pricing: "saved_syp_retail_price_only"/);
  assert.match(orderGateway, /Number\(item\?\.price\)/);
  assert.doesNotMatch(instantAppsUi, /BARAN_USD_SYP_RATE/);
  assert.match(instantAppsUi, /Number\(p\?\.sale_price_syp\)/);
  assert.match(instantAppsUi, /السعر بالليرة السورية/);
  assert.doesNotMatch(instantAppsUi.slice(instantAppsUi.indexOf("async function loadTelecomCostCatalog"), instantAppsUi.indexOf("function observeSection")), /price_review_required|supplier_cost_usd.*USD/);
});

test("Telecom storefront starts with separate Syriatel and MTN provider cards", () => {
  assert.match(instantAppsUi, /baran-telecom-network-choices/);
  assert.match(instantAppsUi, /baran-telecom-network-card/);
  assert.match(instantAppsUi, /باقات وخدمات سيريتل/);
  assert.match(instantAppsUi, /باقات وخدمات MTN/);
  assert.match(instantAppsUi, /baran-telecom-network-back/);
  assert.doesNotMatch(instantAppsUi, /غير المعتمدة للربط|المعاينة فقط/);
  assert.doesNotMatch(instantAppsUi, /imageNote/);
  assert.match(instantAppsUi, /telecomBrandArtwork\(network.key,true\)/);
  assert.match(instantAppsUi, /telecomBrandArtwork\(p.network\)/);
  assert.match(instantAppsUi, /baran-telecom-status is-preview/);
  assert.match(instantAppsCss, /\.baran-telecom-brand-art/);
  assert.match(instantAppsCss, /\.baran-telecom-status\.is-preview/);
  assert.match(instantAppsUi, /referrerPolicy="no-referrer"/);
  assert.match(instantAppsCss, /\.baran-telecom-network-choices/);
  assert.match(instantAppsCss, /\.baran-telecom-network-card/);
});


test("Telecom packages and provider cards render actual Syriatel and MTN logo image assets", () => {
  assert.match(instantAppsUi, /TELECOM_NETWORK_LOGOS/);
  assert.match(instantAppsUi, /Special:FilePath\/Logo_wordmark_Syriatel\.png/);
  assert.match(instantAppsUi, /Special:FilePath\/MTN_Logo\.svg/);
  assert.match(instantAppsUi, /function telecomNetworkLogo\(network\)/);
  assert.match(instantAppsUi, /function telecomBrandArtwork\(network,compact=false\)/);
  assert.match(instantAppsUi, /art\.append\(telecomNetworkLogo\(network\),el\("small","baran-telecom-brand-caption"/);
  assert.match(instantAppsUi, /else art\.append\(telecomBrandArtwork\(p\.network\)\)/);
  assert.match(instantAppsCss, /\.baran-telecom-network-packages \.baran-ia-grid/);
  assert.match(instantAppsCss, /\.baran-telecom-logo/);
  assert.match(instantAppsCss, /@media\(max-width:760px\)/);
});
test("Selected telecom products use the exact single Player ID field and quote before purchase", () => {
  const purchaseStart = instantAppsUi.indexOf("function showTelecomPurchase(p)");
  const purchaseEnd = instantAppsUi.indexOf("function openTelecomDetails(p)", purchaseStart);
  const purchase = instantAppsUi.slice(purchaseStart, purchaseEnd);
  assert.match(purchase, /const supported=Boolean\(p\.product_code\)&&params\.length===1/);
  assert.match(purchase, /action:"homscard_selected_quote"/);
  assert.match(purchase, /action:"homscard_selected_create_order"/);
  assert.match(purchase, /action:"homscard_selected_check_order"/);
  assert.match(purchase, /buy\.disabled=true/);
  assert.match(purchase, /quoteReady=data\.can_purchase===true/);
});

 
test("Live HomsCard catalog includes fixed game packages and flags unapproved prices without enabling purchase", () => {
  assert.match(orderGateway, /productType !== "quantity" && productType !== "package"/);
  assert.match(orderGateway, /product_type: productType/);
  assert.match(orderGateway, /price_review_required: !hasSupplierCost \|\| \(productType === "quantity" && !hasQuantityLimits\)/);
  assert.match(orderGateway, /price_verified_live: true/);
  assert.match(orderGateway, /included_fixed_package_count/);
  assert.match(orderGateway, /can_purchase: false/);
  assert.match(orderGateway, /LEGACY_CHECKOUT_RETIRED/);
  assert.match(instantAppsUi, /نوع المنتج: باقة ثابتة كما وردت من API/);
  assert.match(instantAppsUi, /سعر البيع قيد المراجعة/);
});

 
test("Apps, PUBG and Free Fire storefronts render from the live API catalog instead of manual product rows", () => {
  assert.match(instantAppsUi, /\["pubgStore","PUBG Mobile"\]/);
  assert.match(instantAppsUi, /\["freeFireStore","Free Fire"\]/);
  assert.match(instantAppsUi, /\["appsStore","تطبيقات"\]/);
  assert.match(instantAppsUi, /action:"homscard_variable_catalog"/);
  assert.match(instantAppsUi, /categoryBySection=\{pubgStore:"PUBG Mobile",freeFireStore:"Free Fire",appsStore:"تطبيقات",jawakerStore:"جواكر"\}/);
  assert.match(instantAppsUi, /if\(category==="PUBG Mobile"\)return isPubg&&!isFreeFire/);
  assert.match(instantAppsUi, /if\(category==="Free Fire"\)return isFreeFire/);
  assert.match(instantAppsUi, /if\(category==="تطبيقات"\)return isApp&&!isGame&&!isJawaker/);
  assert.match(indexHtml, /window\.loadBaranInstantApps\(true\)/);
  assert.doesNotMatch(indexHtml, /if\(id==="pubgStore"\)loadBaranGameCatalog/);
  assert.doesNotMatch(indexHtml, /if\(id==="freeFireStore"\)loadBaranGameCatalog/);
  assert.match(orderGateway, /const namedGame = !excludedGameIdentity && \(/);
  assert.match(orderGateway, /can_purchase: false/);
  assert.match(orderGateway, /can_create_order: false/);
  assert.match(orderGateway, /charged: false/);
  assert.match(orderGateway, /order_created: false/);
  assert.doesNotMatch(orderGateway.slice(orderGateway.indexOf('if ((body?.action === "homscard_app_catalog"'),orderGateway.indexOf('if ((body?.action === "homscard_app_quote"')), /provider: "HomsCard"|source: "HomsCard live reseller API"/);
});

test("Free Fire recovers only missing live gem SKUs from a recent complete supplier snapshot", () => {
  const catalogStart = orderGateway.indexOf('const liveById = new Map<string, any>');
  const catalogEnd = orderGateway.indexOf('const { data: settings', catalogStart);
  const catalogRecovery = orderGateway.slice(catalogStart, catalogEnd);
  assert.match(catalogRecovery, /catalogSection === "freefire"/);
  assert.match(catalogRecovery, /requiredFreeFireGemSkus = \["1621", "1622", "1623", "1624", "1625"\]/);
  assert.match(catalogRecovery, /loadRecentSnapshot\("live_catalog_missing_required_freefire_gems"\)/);
  assert.match(catalogRecovery, /liveById\.set\(sku, item\)/);
  assert.match(catalogRecovery, /HOMSCARD_FREEFIRE_GEMS_RECOVERED_FROM_COMPLETE_SNAPSHOT/);
  assert.match(catalogRecovery, /live_supplier_with_recent_complete_sync_enrichment/);
  assert.match(orderGateway, /dispatchHomsCardOrder/); // selected-SKU checkout is delegated to the shared live-verification dispatcher and covered by homscard-selected-product-checkout.test.mjs
});

test("PUBG and Free Fire storefronts render live verified prices without historical code allowlists", () => {
  assert.match(instantAppsUi, /fixedGameProducts/);
  assert.match(instantAppsUi, /data\.fixed_products/);
  assert.match(instantAppsUi, /selectedFixedGames=catalog\.fixedGameProducts\.filter\(p=>isSelectedHomsCardProduct\(p\)\|\|p\?\.preview_only===true\)/);
  assert.doesNotMatch(instantAppsUi, /approvedPubgCodes|APPROVED_FIXED_FREEFIRE_CODES|approvedJawakerCodes/);
  assert.match(instantAppsUi, /السعر بالليرة السورية الجديدة/);
  assert.match(instantAppsUi, /quote\.sale_syp/);
  assert.doesNotMatch(instantAppsUi, /السعر بالدولار والليرة|quote\.sale_usd/);
  assert.match(instantAppsUi, /action:"homscard_selected_create_order"/);
  assert.match(indexHtml, /baran-homscard-instant-apps-20261127-v3\.js\?v=20261222-telecom-150-pricing-v7/);
});test("Free Fire live fixed packages are explicitly fixed and sorted in the agreed storefront order", () => {
  assert.ok((orderGateway.match(/product_type: "package"/g) || []).length >= 2);
  assert.ok(instantAppsUi.includes("function sortFreeFireProducts(items)"));
  assert.ok(instantAppsUi.includes('if(category==="Free Fire"||(isCustomCategory&&/free\\s*fire|freefire|فري\\s*فاير|فريفاير/i.test(String(catalog.categoryName||""))))visibleProducts=sortFreeFireProducts(visibleProducts);'));
  assert.ok(instantAppsUi.includes("if(ga===0)return amount(a)-amount(b)"));
  assert.ok(instantAppsUi.includes("عضوية.*أسبوع"));
  assert.ok(instantAppsUi.includes("عضوية.*شهر"));
  assert.ok(instantAppsUi.includes("if(ga===3)"));
  assert.ok(instantAppsUi.includes('p.product_type==="package"?"باقة ثابتة"'));
});

test("selected fixed PUBG and Free Fire packages remain visible as non-purchasable previews when live verification fails", () => {
  const start = orderGateway.indexOf("const pushGamePending = (availabilityState: string) =>");
  const end = orderGateway.indexOf("};", start);
  assert.ok(start >= 0 && end > start);
  const pending = orderGateway.slice(start, end);
  assert.match(pending, /!\["pubg", "freefire"\]\.includes\(gameScope\)/);
  assert.match(pending, /price_verified_live: false, price_review_required: true/);
  assert.match(pending, /preview_only: true, review_reason:/);
  assert.match(orderGateway, /pushGamePending\(!live \? "unverified" : live\.available === false \? "unavailable" : "review"\)/);
  assert.match(orderGateway, /pushGamePending\("review"\)/);
});

test("Live HomsCard catalog includes all audited game and app source categories", () => {
  for (const category of ["pubg", "pubg mobile", "ببجي", "free fire", "freefire", "mobile legends", "النجاة في السقيع", "انتقام السلاطين", "ببجي تركية", "ببجي عرض 🔥", "بلياردو", "ديلتا delta force", "روبلكس", "فري فاير", "لودو كلوب", "يلا لودو", "ddlive", "imo", "iptv", "livu", "look", "meyo", "mixu", "sugo tr", "tumile", "watch", "yalla live", "netflix", "شاهد vip"]) {
    assert.ok(orderGateway.includes(category), "missing HomsCard source category: " + category);
  }
  assert.match(orderGateway, /source_category: publicText\(rawCategory, 80\)/);
  assert.match(instantAppsUi, /gameCategories\.has\(normalized\)/);
  assert.match(instantAppsUi, /appCategories\.has\(normalized\)/);
  assert.match(instantAppsUi, /if\(category==="محافظ"\)return normalized==="محافظ"/);
});

test("Live agreed-games audit reads the authenticated HomsCard API and remains read-only", () => {
  assert.match(adminUi, /HOMSCARD_LIVE_GAME_GROUPS=Object\.freeze\(/);
  for (const label of ["PUBG التركية","عروض PUBG","PUBG Mobile","Free Fire","Jawaker","Mobile Legends","النجاة في السقيع","انتقام السلاطين","8 Ball Pool","Delta Force","Roblox","Ludo Club","Yalla Ludo"]) assert.ok(adminUi.includes(label));
  assert.match(adminUi, /sb\.functions\.invoke\("baran-homscard-connector",\{body:\{action:"products",available_only:false\}\}\)/);
  assert.match(adminUi, /opsHomsLiveGamesAuditButton/);
  assert.match(adminUi, /وقت الجلب:/);
  assert.match(adminUi, /لم تُفعّل المنتجات ولم يُنشأ أي طلب/);
  assert.match(adminUi, /دون حفظ أو طلب أو خصم/);
});

test("Live agreed-games API audit is moved into the visible HomsCard intelligence workspace", () => {
  assert.match(intelligenceUi, /const liveAuditButton=\$\("opsHomsLiveGamesAuditButton"\)/);
  assert.match(intelligenceUi, /const liveAuditStatus=\$\("opsHomsLiveGamesAuditStatus"\)/);
  assert.match(intelligenceUi, /const liveAuditResults=\$\("opsHomsLiveGamesAuditResults"\)/);
  assert.match(intelligenceUi, /liveAudit\.append\(liveTitle,liveIntro,liveAuditButton,liveAuditStatus,liveAuditResults\)/);
  assert.match(intelligenceUi, /wrap\.append\(liveAudit\)/);
  assert.ok(intelligenceUi.indexOf("wrap.append(liveAudit)") < intelligenceUi.indexOf("legacy.append(panel)"));
  assert.match(intelligenceUi, /Keep the live agreed-games API audit in the visible workspace/);
});

test("Live audit button is available before loading the full catalog", () => {
  assert.match(indexHtml, /opsHomsLiveGamesAuditButton/);
  assert.match(indexHtml, /homscardRunLiveAgreedGamesAudit\(\)/);
  assert.match(indexHtml, /opsHomsLiveGamesAuditStatus/);
  assert.match(indexHtml, /opsHomsLiveGamesAuditResults/);
  assert.match(adminLoader, /admin-operations\.js\?v=20261217-audit-pagination-v1/);
  assert.match(adminLoader, /homscard-admin-workspace\.js\?v=20261222-full-import-registry-v1/);
});

test("Supplier price monitor reads only supplier-price events and stays separate from FX and retail prices", () => {
  assert.match(intelligenceUi, /event_type:"supplier_price_changed"/);
  assert.match(intelligenceUi, /مراقب أسعار المورد/);
  assert.match(intelligenceUi, /لا تُقارن بسعر الدولار أو سعر البيع/);
  assert.match(intelligenceUi, /تصدير تغيّرات أسعار المورد CSV/);
  assert.match(intelligenceUi, /limit:50/);
  assert.match(intelligenceUi, /supplierPriceDelta/);
  assert.match(intelligenceUi, /supplier-prices/);
});

test("all customer-facing live quote surfaces use the new Syrian lira only", () => {
  assert.match(instantAppsUi, /\[\["SYP","ليرة سورية جديدة"\]\]/);
  assert.match(instantAppsUi, /const amount=Number\(quote\.sale_syp\|\|0\)/);
  assert.match(instantAppsUi, /unitSyp\.toLocaleString/);
  assert.doesNotMatch(instantAppsUi, /sale_usd|paymentCurrency="USD"|\["USD","دولار أمريكي"\]/);
  assert.match(indexHtml, /const total=formatMoney\(Number\(q\.sale_syp\),2\)/);
  assert.doesNotMatch(indexHtml, /selectedCurrency==="USD"\?formatMoney\(q\.sale_usd/);
  assert.match(indexHtml, /baran-homscard-instant-apps-20261127-v3\.js\?v=20261222-telecom-150-pricing-v7/);
});


test("HomsCard game storefront uses visible linked products and live game identity only", () => {
  assert.match(orderGateway, /\.eq\("catalog_group", "homscard_fixed"\)\.eq\("category", "game"\)/);
  assert.match(orderGateway, /const selectedLocal = product\.catalog_group === "homscard_fixed"/);
  assert.match(orderGateway, /const gameScope =/);
  assert.match(orderGateway, /item\.game_scope === catalogSection/);
  assert.match(orderGateway, /selected_homscard_product: true/);
  assert.doesNotMatch(orderGateway, /HOMSCARD_APPROVED_FIXED_SKUS_BY_CODE|HOMSCARD_APPROVED_FREEFIRE_FIXED_SKUS|HOMSCARD_APPROVED_VARIABLE_GAME_SKUS/);
  assert.doesNotMatch(instantAppsUi, /APPROVED_FIXED_FREEFIRE_CODES|approvedJawakerCodes|approvedPubgCodes/);
  assert.doesNotMatch(instantAppsUi, /action:"homscard_fixed_create_order"/);
});test("HomsCard page cache is reused only for the same product identity and within seven days", () => {
  assert.match(adminUi, /function homscardProductPageFingerprint\(product\)/);
  assert.match(adminUi, /homscardProductPageFingerprint\(cached\.productData\)===homscardProductPageFingerprint\(product\)/);
  assert.match(adminUi, /const freshnessMs=7\*24\*60\*60\*1000/);
  assert.match(adminUi, /if\(!sameProduct\|\|!fresh\)continue/);
  assert.match(source, /page_product_data:best\.product_data,page_updated_at:best\.updated_at/);
});


test("HomsCard admin catalog uses a responsive image gallery with bounded pagination and read-only product details", () => {
  assert.match(adminUi, /function homscardCatalogGroup\(product\)/);
  assert.match(adminUi, /HOMSCARD_CATALOG_PAGE_SIZE=18/);
  assert.match(adminUi, /homscardCatalogPage\*HOMSCARD_CATALOG_PAGE_SIZE/);
  assert.match(adminUi, /homscard-gallery-card/);
  assert.match(adminUi, /homscard-gallery-pagination/);
  assert.match(adminUi, /function homscardSafeImageUrl\(value\)/);
  assert.match(indexHtml, /معرض كتالوج HomsCard المصنف بالصور/);
  assert.match(indexHtml, /\.homscard-gallery-grid/);
  assert.match(adminLoader, /admin-operations\.js\?v=20261217-audit-pagination-v1/);
  assert.doesNotMatch(adminUi.slice(adminUi.indexOf("function renderHomsCardCatalog"), adminUi.indexOf("function homscardAutoAuditParse")), /functions\\.invoke|create_order|wallet_balance|fulfillment/);
});

test("HomsCard profile action reports success only after balance and health snapshots persist", () => {
  assert.match(source, /const currency = String\(profile\.currency \?\? "USD"\)\.toUpperCase\(\)/);
  assert.match(source, /supplierLookupError \|\| !supplier\?\.id/);
  assert.match(source, /const healthResult = await admin\.rpc\("baran_supplier_record_health_check"/);
  assert.match(source, /const balanceResult = await admin\.rpc\("baran_supplier_record_balance"/);
  const healthWrite = source.indexOf('const healthResult = await admin.rpc("baran_supplier_record_health_check"');
  const balanceWrite = source.indexOf('const balanceResult = await admin.rpc("baran_supplier_record_balance"', healthWrite);
  assert.ok(healthWrite >= 0 && balanceWrite > healthWrite, "health must persist before balance so low-balance warnings are not cleared");
  assert.doesNotMatch(source.slice(healthWrite, source.indexOf('return json({ success: true, provider: "HomsCard", action, data:', balanceWrite)), /Promise\.all/);
  assert.match(source, /healthData\?\.success !== true/);
  assert.match(source, /balanceData\?\.success !== true/);
  assert.match(source, /p_currency: currency/);
  assert.match(source, /persisted: true/);
  assert.match(source, /success: false/);
});

test("HomsCard profile refresh is clearly labeled as a database balance update", () => {
  assert.match(indexHtml, /تحديث رصيد المورد وفحص الاتصال/);
  assert.match(adminUi, /تم تحديث لقطة الرصيد وحالة الاتصال في قاعدة البيانات/);
});


test("HomsCard Retry-After accepts seconds and HTTP dates with a one-hour ceiling", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  assert.equal(parseHomsCardRetryAfterSeconds("120", now), 120);
  assert.equal(parseHomsCardRetryAfterSeconds("9000", now), 3600);
  assert.equal(parseHomsCardRetryAfterSeconds("bad", now), 0);
  assert.equal(parseHomsCardRetryAfterSeconds("Sat, 12 Dec 2026 12:02:00 GMT", now), 120);
  assert.equal(parseHomsCardRetryAfterSeconds("Sat, 12 Dec 2026 11:59:00 GMT", now), 0);
});

test("HomsCard profile failure classification never treats 429 as an offline transport failure", () => {
  assert.deepEqual(classifyHomsCardProfileFailure(429, false), { reachable: true, code: "rate_limited" });
  assert.deepEqual(classifyHomsCardProfileFailure(503, false), { reachable: false, code: "http_503" });
  assert.deepEqual(classifyHomsCardProfileFailure(null, false), { reachable: false, code: "network_or_timeout" });
  assert.deepEqual(classifyHomsCardProfileFailure(200, false), { reachable: false, code: "invalid_profile_response" });
});

test("HomsCard profile failures create a durable health audit without writing a balance snapshot", () => {
  assert.match(source, /recordProfileFailure\(response\.status/);
  assert.match(source, /baran_supplier_record_health_check/);
  assert.match(source, /p_is_healthy: rateLimited/);
  assert.match(source, /parseHomsCardRetryAfterSeconds\(response\.headers\.get\("Retry-After"\)\)/);
  assert.match(source, /retry_after_seconds: retryAfterSeconds/);
  assert.match(source, /response\.status === 429 \? 429 : 502/);
  assert.match(source, /!profileResponseProcessed/);
  assert.match(source, /requestedAction === "profile"/);
  assert.doesNotMatch(source.slice(source.indexOf('if (!response.ok || data?.status !== "OK")'), source.indexOf('if (action === "profile")')),
    /baran_supplier_record_balance/);
});


test("HomsCard admin monitor snapshot reads the existing service-only DB snapshot without calling the supplier API", () => {
  const actionStart = source.indexOf('if (action === "monitor_snapshot")');
  const actionEnd = source.indexOf('if (action === "save_audit_batch")', actionStart);
  const monitorAction = source.slice(actionStart, actionEnd);
  assert.ok(actionStart >= 0 && actionEnd > actionStart);
  assert.match(monitorAction, /baran_homscard_admin_monitor_snapshot/);
  assert.match(monitorAction, /snapshot\.success !== true/);
  assert.doesNotMatch(monitorAction, /fetch\(|HOMSCARD_API_TOKEN|order\.php|baran_supplier_record_balance/);
});

test("HomsCard admin workspace displays database-authoritative balance freshness and durable health events", () => {
  assert.match(adminUi, /body:\{action:"monitor_snapshot"\}/);
  assert.match(adminUi, /source:"database"/);
  assert.match(adminUi, /ageMs<=10\*60\*1000/);
  assert.match(adminUi, /Date\.parse\(snapshot\.fetched_at\)/);
  assert.match(adminUi, /شرط الشراء يتطلب قراءة أحدث من 10 دقائق/);
  assert.match(adminUi, /homscardRenderSupplierEvents\(snapshot\.events\|\|\[\]\)/);
  assert.match(adminUi, /details\.error/);
  assert.match(adminUi, /latest\.status==="low"/);
  assert.match(adminUi, /databaseSnapshot=action==="profile"\?await homscardLoadDatabaseSnapshot\(\):null/);
  assert.match(adminUi, /لا تعتمد على لقطة محلية قديمة/);
  assert.match(indexHtml, /id="homscardBalanceFreshness"/);
  assert.match(indexHtml, /id="homscardSupplierEvents"/);
  assert.match(indexHtml, /رصيد المورد · آخر لقطة محفوظة/);
});
