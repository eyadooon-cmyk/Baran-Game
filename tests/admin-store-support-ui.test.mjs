import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const loader = readFileSync(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../admin-store-support-ui.css", import.meta.url), "utf8");
const guestAdmin = readFileSync(new URL("../baran-guest-support-admin.js", import.meta.url), "utf8");

test("admin UI polish stylesheet loads after feature styles through the authorized loader", () => {
  const feature = html.indexOf('baran-homscard-instant-apps-20261127-v3.css');
  const visual = html.indexOf('baran-visual-consistency-20261129.css');
  const adminStylesStart = loader.indexOf("const styles=[");
  const customerAdmin = loader.indexOf("customer-admin-redesign.css", adminStylesStart);
  const polish = loader.indexOf("admin-store-support-ui.css", adminStylesStart);
  const stylesEnd = loader.indexOf("];", adminStylesStart);
  assert.ok(feature >= 0 && visual > feature && adminStylesStart >= 0 && customerAdmin > adminStylesStart && polish > customerAdmin && polish < stylesEnd);
  assert.ok(loader.includes("admin-store-support-ui.css?v=20261222-security-notice-redesign-v2"));
  assert.ok(!html.includes("admin-store-support-ui.css"));
});

test("HomsCard provider panel does not override its responsive grid with inline display", () => {
  const panel = html.match(/<div[^>]*id="homscardProviderPanel"[^>]*>/)?.[0] || "";
  assert.ok(panel);
  assert.doesNotMatch(panel, /display\s*:\s*block\s*!important/i);
  assert.match(css, /#homscardProviderPanel\s*\{[^}]*display:grid!important/s);
});

test("HomsCard actions use a responsive, non-overlapping grid", () => {
  assert.match(css, /#homscardProviderPanel #opsHomsLaunchActions/);
  assert.match(css, /grid-template-columns:1fr!important/);
  assert.match(css, /min-height:54px!important/);
});

test("admin assistant and direct chat have readable conversation and composer areas", () => {
  assert.match(css, /#baranAdminAssistant #baranAdminAssistantMessages/);
  assert.match(css, /#baranAdminAssistant #baranAdminAssistantForm/);
  assert.match(css, /\.support-conversation-messages/);
  assert.match(css, /\.support-conversation-compose textarea/);
  assert.match(css, /#customerSupportConversation/);
});

test("communication center tabs and notification panes use the full responsive workspace", () => {
  assert.match(css, /#baranCommunicationCenter \.bcc-tabs/);
  assert.match(css, /#baranCommunicationCenter \.bcc-pane/);
  assert.match(css, /grid-template-columns:1fr!important/);
});

test("guest support replies and history are expanded and responsive", () => {
  assert.match(css, /\.baran-guest-admin-card textarea/);
  assert.match(css, /#baranGuestAdminThreadModal>section/);
  assert.match(css, /#admin \.admin-subpanel/);
  assert.doesNotMatch(css, /#adminPanel \.admin-subpanel|#baranChatApp \.bcp-/);
  assert.match(css, /\.baran-guest-admin-actions/);
});

test("changes remain presentation-only and do not alter purchase or finance handlers", () => {
  assert.doesNotMatch(css, /fetch\s*\(|\.from\s*\(|createOrder|wallet|supplier_prepare/i);
});

test("support conversation history overrides the obsolete 170px inline height", () => {
  assert.match(html, /\.support-conversation-messages\{[^}]*min-height:280px/);
  assert.match(html, /\.support-conversation-messages\{[^}]*height:clamp\(280px,48vh,520px\)/);
  assert.doesNotMatch(html, /\.support-conversation-messages\{[^}]*min-height:170px/);
  assert.match(html, /@media\(max-width:680px\)\{\.support-conversation-messages\{height:42vh;min-height:250px/);
});


test("guest support search filters the already loaded ticket list without another network request", () => {
  const handler = guestAdmin.split("search.oninput=()=>{")[1]?.split("};")[0] || "";
  assert.ok(handler, "guest support search handler must exist");
  assert.ok(handler.includes("searchText=search.value.trim().toLowerCase()"));
  assert.ok(handler.includes("render(lastTickets)"));
  assert.equal(handler.includes("load("), false);
  assert.ok(guestAdmin.includes("const filtered=lastTickets.filter"));
});

test("visual audit remediation stylesheet is loaded after admin feature styles", () => {
  assert.ok(loader.includes("admin-visual-audit-remediation.css?v=20261210-homscard-promo-touch-v1"));
  assert.ok(loader.indexOf("admin-visual-audit-remediation.css") > loader.indexOf("admin-store-support-ui.css"));
});

test("HomsCard provider panel no longer clips descendants", () => {
  assert.match(css, /#homscardProviderPanel\s*\{[^}]*display:grid!important/s);
  const remediation = readFileSync(new URL("../admin-visual-audit-remediation.css", import.meta.url), "utf8");
  assert.match(remediation, /#homscardProviderPanel\s*\{[^}]*overflow:visible!important/s);
});

test("promotion product checkboxes have a full-size mobile tap target", () => {
  const remediation = readFileSync(new URL("../admin-visual-audit-remediation.css", import.meta.url), "utf8");
  assert.match(remediation, /#promoCouponProducts label/);
  assert.match(remediation, /#promoCampaignProducts label/);
  assert.match(remediation, /min-height:48px!important/);
  assert.match(remediation, /width:22px!important/);
  assert.match(remediation, /height:22px!important/);
});


test("security audit entries are compact, expandable, and paginated without changing audit data", () => {
  const operations = readFileSync(new URL("../admin-operations.js", import.meta.url), "utf8");
  const start = operations.indexOf("function renderOpsAuditLog(rows){");
  const end = operations.indexOf("\n\n/* BARAN promotions manager", start);
  assert.ok(start >= 0 && end > start);
  const renderer = operations.slice(start, end);
  assert.match(renderer, /initialCount=5/);
  assert.match(renderer, /pageSize=20/);
  assert.match(renderer, /fieldLabels/);
  assert.match(renderer, /displayValue/);
  assert.match(renderer, /لا توجد تفاصيل إضافية مسجلة/);
  assert.doesNotMatch(renderer, /JSON\.stringify\(item\.details/);
  assert.doesNotMatch(renderer, /JSON\.stringify\(item\.details\)\)/);
  assert.match(renderer, /السابق/);
  assert.match(renderer, /التالي/);
  assert.match(css, /#opsAuditLog \.ops-audit-payload[\s\S]*?white-space:pre-wrap/);
  assert.match(css, /overflow-wrap:anywhere/);
});

test("admin notification cards wrap long Arabic and identifier text on narrow screens", () => {
  assert.match(css, /#adminNotifications \.baran-admin-notice-title strong[\s\S]*?overflow-wrap:anywhere/);
  assert.match(css, /#adminNotifications \.baran-admin-notice-body[\s\S]*?word-break:break-word/);
  assert.match(css, /Keep audit and notification layouts fluid at every viewport/);
  assert.match(css, /#adminNotifications \.baran-admin-notice-body/);
});

test("security audit log and admin notifications have separate accessible tabs", () => {
  assert.match(html, /id="securityAuditLogPane"[^>]*role="tabpanel"/);
  assert.match(html, /id="securityNotificationsPane"[^>]*role="tabpanel"/);
  assert.match(html, /data-security-audit-tab="audit"/);
  assert.match(html, /data-security-audit-tab="notifications"/);
  assert.match(html, /function switchSecurityAuditTab\(tab\)/);
  assert.match(html, /securityAuditLogPane[\s\S]*?securityNotificationsPane/);
});


test("security audit rendering tolerates a scoped load without the full dashboard customer context", () => {
  const operations = readFileSync(new URL("../admin-operations.js", import.meta.url), "utf8");
  const start = operations.indexOf("function renderOpsAuditLog(rows){");
  const end = operations.indexOf("\n\n/* BARAN promotions manager", start);
  assert.ok(start >= 0 && end > start);
  const renderer = operations.slice(start, end);
  assert.match(renderer, /latestBaranOperations\?\.customers\|\|\[\]/);
  assert.doesNotMatch(renderer, /latestBaranOperations\.customers/);
});


test("order finance audit details preserve USD and SYP values", () => {
  const operations = readFileSync(new URL("../admin-operations.js", import.meta.url), "utf8");
  const start = operations.indexOf("function renderOpsAuditLog(rows){");
  const end = operations.indexOf("\n\n/* BARAN promotions manager", start);
  assert.ok(start >= 0 && end > start);
  const renderer = operations.slice(start, end);
  assert.match(renderer, /syp_cost:"تكلفة الطلب بالليرة السورية الجديدة"/);
  assert.match(renderer, /syp_sale:"سعر بيع الطلب بالليرة السورية الجديدة"/);
  assert.match(renderer, /usd_cost:"تكلفة الطلب بالدولار الأمريكي"/);
  assert.match(renderer, /usd_sale:"سعر بيع الطلب بالدولار الأمريكي"/);
  assert.match(renderer, /opsMoney\(value,"SYP"\)\+" جديدة"/);
  assert.match(renderer, /opsMoney\(value,"USD"\)/);
  assert.match(renderer, /const keys=Object\.keys\(payload\)\.filter\(key=>!\["id","admin_id","actor_id","user_id"\]\.includes\(key\)\);/);
  assert.doesNotMatch(renderer, /hasUsdCost|payload\.currency==="USD"/);
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const depositCurrency = html.match(/<select id="depositCurrency">([\s\S]*?)<\/select>/)?.[1] || "";
  assert.match(depositCurrency, /value="SYP" selected/);
  assert.doesNotMatch(depositCurrency, /USD|دولار/);
});

test("customer wallet and top-up UI expose Syrian pounds only", () => {
  const walletBalances = html.match(/<div class="wallet-balances"[^>]*>([\s\S]*?)<\/div>\s*<div class="wallet-actions">/)?.[1] || "";
  const drawer = html.slice(html.indexOf('class="drawer-balance-card"'), html.indexOf('class="drawer-vip-card"'));
  assert.match(walletBalances, /id="syp"/);
  assert.doesNotMatch(walletBalances, /USD|دولار|id="usd"|wallet-usd/);
  assert.match(html, /رصيدك بالليرة السورية الجديدة، بواجهة أوضح وتجربة أسهل/);
  assert.match(drawer, /drawerSypBalance/);
  assert.doesNotMatch(drawer, /USD|دولار|drawerUsdBalance/);
  const deposit = html.match(/<select id="depositCurrency">([\s\S]*?)<\/select>/)?.[1] || "";
  assert.match(deposit, /value="SYP"/);
  assert.doesNotMatch(deposit, /USD|دولار/);
  const baroCurrency = html.match(/<select id="baroWalletCurrency">([\s\S]*?)<\/select>/)?.[1] || "";
  assert.match(baroCurrency, /value="SYP" selected/);
  assert.doesNotMatch(baroCurrency, /USD|دولار/);
  const walletLoader = html.slice(html.indexOf("async function loadWallet(){"), html.indexOf("let baranNotificationSelectedCustomer"));
  assert.match(walletLoader, /select\("balance_syp"\)/);
  assert.doesNotMatch(walletLoader, /balance_usd|drawerUsdBalance|homeWalletUsd/);
});


test("general finance restores the three distinct exchange-rate references", () => {
  const pricing = readFileSync(new URL("../finance-pricing.js", import.meta.url), "utf8");
  assert.match(pricing, /payload\?\.exchange_rate/);
  assert.match(pricing, /سعر الصرف العام المحفوظ في إعدادات المتجر/);
  assert.match(pricing, /سعر السوق الفعلي المستخدم لحساب التكلفة/);
  assert.match(pricing, /سعر الحماية المعتمد للبيع/);
  assert.match(pricing, /live_market_exchange_rate/);
});

test("retired BARO customer and admin surfaces stay hidden and unreachable", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /\[data-admin-panel\^="baro"\]/);
  assert.match(html, /\[data-admin-search\*="baro" i\]/);
  assert.match(html, /if\(id==="manualGames"\|\|id==="baroManual"\)return;/);
  assert.doesNotMatch(html, /مالية BARO اليدوي لها دفتر مستقل/);
  assert.doesNotMatch(html, /مالية BARO اليدوي منفصلة/);
  assert.match(html, /\.baran-club-admin-coupon\{display:none!important\}/);
});


test("scoped finance API includes the stored general exchange rate", () => {
  const admin = readFileSync(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
  const financeScope = admin.slice(admin.indexOf('searchParams.get("scope") === "finance"'), admin.indexOf('searchParams.get("scope") === "overview"'));
  assert.match(financeScope, /select\("exchange_rate,market_exchange_rate,fx_buffer_percent/);
  assert.match(financeScope, /exchange_rate: Number\(settings\.exchange_rate\)/);
});

test("legacy BARO notification links do not reopen the retired workspace", () => {
  const community = readFileSync(new URL("../community.js", import.meta.url), "utf8");
  const legacyRoute = community.slice(community.indexOf("Retired manual-order notifications"), community.indexOf("Dedicated admin order route"));
  assert.match(legacyRoute, /showAdminPanel\("security"\)/);
  assert.doesNotMatch(legacyRoute, /baro-orders|baroAdminOrders/);
});


test("general finance fetches linked supplier products in bounded batches", () => {
  const admin = readFileSync(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
  const financeScope = admin.slice(admin.indexOf('searchParams.get("scope") === "finance"'), admin.indexOf('searchParams.get("scope") === "overview"'));
  assert.match(financeScope, /offset \+= 100/);
  assert.match(financeScope, /productIds\.slice\(offset, offset \+ 100\)/);
  assert.match(financeScope, /products\.push\(\.\.\.\(linkedProducts\.data \?\? \[\]\)\)/);
});

test("new general treasury and manual finance entries are USD-only", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const treasuryCurrency = html.match(/<input type="hidden" id="treasuryCurrency" value="USD">/)?.[0] || "";
  const financeCurrency = html.match(/<input type="hidden" id="financeCurrency" value="USD">/)?.[0] || "";
  assert.ok(treasuryCurrency);
  assert.ok(financeCurrency);
  assert.match(html, /الحركات الجديدة في الخزينة تُسجّل بالدولار الأمريكي \(USD\) فقط/);
  assert.match(html, /الحركات المالية الداخلية بالدولار الأمريكي \(USD\)/);
  assert.match(html, /تبقى الحركات التاريخية كما سُجلت/);
  const admin = readFileSync(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
  const treasuryAction = admin.slice(admin.indexOf('body.action === "treasury_add"'), admin.indexOf('body.action === "finance_add"'));
  const financeAction = admin.slice(admin.indexOf('body.action === "finance_add"'), admin.indexOf("if (!body.request_id"));
  assert.match(treasuryAction, /body\.currency !== "USD"/);
  assert.match(financeAction, /body\.currency !== "USD"/);
  assert.doesNotMatch(treasuryAction, /\["USD",\s*"SYP"\]/);
  assert.doesNotMatch(financeAction, /\["USD",\s*"SYP"\]/);
});
