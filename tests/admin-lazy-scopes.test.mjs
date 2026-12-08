import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const lazyAdmin = await readFile(new URL("../baran-admin-lazy-tools.js", import.meta.url), "utf8");
const adminUi = index + lazyAdmin;
const admin = await readFile(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
const operations = await readFile(new URL("../admin-operations.js", import.meta.url), "utf8");
const community = await readFile(new URL("../community.js", import.meta.url), "utf8");
const communicationCenter = await readFile(new URL("../communication-center.js", import.meta.url), "utf8");

test("admin finance panel requests only the finance scope", () => {
  assert.ok(adminUi.includes('id==="finance"?"finance"'));
  assert.ok(adminUi.includes('id==="suppliers"?"suppliers"'));
  assert.ok(adminUi.includes('id==="loyalty"?"loyalty"'));
  assert.ok(adminUi.includes('id==="customer-experience"?"customer-experience"'));
  assert.match(index, /callAdminApi\("GET",null,"finance"\)/);
  assert.match(index, /scope==="finance"\)\?document\.getElementById\("financeReportPeriod"\)/);
  assert.match(index, /await loadAdminPanel\("finance"\)/);
});

test("finance scope returns only the data required by finance views", () => {
  const start = admin.indexOf('searchParams.get("scope") === "finance"');
  const end = admin.indexOf('searchParams.get("scope") === "overview"', start + 1);
  assert.ok(start >= 0 && end > start);
  const handler = admin.slice(start, end);
  for (const required of [
    'admin.rpc("admin_finance_data"',
    'admin.rpc("admin_treasury_data"',
    'admin.rpc("admin_finance_product_report"',
    'from("store_settings")',
    'from("suppliers")',
    'from("supplier_products")',
    'from("products")',
    'finance:',
    'treasury:',
    'pricing_policy:'
  ]) assert.ok(handler.includes(required), "missing finance field/query: " + required);
  assert.doesNotMatch(handler, /\.insert\s*\(|\.update\s*\(|\.delete\s*\(|finance_add|treasury_add/);
});

test("recovery audit has its own read-only scope", () => {
  const start = admin.indexOf('searchParams.get("scope") === "recovery"');
  const end = admin.indexOf('searchParams.get("scope") === "support"', start + 1);
  assert.ok(start >= 0 && end > start);
  const handler = admin.slice(start, end);
  assert.match(handler, /from\("account_recovery_audit"\)/);
  assert.doesNotMatch(handler, /\.insert\s*\(|\.update\s*\(|\.delete\s*\(/);
  assert.match(index, /callAdminApi\("GET",null,"recovery"\)/);
});

test("support inbox has its own read-only scope", () => {
  const start = admin.indexOf('searchParams.get("scope") === "support"');
  const end = admin.indexOf('searchParams.get("scope") === "finance"', start + 1);
  assert.ok(start >= 0 && end > start);
  const handler = admin.slice(start, end);
  assert.match(handler, /from\("customer_feedback"\)/);
  assert.match(handler, /from\("baran_auto_support_queue"\)/);
  assert.doesNotMatch(handler, /\.insert\s*\(|\.update\s*\(|\.delete\s*\(/);
  assert.match(index, /callAdminApi\("GET",null,"support"\)/);
});

test("admin entry and scoped actions avoid the full dashboard reload", () => {
  assert.ok(index.includes('loadAdminPanel(\'overview\')'));
  assert.ok(index.includes('await loadAdminPanel("support")'));
  assert.ok(index.includes('await loadAdminPanel("recovery")'));
  assert.ok(index.includes('await loadAdminPanel("deposits")'));
  assert.ok(index.includes('await loadAdminPanel("finance")'));
});

test("security audit tab uses a narrow read-only scope instead of the full admin dashboard", () => {
  assert.match(index, /loadAdminPanel\("security-audit"\)/);
  const loaderStart = index.indexOf('async function loadAdminPanel(scope="all",customerOptions={})');
  const tryStart = index.indexOf("  try{", loaderStart);
  const start = index.indexOf('if(scope==="security-audit"){', tryStart);
  const end = index.indexOf('if(scope==="suppliers"){', start + 1);
  assert.ok(start >= 0 && end > start);
  const loader = index.slice(start, end);
  assert.match(loader, /callAdminApi\("GET",null,"security-audit"\)/);
  assert.match(loader, /renderOpsAuditLog/);
  assert.match(loader, /renderOpsNotifications/);
  const edgeStart = admin.indexOf('searchParams.get("scope") === "security-audit"');
  const edgeEnd = admin.indexOf('searchParams.get("scope") === "suppliers"', edgeStart + 1);
  assert.ok(edgeStart >= 0 && edgeEnd > edgeStart);
  const handler = admin.slice(edgeStart, edgeEnd);
  assert.match(handler, /from\("admin_audit_log"\)/);
  assert.match(handler, /from\("baran_notifications"\)/);
  assert.doesNotMatch(handler, /\.insert\s*\(|\.update\s*\(|\.delete\s*\(/);
  assert.doesNotMatch(handler, /from\("orders"\)|from\("profiles"\)|admin_finance_data/);
  assert.match(handler, /\.in\("id",\s*supportIds\)/);
  assert.match(handler, /notifications\.filter/);
});

test("admin workspace navigation lists only primary headings, not nested card subtitles", async () => {
  const lazy = await readFile(new URL("../baran-admin-lazy-tools.js", import.meta.url), "utf8");
  const start = lazy.indexOf("function buildAdminSectionNav(");
  const end = lazy.indexOf("function filterAdminHub(", start + 1);
  assert.ok(start >= 0 && end > start);
  const builder = lazy.slice(start, end);
  assert.match(builder, /panel\.querySelectorAll\("h2"\)/);
  assert.match(builder, /heading\.closest\("\.admin-subpanel"\)!==panel/);
  assert.doesNotMatch(builder, /querySelectorAll\("h2,h3"\)/);
  const showStart = lazy.indexOf("function showAdminPanel(");
  const showEnd = lazy.indexOf("function closeAdminPanel(", showStart + 1);
  assert.ok(showStart >= 0 && showEnd > showStart);
  assert.match(lazy.slice(showStart, showEnd), /buildAdminSectionNav\(activePanel,id\)/);
});

test("customer workspace consolidates the duplicate user directory without losing legacy navigation", () => {
  assert.doesNotMatch(index, /data-admin-panel="user-directory"/);
  assert.doesNotMatch(index, /onclick="showAdminPanel\('user-directory'\)"/);
  assert.match(lazyAdmin, /if\(id==="user-directory"\)id="users"/);
  assert.match(index, /renderBaranCustomerDirectory\(result\.customers\|\|\[\],result\.pagination\|\|\{\},result\.stats\|\|\{\}\)/);
});

test("orders and deposits keep separate read-only scopes", () => {
  assert.match(admin, /searchParams\.get\("scope"\) === "orders"/);
  assert.match(admin, /searchParams\.get\("scope"\) === "deposits"/);
  assert.match(index, /callAdminApi\("GET",null,"orders"\)/);
  assert.match(index, /callAdminApi\("GET",null,"deposits"\)/);
});



test("supplier management has an isolated read-only scope", () => {
  const start = admin.indexOf('searchParams.get("scope") === "suppliers"');
  const end = admin.indexOf('searchParams.get("scope") === "loyalty"', start + 1);
  assert.ok(start >= 0 && end > start);
  const handler = admin.slice(start, end);
  for (const required of ['from("suppliers")','from("supplier_products")','from("products")','baran_admin_supplier_integration_data','supplier_integration:']) {
    assert.ok(handler.includes(required), "missing supplier data: " + required);
  }
  assert.ok(!handler.includes(".insert(") && !handler.includes(".update(") && !handler.includes(".delete("));
  assert.ok(index.includes('callAdminApi("GET",null,"suppliers")'));
  assert.ok(index.includes("renderOpsSuppliers("));
  assert.ok(operations.includes('await loadAdminPanel("suppliers")'));
});

test("loyalty has an isolated read-only scope and refresh path", () => {
  const start = admin.indexOf('searchParams.get("scope") === "loyalty"');
  const end = admin.indexOf('searchParams.get("scope") === "customer-experience"', start + 1);
  assert.ok(start >= 0 && end > start);
  const handler = admin.slice(start, end);
  assert.ok(handler.includes('from("customer_loyalty")'));
  assert.ok(handler.includes('from("profiles")'));
  assert.doesNotMatch(handler, /for\s*\(let from = 0/);
  assert.match(handler, /\.range\(0, 19\)/);
  assert.match(handler, /admin_customer_loyalty_summary/);
  assert.match(handler, /\.gt\("points_balance", 0\)/);
  assert.ok(!handler.includes(".insert(") && !handler.includes(".update(") && !handler.includes(".delete("));
  assert.ok(index.includes('callAdminApi("GET",null,"loyalty")'));
  assert.ok(index.includes("renderOpsLoyalty("));
  assert.ok(operations.includes('await loadAdminPanel("loyalty")'));
});

test("customer experience loads only the dedicated data scopes it needs", () => {
  const start = admin.indexOf('searchParams.get("scope") === "customer-experience"');
  const end = admin.indexOf('searchParams.get("scope") === "orders"', start + 1);
  assert.ok(start >= 0 && end > start);
  const handler = admin.slice(start, end);
  assert.ok(handler.includes('from("customer_feedback")'));
  assert.ok(handler.includes('from("customer_loyalty")'));
  assert.ok(handler.includes('from("customer_security_events")'));
  assert.ok(!handler.includes(".insert(") && !handler.includes(".update(") && !handler.includes(".delete("));
  const experienceLoader = index.slice(index.indexOf('if(scope==="customer-experience"){'), index.indexOf('if(scope==="overview"){', index.indexOf('if(scope==="customer-experience"){')));
  assert.ok(experienceLoader.includes('callAdminApi("GET",null,"customer-experience")'));
  assert.doesNotMatch(experienceLoader, /callAdminApi\("GET",null,"(?:customers|orders)"\)/);
  assert.ok(experienceLoader.includes("summary_scope_limited:true"));
  assert.ok(index.includes("renderBaranCustomerExperience(experienceData)"));
  assert.ok(adminUi.includes('id==="customer-experience"?"customer-experience"'));
});

test("admin panel refresh and notification read never fall back to the full dashboard", () => {
  assert.doesNotMatch(index, /await loadAdminPanel\(\);/);
  assert.match(index, /await loadAdminPanel\("security-audit"\)/);
  assert.match(index, /await showAdminPanel\("overview"\)/);
});

test("admin notification routes refresh only the destination workspace", () => {
  assert.doesNotMatch(community, /await loadAdminPanel\(\);/);
  assert.match(community, /showAdminPanel\("users"\)/);
  assert.match(community, /showAdminPanel\("security"\)/);
  assert.match(community, /loadAdminPanel\("support"\)/);
  assert.match(community, /loadAdminPanel\("security-audit"\)/);
  assert.match(community, /showAdminPanel\("overview"\)/);
  assert.match(communicationCenter, /loadAdminPanel\("security-audit"\)/);
  assert.doesNotMatch(communicationCenter, /await loadAdminPanel\(\)/);
});

test("supplier, loyalty and order mutations refresh only their own panel", () => {
  assert.ok(!operations.includes("await loadAdminPanel();"));
  assert.ok(operations.includes('await loadAdminPanel("orders")'));
  assert.ok(operations.includes('await loadAdminPanel("suppliers")'));
  assert.ok(operations.includes('await loadAdminPanel("loyalty")'));
});


test("storefront requests and renders only the selected HomsCard catalog section", async () => {
  const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
  const storefront = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");
  assert.match(gateway, /body\?\.catalog_section \?\? "all"/);
  assert.match(gateway, /allowedCatalogSections = new Set\(\["all", "games", "pubg", "freefire", "jawaker", "apps", "wallets"\]\)/);
  assert.match(gateway, /item\.game_scope === catalogSection/);
  assert.match(gateway, /!isCustomSection && \(catalogSection === "all" \|\| catalogSection === "apps"\) \? appProducts/);
  assert.match(gateway, /const scopedProducts = isCustomSection\s*\?\s*customProducts/);
  assert.match(gateway, /const scopedFixed = !isCustomSection && \["all", "games", "pubg", "freefire", "jawaker"\]\.includes\(catalogSection\)/);
  assert.match(storefront, /catalog_section:scope/);
  assert.match(storefront, /catalogScopeForCategory/);
  assert.match(storefront, /catalogPromises=new Map\(\)/);
  assert.doesNotMatch(storefront, /querySelectorAll\("\.baran-variable-products"\)/);
  assert.doesNotMatch(storefront, /CATALOG_CACHE_KEY="baran_homscard_variable_catalog/);
});

test("scoped storefront catalog responses remain read-only", async () => {
  const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
  const start = gateway.indexOf("const scopedProducts = isCustomSection");
  const end = gateway.indexOf("if (body?.action === \"homscard_app_quote\")", start);
  assert.ok(start >= 0 && end > start);
  const response = gateway.slice(start, end);
  for (const field of ["can_purchase: false", "can_create_order: false", "charged: false", "order_created: false"]) {
    assert.ok(response.includes(field), "missing read-only flag: " + field);
  }
});


test("concurrent HomsCard sections render from isolated scoped data without shared catalog arrays", async () => {
  const storefront = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");
  const renderStart = storefront.indexOf("function renderCatalog(host,category,scopedData)");
  const applyStart = storefront.indexOf("function applyCatalogSectionData(scope,data)", renderStart);
  const refreshStart = storefront.indexOf("async function refreshCatalog(category)", applyStart);
  const loadStart = storefront.indexOf("async function loadCatalog(host,category)", refreshStart);
  assert.ok(renderStart >= 0 && applyStart > renderStart && refreshStart > applyStart && loadStart > refreshStart);
  const render = storefront.slice(renderStart, applyStart);
  const apply = storefront.slice(applyStart, refreshStart);
  const refresh = storefront.slice(refreshStart, loadStart);
  assert.match(render, /const catalog=scopedData\|\|catalogDataByScope\.get/);
  assert.match(render, /catalog\.fixedGameProducts/);
  assert.match(render, /catalog\.appProducts/);
  assert.match(render, /catalog\.products/);
  assert.match(apply, /catalogDataByScope\.set\(scope,scopedData\)/);
  assert.match(apply, /return scopedData/);
  assert.match(refresh, /JSON\.stringify\(\{savedAt,\.\.\.scopedData\}\)/);
  assert.doesNotMatch(storefront, /let products=\[\],appProducts=\[\],fixedGameProducts=\[\]/);
  assert.doesNotMatch(storefront, /products=scopedData\.products/);
});


test("full-store search catalog is not prefetched at login or by section refresh", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const showAppStart = html.indexOf("function showApp(user)");
  const showAppEnd = html.indexOf("\nfunction openSignupScreen()", showAppStart);
  assert.ok(showAppStart >= 0 && showAppEnd > showAppStart);
  const showApp = html.slice(showAppStart, showAppEnd);
  assert.doesNotMatch(showApp, /loadBaranStoreSearchProducts\(\)/);
  assert.match(showApp, /full search catalog lazy/i);

  const refreshStart = html.indexOf("async function refreshCurrentSection()");
  const refreshEnd = html.indexOf("\nfunction ", refreshStart + 10);
  assert.ok(refreshStart >= 0 && refreshEnd > refreshStart);
  const refresh = html.slice(refreshStart, refreshEnd);
  assert.doesNotMatch(refresh, /await loadBaranStoreSearchProducts\(\)/);
  assert.doesNotMatch(refresh, /baranStoreSearchProducts=null/);

  const searchStart = html.indexOf("async function searchStore(value)");
  const searchEnd = html.indexOf("\nfunction ", searchStart + 10);
  assert.ok(searchStart >= 0 && searchEnd > searchStart);
  assert.match(html.slice(searchStart, searchEnd), /loadBaranStoreSearchProducts\(\)/);
});


test("account and community data are deferred until their sections open", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const community = await readFile(new URL("../community.js", import.meta.url), "utf8");
  const showAppStart = html.indexOf("function showApp(user)");
  const showAppEnd = html.indexOf("function openSignupScreen()", showAppStart);
  assert.ok(showAppStart >= 0 && showAppEnd > showAppStart);
  const showApp = html.slice(showAppStart, showAppEnd);
  assert.ok(!showApp.includes("loadProfileDetails()"));
  assert.ok(!showApp.includes("loadBaranMemberCode()"));
  assert.ok(!showApp.includes("loadCommunity()"));
  assert.ok(showApp.includes('showSection("home"'));

  const sectionStart = html.indexOf("function showSection(id,button,options)");
  const sectionEnd = html.indexOf("async function refreshCurrentSection()", sectionStart);
  assert.ok(sectionStart >= 0 && sectionEnd > sectionStart);
  const section = html.slice(sectionStart, sectionEnd);
  assert.ok(section.includes('if(id==="account"&&currentUser?.id){'));
  assert.ok(section.includes('if(id==="support"&&currentUser&&typeof loadCommunity==="function")'));
  const refreshStart = html.indexOf("async function refreshCurrentSection()");
  const refreshEnd = html.indexOf("function showShamCashDeposit()", refreshStart);
  const refresh = html.slice(refreshStart, refreshEnd);
  assert.ok(refresh.includes('case "support":'));
  assert.ok(refresh.includes("await loadCommunity(true)"));
  assert.ok(community.includes("baranCommunityLoadedFor!==userId"));
  assert.ok(community.includes("currentUser?.id===userId"));
  assert.ok(community.includes("Date.now()-baranCommunityLoadedAt<60000"));
});

test("wallet history is not fetched during initial balance load", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const walletStart = html.indexOf("async function loadWallet(){");
  const walletEnd = html.indexOf("let baranNotificationSelectedCustomer", walletStart);
  assert.ok(walletStart >= 0 && walletEnd > walletStart);
  const wallet = html.slice(walletStart, walletEnd);
  assert.ok(!wallet.includes("loadDepositRequests()"));
  const sectionStart = html.indexOf("function showSection(id,button,options)");
  const sectionEnd = html.indexOf("async function refreshCurrentSection()", sectionStart);
  const section = html.slice(sectionStart, sectionEnd);
  assert.doesNotMatch(section,/loadDepositRequests\(\)/);
  const refreshStart = html.indexOf("async function refreshCurrentSection()");
  const refreshEnd = html.indexOf("function showShamCashDeposit()", refreshStart);
  assert.ok(html.slice(refreshStart, refreshEnd).includes("await loadDepositRequests()"));
});


test("admin module styles load in parallel while dependency-ordered scripts stay sequential", async () => {
  const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
  assert.match(loader, /Promise\.all\(styles\.map\(async href=>/);
  assert.match(loader, /for\(const src of modules\)/);
  assert.match(index, /baran-admin-module-loader\.js\?v=20261208-parallel-styles-v1/);
});

test("security audit passes its scoped query through the shared admin API client", () => {
  const start = index.indexOf("async function callAdminApi(");
  const end = index.indexOf("\n}\n", start + 1);
  assert.ok(start >= 0 && end > start);
  const client = index.slice(start, end);
  assert.ok(client.includes('scope==="customer-experience"||scope==="security-audit"||scope==="loyalty-customers")endpoint+="?scope="'));
  assert.match(client, /scope==="security-audit"/);
});

test("scoped admin overview also loads its health monitor and updates drawer badges", () => {
  const start = index.indexOf('if(scope==="overview"){');
  const end = index.indexOf('if(scope==="customers"){' , start + 1);
  assert.ok(start >= 0 && end > start);
  const overview = index.slice(start, end);
  assert.match(overview, /updateAdminDrawerBadges\(stats\.stats\|\|\{\}\)/);
  assert.match(overview, /void loadOpsMonitor\(\)/);
  assert.match(operations, /async function loadOpsMonitor\(\)/);
});


test("loyalty customer search is paginated and only fetches matching profile rows", () => {
  const start = admin.indexOf('searchParams.get("scope") === "loyalty-customers"');
  const end = admin.indexOf('searchParams.get("scope") === "loyalty"', start + 1);
  assert.ok(start >= 0 && end > start);
  const handler = admin.slice(start, end);
  assert.match(handler, /const pageSize = 20/);
  assert.match(handler, /\.range\(offset, offset \+ pageSize - 1\)/);
  assert.match(handler, /query\.or\(/);
  assert.ok(index.includes('scope==="loyalty-customers"'));
  assert.ok(operations.includes('callAdminApi("GET",null,"loyalty-customers"'));
  assert.ok(operations.includes("opsSearchLoyaltyCustomersDebounced"));
  assert.ok(operations.includes("opsLoyaltyDefaultCustomers"));
});

test("support and deposit pages batch customer email lookup and receipt signing", () => {
  const depositStart = admin.indexOf('searchParams.get("scope") === "deposits"');
  const depositEnd = admin.indexOf('searchParams.get("scope") === "customers"', depositStart + 1);
  assert.ok(depositStart >= 0 && depositEnd > depositStart);
  const deposits = admin.slice(depositStart, depositEnd);
  assert.match(deposits, /admin_customer_email_lookup/);
  assert.doesNotMatch(deposits, /auth\.admin\.getUserById/);
  assert.match(deposits, /createSignedUrls\(/);
  assert.doesNotMatch(deposits, /createSignedUrl\(/);

  const supportStart = admin.indexOf('searchParams.get("scope") === "support"');
  const supportEnd = admin.indexOf('searchParams.get("scope") === "shamcash-control"', supportStart + 1);
  assert.ok(supportStart >= 0 && supportEnd > supportStart);
  const support = admin.slice(supportStart, supportEnd);
  assert.match(support, /admin_customer_email_lookup/);
  assert.doesNotMatch(support, /auth\.admin\.getUserById/);
});


test("orders page resolves customer emails in one batch instead of one Auth request per order", () => {
  const start = admin.indexOf('searchParams.get("scope") === "orders"');
  const end = admin.indexOf('searchParams.get("scope") === "recovery"', start + 1);
  assert.ok(start >= 0 && end > start);
  const handler = admin.slice(start, end);
  assert.match(handler, /admin_customer_email_lookup/);
  assert.doesNotMatch(handler, /auth\.admin\.getUserById/);
  assert.match(handler, /profileByUser/);
  assert.match(handler, /fulfillmentByOrder/);
});
