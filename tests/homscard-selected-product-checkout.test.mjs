import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const financeCandidate = await readFile(new URL("../supabase/migration-recovery/candidates/20261224200000_separate_supplier_cost_fx_from_retail_rate.sql", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261202065022_20261202100000_homscard_selected_product_checkout.sql", import.meta.url), "utf8");
const telecomCheckoutMigration = await readFile(new URL("../supabase/migrations/20261202193000_allow_homscard_telecom_phone_checkout.sql", import.meta.url), "utf8");
const gameControlMigration = await readFile(new URL("../supabase/migrations/20261202140000_homscard_selected_game_purchase_controls.sql", import.meta.url), "utf8");
const gameIdentityCleanupMigration = await readFile(new URL("../supabase/migrations/20261202180000_remove_homscard_game_sku_exceptions.sql", import.meta.url), "utf8");
const telecomPricing = await readFile(new URL("../supabase/migrations/20261202065019_20261202090000_homscard_telecom_auto_pricing.sql", import.meta.url), "utf8");
const connector = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");
const telecomUi = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");
const storefrontHtml = await readFile(new URL("../index.html", import.meta.url), "utf8");
const telecomCss = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.css", import.meta.url), "utf8");
const controlsUi = await readFile(new URL("../baran-purchase-controls.js", import.meta.url), "utf8");
const auditRefreshMigration = await readFile(new URL("../supabase/migrations/20261203001000_homscard_selected_checkout_audit_nonexpiring.sql", import.meta.url), "utf8");

test("selected HomsCard checkout validates local product, preferred mapping, live SKU, audit and Player ID before quote or order", () => {
  const start = gateway.indexOf('if (body?.action === "homscard_selected_quote"');
  const end = gateway.indexOf('if (body?.action === "homscard_selected_check_order")', start);
  assert.ok(start >= 0 && end > start);
  const handler = gateway.slice(start, end);
  for (const token of [
    'homscard_selected_create_order','catalog_visible!==true','is_active!==true',
    'supplier_products','is_preferred', 'products.php?products_id=',
    'live.available!==true','baran_homscard_audit_items',
    'input_schema','baran_homscard_selected_purchase_allows',
    'baran_create_homscard_selected_order','homscardDispatchOrder'
  ]) assert.ok(handler.includes(token), 'missing selected checkout guard: '+token);
  assert.match(handler, /charged:false,order_created:false/);
});

test("selected HomsCard quote and order APIs enforce SYP-only customer payment at both server boundaries", () => {
  const start = gateway.indexOf('if (body?.action === "homscard_selected_quote"');
  const end = gateway.indexOf('if (body?.action === "homscard_selected_check_order")', start);
  const handler = gateway.slice(start, end);
  assert.match(handler, /currency !== "SYP"/);
  assert.match(handler, /code:"SYP_ONLY"/);
  assert.doesNotMatch(handler, /\["USD","SYP"\]\.includes\(currency\)/);
  assert.match(financeCandidate, /NEW\.payment_currency IS DISTINCT FROM 'SYP'/);
  assert.ok(financeCandidate.includes("v_group IN ('homscard_fixed','homscard_variable','homscard_wallet')"));
  assert.match(financeCandidate, /BEFORE INSERT guard runs/);
  assert.match(financeCandidate, /v_sale_unit:=v_product\.price_usd;' IN v_definition/);
  assert.match(financeCandidate, /v_order\.supplier_cost_exchange_rate_snapshot IS NULL' IN v_definition/);
});

test("selected product order RPC is atomic, idempotent, SKU-scoped and service-role only", () => {
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /client_request_id/);
  assert.match(migration, /baran_homscard_selected_purchase_allows/);
  assert.match(migration, /scope='store'.*checkout/s);
  assert.match(migration, /scope='supplier'.*homscard/s);
  assert.match(migration, /scope='product'.*p_product_sku/s);
  assert.match(migration, /baran_supplier_api_configs/);
  assert.match(migration, /integration_enabled/);
  assert.match(migration, /execution_enabled/);
  assert.match(migration, /wallets/);
  assert.match(migration, /wallet_transactions/);
  assert.match(migration, /baran_supplier_prepare_order/);
  assert.match(migration, /supplier_order_uuid/);
  assert.match(migration, /revoke all on function public\.baran_create_homscard_selected_order[\s\S]*from public,anon,authenticated/i);
  assert.match(migration, /grant execute on function public\.baran_create_homscard_selected_order[\s\S]*to service_role/i);
});

test("selected package and quantity products require a matching successful audit, live supplier preflight and one required Player ID field", () => {
  assert.match(migration, /product_type='quantity'/);
  assert.match(migration, /product_type='package'/);
  assert.match(migration, /v_min/);
  assert.match(migration, /v_max/);
  assert.match(migration, /player\\s\*id|معرف اللاعب|ايدي اللاعب/);
  assert.match(migration, /unit_cost/);
  assert.match(migration, /v_product\.price_usd/);
  assert.match(migration, /v_product\.price_syp/);
});

test("selected SKU approval is admin-only and leaves global store and supplier switches untouched", () => {
  assert.match(connector, /p_scope: "product", p_scope_key: productId, p_enabled: true/);
  assert.match(connector, /p_actor_id: authData\.user\.id/);
  assert.match(connector, /is_active: canAutoApprove, catalog_visible: canAutoApprove/);
  assert.match(connector, /catalog_group: catalogGroup/);
  assert.match(connector, /store and supplier master switches remain independent/);
  assert.match(connector, /const defaultMarkup = Number\(pricingSettings\?\.product_markup_percent\)/);
  assert.match(connector, /const isProtectedLegacyGame = category === "game"/);
  assert.match(connector, /category === "game" && !isProtectedLegacyGame \? 10/);

  assert.ok(connector.includes("free\\s*fire") && connector.includes("فري\\s*فاير"));
  assert.match(connector, /const markupPercent = category === "telecom" \? 2/);
  assert.match(connector, /category === "game" && !isProtectedLegacyGame \? 10 : defaultMarkup/);
  assert.match(connector, /const priceDigits = category === "telecom" \|\| String\(d\.product_type \?\? ""\)\.toLowerCase\(\) === "quantity" \? 8 : 2/);
  assert.match(connector, /const salePriceUsd = Number\(\(supplierPrice \* \(1 \+ markupPercent \/ 100\)\)\.toFixed\(priceDigits\)\)/);
  assert.match(connector, /const savedPriceSyp = Number\(linkedProduct\?\.price_syp\)/);
  assert.match(connector, /retail_price_changed: false/);
  assert.doesNotMatch(connector, /pricePatch/);
  assert.match(connector, /const canAutoApprove = false/);
  assert.match(connector, /سعر البيع المحفوظ غير معتمد/);
  assert.match(migration, /Created for an administrator-selected HomsCard SKU/);
});

test("telecom catalog exposes checkout only for locally approved selected SKUs", () => {
  assert.match(gateway, /localBySku/);
  assert.match(gateway, /selected_for_checkout: selectedForCheckout/);
  assert.match(gateway, /product_code: selectedForCheckout \? selectedProduct\.product_code : null/);
  assert.match(gateway, /Math\.ceil\(cost \* 1\.02 \* 150/);
});

test("telecom checkout UI quotes before purchase, uses the selected-product action, and checks the same order UUID", () => {
  assert.match(telecomUi, /action:"homscard_selected_quote"/);
  assert.match(telecomUi, /action:"homscard_selected_create_order"/);
  assert.match(telecomUi, /action:"homscard_selected_check_order"/);
  assert.match(telecomUi, /request_id:requestId/);
  assert.match(telecomUi, /quoteReady=data\.can_purchase===true/);
  assert.match(telecomUi, /لا تعاود الشراء/);
});

test("admin purchase controls display dynamically created product SKU switches", () => {
  assert.match(controlsUi, /المنتجات المحددة من المورد/);
  assert.match(controlsUi, /منتج محدد · SKU /);
  assert.match(controlsUi, /action:"set"/);
});

test("selected game catalog exposes locally approved HomsCard package and quantity products", () => {
  assert.match(gateway, /selectedLocalVariable = !!pricing && !!pricing\.productCode/);
  assert.match(gateway, /selectedLocalProduct = selectedLocalVariable/);
  assert.match(gateway, /supplierCurrency === "USD"/);
  assert.match(gateway, /supplierUnitCost/);
  assert.match(gateway, /selected_homscard_product: true/);
  assert.match(gateway, /const selectedLocal = product\.catalog_group === "homscard_fixed"/);
  assert.match(gateway, /catalog_visible!==true/);
  assert.match(gateway, /source_category: publicText\(live\?\.category/);
  assert.ok(gateway.includes('const sectionIdentity = liveIdentity + " " + String(product.product_code ?? "") + " " + String(product.name ?? "")'));
  assert.match(gateway, /sectionMatches/);
  assert.match(gateway, /const gameScope =/);
  assert.match(gateway, /game_scope: gameScope/);
});

test("selected game storefront routes imported fixed and variable products through the selected-SKU checkout", () => {
  assert.match(telecomUi, /const isSelectedHomsCardProduct=/);
  assert.match(telecomUi, /action:"homscard_selected_quote"/);
  assert.match(telecomUi, /action:"homscard_selected_create_order"/);
  assert.match(telecomUi, /action:"homscard_selected_check_order"/);
  assert.match(telecomUi, /isSelectedHomsCardProduct\(p\)/);
  assert.match(telecomUi, /selectedProduct\s*\n\s*\?await invoke/);
});

test("selected product quote uses the saved SYP retail price for exact variable-quantity totals", () => {
  assert.match(gateway, /from\("fx_rate_state"\)/);
  assert.match(gateway, /const savedRetailUnitSyp=Number\(product\.price_syp\)/);
  assert.match(gateway, /savedRetailUnitSyp\*quantity/);
  assert.match(gateway, /const costAtMarketSyp=Number\(\(cost\*marketRateNew\)\.toFixed\(2\)\)/);
  assert.match(gateway, /selectedLocalProduct/);
  assert.match(telecomUi, /toLowerCase\(\)==="quantity"\?6:2/);
});

test("selected fixed game packages use HOMSCARD SKU identity and keep legacy game controls separate", () => {
  assert.ok(gateway.includes('const selectedLocal = product.catalog_group === "homscard_fixed"'));
  assert.ok(gateway.includes('selected_homscard_product: true'));
  assert.ok(gateway.includes('baran_homscard_selected_purchase_allows'));
});

test("any selected HomsCard variable game SKU is exposed through the guarded selected-product path", () => {
  assert.ok(gateway.includes('const selectedLocalVariable = !!pricing && !!pricing.productCode'));
  assert.ok(gateway.includes('pricing.catalogGroup === "homscard_variable" && pricing.productCategory === "game"'));
  assert.ok(gateway.includes('const selectedLocalProduct = selectedLocalVariable'));
  assert.ok(gateway.includes('hasSupplierCost && hasQuantityLimits'));
  assert.ok(telecomUi.includes('selectedVariableGames=catalog.products.filter(p=>(isSelectedHomsCardProduct(p)||p?.preview_only===true)&&p.catalog_group==="homscard_variable")'));
  assert.ok(telecomUi.includes('variableGameMatches(p,/(jawaker|جواكر)/i)'));
});

test("selected HomsCard game products also obey the independent game purchase switch", () => {
  assert.match(gameControlMigration, /scope='game'/);
  assert.match(gameControlMigration, /v_game_scope/);
  assert.match(gameControlMigration, /HOMSCARD_483/);
  assert.match(gameControlMigration, /v_identity ~\* '\(jawaker\|جواكر\)'/);
  assert.match(gameControlMigration, /count\(\*\)=4/);
  assert.match(gameControlMigration, /IF v_game_scope IS NULL THEN\s+RETURN false/);
});

test("selected Jawaker variable products are rendered once from the dynamic selected-product list", () => {
  assert.ok(telecomUi.includes('...selectedVariableGames.filter(p=>variableGameMatches(p,/(jawaker|جواكر)/i))'));
  assert.ok(!telecomUi.includes('...catalog.products.filter(p=>String(p.product_id||"")==="865")'));
});

test("game purchase scope is inferred from local product and live supplier audit without SKU exceptions", () => {
  assert.match(gameIdentityCleanupMigration, /ai\.product_data->>'category'/);
  assert.match(gameIdentityCleanupMigration, /ai\.product_data->>'name'/);
  assert.match(gameIdentityCleanupMigration, /WHEN v_identity ~\* '\(pubg\|ببجي\|ببجى\)' THEN 'pubg'/);
  assert.match(gameIdentityCleanupMigration, /free\\s\*fire/);
  assert.match(gameIdentityCleanupMigration, /WHEN v_identity ~\* '\(jawaker\|جواكر\)' THEN 'jawaker'/);
  assert.doesNotMatch(gameIdentityCleanupMigration, /HOMSCARD_483|HOMSCARD_484|PUBG_%|FREEFIRE_%|JAWAKER_/);
  assert.match(gameIdentityCleanupMigration, /IF v_game_scope IS NULL THEN\s+RETURN false/);
});


test("selected HomsCard checkout blocks code, gift-card, account and domain delivery even when a product is already mapped", () => {
  const start = gateway.indexOf('if (body?.action === "homscard_selected_quote"');
  const end = gateway.indexOf('if (body?.action === "homscard_selected_check_order")', start);
  const checkout = gateway.slice(start, end);
  assert.match(checkout, /HOMSCARD_DELIVERY_PRODUCT_EXCLUDED/);
  assert.match(checkout, /gift\\s\*cards\?/);
  assert.match(checkout, /بيع حسابات/);
  assert.match(checkout, /product\.category\s*===\s*["']gift_card["']/);
});


test("selected HomsCard checkout rejects code-ready and manual fulfillment audit pages", () => {
  assert.match(gateway, /HOMSCARD_MANUAL_OR_CODE_DELIVERY_EXCLUDED/);
  assert.match(gateway, /كود جاهز/);
  assert.match(gateway, /تنفيذ يدوي/);
});


test("selected HomsCard quote returns the exact verified supplier Player ID field label", () => {
  const start = gateway.indexOf('if (body?.action === "homscard_selected_quote"');
  const end = gateway.indexOf('if (body?.action === "homscard_selected_check_order")', start);
  const checkout = gateway.slice(start, end);
  assert.match(checkout, /target_label:String\(params\[0\]\)\.trim\(\)/);
  assert.match(telecomUi, /quote\.target_label\|\|"Player ID"/);
});


test("telecom checkout accepts a verified phone field only for telecom and preserves Player ID-only games", () => {
  assert.match(telecomCheckoutMigration, /v_product\.category='telecom'[\s\S]*?phone\|mobile\|telephone/i);
  assert.ok(telecomCheckoutMigration.includes("!~* (CASE WHEN v_product.category='telecom'"));
  assert.match(telecomCheckoutMigration, /v_product\.category='telecom'[\s\S]*?رقم\\s\*الهاتف/i);
  assert.ok(telecomCheckoutMigration.includes("ELSE 'player\\s*id'"));
  assert.match(gateway, /const acceptedInput=product\.category==="telecom"\?\/player\\s\*id\|[^;]+:\/player\\s\*id/i);
  assert.match(gateway, /product\.category==="telecom"\?\/player\\s\*id\|[^;]+:\/player\\s\*id/i);
  assert.match(telecomUi, /phone\|mobile\|telephone\|رقم\\s\*الهاتف/);
  assert.match(telecomUi, /inputMode=.*?"tel"/);
  const telecomPurchaseUi = telecomUi.slice(telecomUi.indexOf("function showTelecomPurchase"), telecomUi.indexOf("function openTelecomDetails"));
  assert.match(telecomPurchaseUi, /input\.setAttribute\("aria-label","رقم الهاتف"\)/);
  assert.doesNotMatch(telecomPurchaseUi, /phoneOption|codeOption|كود الخط|isCode/);
  assert.match(telecomPurchaseUi, /baran-telecom-network-status/);
  assert.match(telecomPurchaseUi, /networkStatus\.textContent="✓ "\+/);
  assert.match(telecomPurchaseUi, /is-valid/);
  assert.match(telecomPurchaseUi, /is-invalid/);
});


test("selected HomsCard quote and order do not expire a matching successful page audit after 24 hours", () => {
  const start = gateway.indexOf('if (body?.action === "homscard_selected_quote"');
  const end = gateway.indexOf('if (body?.action === "homscard_selected_check_order")', start);
  const checkout = gateway.slice(start, end);
  assert.match(checkout, /products\.php\?products_id=/);
  assert.match(checkout, /live\.available!==true/);
  assert.doesNotMatch(checkout, /Math\.abs\(cost-Number\(mapping\.unit_cost\)\)>0\.000001/);
  assert.match(checkout, /p_verified_supplier_unit_cost:cost/);
  assert.match(checkout, /HOMSCARD_LIVE_COST_MARGIN_BLOCKED/);
  assert.match(checkout, /page_status/);
  assert.doesNotMatch(checkout, /updated_at\)\.getTime\(\)>24\*60\*60\*1000/);
});


test("dynamic Free Fire categories apply the legacy smallest-to-largest package ordering", () => {
  assert.match(telecomUi, /category==="Free Fire"\|\|\(isCustomCategory&&\/free\\s\*fire\|freefire\|فري\\s\*فاير\|فريفاير\/i\.test\(String\(catalog\.categoryName\|\|""\)\)\)\)visibleProducts=sortFreeFireProducts\(visibleProducts\)/);
  assert.match(telecomUi, /if\(ga===0\)return amount\(a\)-amount\(b\)/);
});

test("selected checkout migration retains successful audit evidence without a 24-hour expiry", () => {
  assert.match(auditRefreshMigration, /CREATE OR REPLACE FUNCTION public\.baran_create_homscard_selected_order/);
  assert.ok(auditRefreshMigration.includes('IF NOT FOUND') && auditRefreshMigration.includes(`coalesce((v_audit.product_data->>'available')::boolean,false) IS NOT TRUE`));
  assert.doesNotMatch(auditRefreshMigration, /updated_at<now\(\)-interval '24 hours'/);
});



test("checkout simulation labels successful Free Fire as diamonds and PUBG as UC without trusting supplier wording", () => {
  for (const token of [
    'function checkoutGameTerms(product)',
    'currency:"جواهر"',
    'currency:"شدات UC"',
    'function checkoutResultMessage(product,data)',
    'function checkoutSuccessLabel(product)',
    'checkoutSuccessLabel(activeProduct)',
    'تم شحن "+terms.currency+" "+terms.name+" بنجاح',
    'تم استلام طلب شحن جواهر Free Fire',
    'checkoutResultMessage(activeProduct,data)'
  ]) assert.ok(telecomUi.includes(token), "missing checkout simulation behavior: "+token);
});

test("non-2xx checkout errors parse the cloned Edge Function response so insufficient balance is shown clearly", () => {
  for (const token of [
    'async function readFunctionErrorPayload(error)',
    'response.clone().json()',
    'رصيد محفظتك غير كافٍ لشراء هذه الباقة',
    'insufficient balance'
  ]) assert.ok(telecomUi.includes(token), "missing readable checkout error behavior: "+token);
});


test("telecom checkout uses the approved 2% database markup guard", async () => {
  const fix = await readFile(new URL("../supabase/migrations/20261206203003_fix_homscard_telecom_checkout_markup_2_percent.sql", import.meta.url), "utf8");
  assert.match(fix, /abs\(v_markup-2\)>0\.000001/);
  assert.match(fix, /هامش 2%% محسوب بدقة/);
  assert.doesNotMatch(fix, /abs\(v_markup-1\)>0\.000001/);
});

test("telecom confirm button synchronizes disabled, aria and ready visual states", () => {
  assert.match(telecomUi, /const setBuyReady=\(ready,label\)=>/);
  assert.match(telecomUi, /buy\.setAttribute\("aria-disabled",String\(!ready\)\)/);
  assert.match(telecomUi, /buy\.classList\.toggle\("is-ready",ready\)/);
  assert.match(telecomUi, /setBuyReady\(quoteReady,quoteReady\?"تأكيد الشراء والشحن":"الشراء متوقف حالياً"\)/);
  assert.match(telecomCss, /\.baran-telecom-disabled-buy\.is-ready:not\(:disabled\)/);
});


test("telecom checkout database fallback also defaults to 2% when product margin is null", async () => {
  const fix = await readFile(new URL("../supabase/migrations/20261206203125_fix_homscard_telecom_markup_fallback_2_percent.sql", import.meta.url), "utf8");
  assert.match(fix, /v_old text := 'CASE WHEN v_product\.category=''telecom'' THEN 1 ELSE ss\.product_markup_percent END'/);
  assert.match(fix, /v_new text := 'CASE WHEN v_product\.category=''telecom'' THEN 2 ELSE ss\.product_markup_percent END'/);
  assert.match(fix, /EXECUTE replace\(v_definition,v_old,v_new\)/);
});


test("telecom checkout JavaScript and CSS receive fresh storefront cache keys", () => {
  assert.ok(storefrontHtml.includes("./baran-homscard-instant-apps-20261127-v3.js?v=20261230-saved-game-prices-visible-v2"));
  assert.ok(storefrontHtml.includes("./baran-homscard-instant-apps-20261127-v3.css?v=20261206-telecom-checkout-ready-state-v1"));
});


test("approved custom-section products publish their saved SYP price and only gate against live supplier cost", () => {
  const start = gateway.indexOf('if (isCustomSection) {');
  const end = gateway.indexOf('if (!isSupportedCategory', start);
  assert.ok(start >= 0 && end > start, "custom-section selected product block must exist");
  const block = gateway.slice(start, end);
  assert.match(block, /const savedSaleSyp = Number\(selected\.salePriceFloorSyp\)/);
  assert.match(block, /const costAtMarketSyp = Number\(\(cost \* marketRate \/ 100\)\.toFixed\(2\)\)/);
  assert.match(block, /savedSaleSyp \+ 0\.001 < costAtMarketSyp/);
  assert.match(block, /price_syp: savedSaleSyp/);
  assert.match(block, /sale_unit_syp: savedSaleSyp/);
  assert.doesNotMatch(block, /saleUsd \* marketRate|saleUnitUsd \* marketRate/);
});
