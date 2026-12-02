import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261127000200_homscard_fixed_order_lifecycle.sql", import.meta.url), "utf8");
const fixedUi = await readFile(new URL("../baran-homscard-fixed-checkout.js", import.meta.url), "utf8");
const variableUi = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");

test("fixed HomsCard catalog is separate from variable quantity catalog", () => {
  assert.match(gateway, /homscard_fixed_catalog/);
  assert.match(gateway, /homscard_fixed_quote/);
  assert.match(gateway, /catalog_group\.is\.null,catalog_group\.eq\.homscard_fixed/);
  assert.match(gateway, /live\.product_type!=="package"/);
  assert.match(gateway, /homscard_variable_catalog/);
});

test("Free Fire weekly and monthly memberships remain supported through selected local product records", () => {
  assert.match(gateway, /HOMSCARD_APPROVED_FREEFIRE_FIXED_SKUS = new Set\(\["95", "96", "92", "93", "94", "483", "484"\]\)/);
  assert.match(gateway, /\["HOMSCARD_483", "483"\], \["HOMSCARD_484", "484"\]/);
  assert.match(gateway, /selectedFreeFireMembership = selectedLocal && \["483", "484"\]\.includes/);
  assert.match(gateway, /\["HOMSCARD_483","HOMSCARD_484"\]\.includes\(productCode\)/);
  assert.match(variableUi, /"HOMSCARD_483","HOMSCARD_484"/);
});

test("Free Fire membership products pass the fixed package and selected-product catalog gates", () => {
  assert.match(gateway, /HOMSCARD_APPROVED_FREEFIRE_FIXED_SKUS = new Set\(\["95", "96", "92", "93", "94", "483", "484"\]\)/);
  assert.match(gateway, /\["HOMSCARD_483", "483"\], \["HOMSCARD_484", "484"\]/);
  assert.match(gateway, /selectedFreeFireMembership = selectedLocal && \["483", "484"\]\.includes/);
  assert.match(variableUi, /"HOMSCARD_483","HOMSCARD_484"/);
});

test("fixed HomsCard catalog uses live API availability, cost, and Player ID fields", () => {
  assert.match(gateway, /homscardRequest\("\/products\.php\?available=1", "GET"\)/);
  assert.match(gateway, /liveById\.get\(String\(m\.supplier_sku\)\)/);
  assert.match(gateway, /live\.available!==true/);
  assert.match(gateway, /live\.product_type!=="package"/);
  assert.match(gateway, /liveCost/);
  assert.match(gateway, /HOMSCARD_APPROVED_FIXED_SKUS_BY_CODE/);
  assert.match(gateway, /is_preferred",true/);
  assert.match(gateway, /HOMSCARD_APPROVED_VARIABLE_GAME_SKUS/);
  assert.match(gateway, /target_label:String\(params\[0\]\)/);
});

// Regression guard: Jawaker quantity pricing remains read-only in the games category.
test("Jawaker custom quantity is read from the live API and remains under the Jawaker section", () => {
  assert.match(gateway, /const isSupportedCategory = \["ألعاب", "جواكر", "تطبيقات", "محافظ"\]/);
  assert.match(gateway, /category === "جواكر" \? "ألعاب" : publicText\(rawCategory, 80\)/);
  assert.match(gateway, /marginBySku\.get\(id\)/);
  assert.ok(gateway.includes('const saleUnitUsd = Number((cost * (1 + itemMarkup / 100)).toFixed(8));'));
  assert.ok(gateway.includes('sale_unit_usd: saleUnitUsd'));
  assert.ok(gateway.includes('sale_unit_syp: saleUnitSyp'));
  assert.ok(gateway.includes('const saleUnitSyp = Number((saleUnitUsd * marketRate * (1 + buffer / 100) / 100).toFixed(8));'));
});

test("fixed quote remains read-only but can show live PUBG/Jawaker prices while game controls stay authoritative", () => {
  assert.match(gateway, /mode:"fixed_quote_ready"/);
  assert.match(gateway, /can_create_order:purchaseReady,can_purchase:purchaseReady/);
  assert.match(gateway, /const purchaseReady=purchaseAllowed===true/);
  assert.match(gateway, /baran_purchase_control_allows/);
  assert.doesNotMatch(gateway, /if \(!HOMSCARD_CUSTOMER_CHECKOUT_ENABLED && requestedGame/);
  assert.match(gateway, /charged:false,order_created:false/);
  assert.match(gateway, /لم يُنشأ طلب ولم يُخصم أي رصيد/);
});

test("fixed quote handler contains no order dispatch or wallet debit", () => {
  const quoteStart = gateway.indexOf('if (body?.action === "homscard_fixed_catalog" || body?.action === "homscard_fixed_quote")');
  const createStart = gateway.indexOf('body?.action === "homscard_app_catalog" || body?.action === "homscard_variable_catalog"', quoteStart + 1);
  assert.ok(quoteStart >= 0 && createStart > quoteStart);
  const quoteHandler = gateway.slice(quoteStart, createStart);
  assert.match(quoteHandler, /mode:"fixed_quote_ready",can_create_order:purchaseReady,can_purchase:purchaseReady/);
  assert.match(quoteHandler, /charged:false,order_created:false/);
  assert.doesNotMatch(quoteHandler, /admin\.rpc\([^)]*baran_create_homscard_fixed_order|homscardDispatchOrder\s*\(/);
  assert.match(quoteHandler, /لم يُنشأ طلب ولم يُخصم أي رصيد بعد/);
});

test("Jawaker variable order enforces independent game and SKU purchase controls before supplier preflight", () => {
  const start = gateway.indexOf('if (body?.action === "homscard_variable_create_order")');
  const end = gateway.indexOf('if (body?.action === "homscard_fixed_create_order")', start + 1);
  assert.ok(start >= 0 && end > start);
  const handler = gateway.slice(start, end);
  const control = handler.indexOf('admin.rpc("baran_purchase_control_allows"');
  const supplierPreflight = handler.indexOf('homscardRequest("/products.php?products_id="');
  assert.ok(control >= 0 && supplierPreflight > control);
  assert.match(handler, /p_game:"jawaker",p_supplier:"homscard",p_product_sku:productId/);
  assert.match(handler, /purchaseControlError\|\|purchaseAllowed!==true/);
  assert.match(handler, /code:"PURCHASE_CONTROL_BLOCKED"/);
  assert.match(handler, /charged:false,order_created:false/);
});

test("fixed and variable products use separate customer interfaces", () => {
  assert.match(fixedUi, /baranFixedCheckout/);
  assert.match(fixedUi, /homscard_fixed_catalog/);
  assert.match(fixedUi, /homscard_fixed_quote/);
  assert.match(fixedUi, /\.baran-package-button/);
  assert.match(fixedUi, /\.baran-service-select-button/);
  assert.match(gateway, /product_id:p\.id,product_code:p\.product_code/);
  assert.match(variableUi, /baranInstantAppsRoot/);
  assert.match(variableUi, /homscard_variable_catalog/);
  assert.match(variableUi, /homscard_variable_quote/);
  assert.match(variableUi, /function openReview\(\)/);
  assert.match(variableUi, /baranIaReviewPanel/);
  assert.match(variableUi, /reviewConfirm\.disabled=true/);
  assert.match(variableUi, /detailsBuy\.disabled=!\(fixedGame\|\|selectedProduct\)/);
  assert.match(variableUi, /homscard_fixed_quote/);
  assert.match(variableUi, /homscard_fixed_create_order/);
  assert.match(variableUi, /const APPROVED_FIXED_GAME_CODES=new Set/);
  assert.match(variableUi, /isApprovedFixedGame/);
  assert.match(variableUi, /const purchaseReady=data\.can_create_order===true&&data\.can_purchase===true/);
  assert.match(variableUi, /homscard_fixed_check_order/);
  assert.match(variableUi, /FREEFIRE_ROBOT_110/);
  assert.match(variableUi, /FREEFIRE_ROBOT_2420/);
  assert.doesNotMatch(variableUi, /action:"homscard_variable_create_order"/);
  assert.match(fixedUi, /purchase\.disabled=true/);
  assert.match(fixedUi, /الشراء غير متاح حالياً/);
  assert.doesNotMatch(fixedUi, /action:"homscard_fixed_create_order"/);
});


test("fixed order RPC is transactional, idempotent, and service-role only", () => {
  assert.match(migration, /baran_create_homscard_fixed_order/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /client_request_id/);
  assert.match(migration, /for update/);
  assert.match(migration, /wallet_transactions/);
  assert.match(migration, /baran_supplier_prepare_order/);
  assert.match(migration, /supplier_id.*is distinct from v_supplier_id/);
  assert.match(migration, /execution_enabled/);
  assert.match(migration, /revoke all on function public\.baran_create_homscard_fixed_order/);
  assert.match(migration, /to service_role/);
});

test("fixed order price snapshot uses new Syrian lira commercial conversion", () => {
  assert.match(migration, /product_group = 'homscard_fixed'/);
  assert.match(migration, /market_rate \* \(1 \+ fx_buffer \/ 100\) \/ 100/);
  assert.match(migration, /market_exchange_rate \* \(1 \+ ss\.fx_buffer_percent \/ 100\) \/ 100/);
});

test("fixed-order gateway binds the database user to a verified bearer session", () => {
  assert.match(gateway, /auth\.getUser\(accessToken\)/);
  assert.match(gateway, /p_user_id:user\.id/);
  assert.doesNotMatch(gateway, /p_user_id\s*:\s*body\./);
  assert.match(migration, /revoke all on function public\.baran_create_homscard_fixed_order[\s\S]*from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.baran_create_homscard_fixed_order[\s\S]*to service_role/i);
});

test("HomsCard status polling is restricted to the customer's own fixed or selected product and HomsCard supplier", () => {
  assert.match(gateway, /\.eq\("id",orderId\)\.eq\("user_id",user\.id\)/);
  assert.match(gateway, /allowedGroups=body\.action==="homscard_selected_check_order"\?\["homscard_fixed","homscard_variable"\]:\["homscard_fixed"\]/);
  assert.match(gateway, /!allowedGroups\.includes\(String\(product\?\.catalog_group\|\|""\)\)/);
  assert.match(gateway, /Number\(order\.quantity\)!==1/);
  assert.match(gateway, /String\(orderSupplier\?\.name\|\|""\)\.toLowerCase\(\)!=="homscard"/);
});

test("fixed gateway creates fixed orders only through the dedicated RPC", () => {
  assert.match(gateway, /homscard_fixed_create_order/);
  assert.match(gateway, /baran_create_homscard_fixed_order/);
  assert.match(gateway, /homscard_fixed_check_order/);
  assert.match(gateway, /p_product_code:productCode/);
  assert.match(gateway, /created\?\.supplier_sku/);
});


test("HomsCard legacy generic order routes remain hard-locked while selected SKUs use their own guarded checkout", () => {
  assert.match(gateway, /const HOMSCARD_CUSTOMER_CHECKOUT_ENABLED = false/);
  assert.match(gateway, /async function homscardDispatchOrder/);
  assert.match(gateway, /homscardRequest\("\/order\.php","POST"/);
  assert.match(gateway, /homscardRequest\(checkPath,"GET"\)/);
  assert.match(gateway, /HOMSCARD_APPROVED_VARIABLE_GAME_SKUS = new Set\(\["865"\]\)/);
  assert.match(gateway, /baran_create_homscard_variable_order/);
  assert.match(gateway, /live\.product_type!=="quantity"/);
  assert.match(gateway, /live\.product_type!=="package"/);
  assert.match(gateway, /live\.available!==true/);
  const gate = gateway.indexOf('if (!HOMSCARD_CUSTOMER_CHECKOUT_ENABLED &&');
  const variableHandler = gateway.indexOf('if (body?.action === "homscard_variable_create_order")', gate + 1);
  const fixedHandler = gateway.indexOf('if (body?.action === "homscard_fixed_create_order")', gate + 1);
  assert.ok(gate >= 0 && variableHandler > gate && fixedHandler > gate);
  assert.ok(gateway.indexOf("homscardDispatchOrder(admin", variableHandler) > variableHandler);
  assert.ok(gateway.indexOf("homscardDispatchOrder(admin", fixedHandler) > fixedHandler);
  assert.match(fixedUi, /purchase\.disabled=true/);
  assert.match(variableUi, /detailsBuy\.disabled=!\(fixedGame\|\|selectedProduct\)/);
  assert.match(variableUi, /isSelectedHomsCardProduct/);
  assert.match(variableUi, /action:"homscard_selected_quote"/);
  assert.match(variableUi, /action:"homscard_selected_create_order"/);
  assert.match(variableUi, /homscard_fixed_create_order/);
  assert.match(variableUi, /reviewConfirm\.disabled=true/);
  assert.match(variableUi, /purchase\.disabled=true/);
});

test("fixed customer checkout shows and quotes the new Syrian lira only", () => {
  assert.match(fixedUi, /money\(product\.sale_syp\)\+" ل\.س جديدة"/);
  assert.match(fixedUi, /\[\["SYP","ليرة سورية جديدة"\]\]/);
  assert.match(fixedUi, /money\(q\.sale_syp\)\+" ل\.س جديدة/);
  assert.doesNotMatch(fixedUi, /sale_usd|q\.sale_usd|USD|دولار/);
});


test("PUBG and Jawaker fixed quote uses per-game controls; order creation remains control-gated", () => {
  assert.match(gateway, /productCode\.startsWith\("PUBG_"\)\?"pubg"/);
  assert.match(gateway, /productCode\.startsWith\("JAWAKER_"\)\?"jawaker"/);
  assert.match(gateway, /p_game:gameScope,p_supplier:"homscard",p_product_sku:String\(mapping\.supplier_sku\)/);
  assert.match(gateway, /const liveGameMatches=gameScope==="pubg"/);
  assert.match(gateway, /gameScope==="jawaker"\?\/jawaker\|جواكر\/i\.test\(liveIdentity\)/);
  const fixedOrderStart = gateway.indexOf('if (body?.action === "homscard_fixed_create_order")');
  assert.ok(fixedOrderStart > 0);
  const fixedOrderHandler = gateway.slice(fixedOrderStart);
  assert.match(fixedOrderHandler, /baran_purchase_control_allows/);
  assert.match(fixedOrderHandler, /purchaseAllowed!==true/);
  assert.match(fixedOrderHandler, /charged:false,order_created:false/);
});

test("selected HomsCard game packages resolve dynamically from their preferred supplier mapping", () => {
  assert.match(gateway, /product\\.catalog_group === "homscard_fixed"/);
  assert.match(gateway, /product\\.category === "game" && product\\.catalog_visible === true/);
  assert.match(gateway, /const sku = String\\(mapping\\.supplier_sku \\?\\? ""\\)\\.trim\\(\\)/);
  assert.match(gateway, /if \\(!selectedLocal && \\(!legacyApprovedSku \\|\\| sku !== legacyApprovedSku\\)\\) continue/);
  assert.match(gateway, /if \\(product\\.catalog_visible !== true\\) continue/);
  const fixedStart = gateway.indexOf("const fixedProducts = [];");
  const fixedEnd = gateway.indexOf("const verifiedFixedBySku", fixedStart);
  assert.ok(fixedStart >= 0 && fixedEnd > fixedStart);
  const selectedCatalogBlock = gateway.slice(fixedStart, fixedEnd);
  assert.doesNotMatch(selectedCatalogBlock, /HOMSCARD_APPROVED_FIXED_SKUS_BY_CODE/);
  assert.doesNotMatch(selectedCatalogBlock, /HOMSCARD_APPROVED_FREEFIRE_FIXED_SKUS/);
});
