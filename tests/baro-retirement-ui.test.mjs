import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const html = read("index.html");
const moduleLoader = read("baran-admin-module-loader.js");
const lazyTools = read("baran-admin-lazy-tools.js");
const community = read("community.js");
const assistantCss = read("baran-ai-assistants-readable.css");
const assistant = read("supabase/functions/baran-assistant/index.ts");
const adminAssistant = read("supabase/functions/baran-admin-assistant/index.ts");
const adminOffline = read("supabase/functions/baran-admin-offline/index.ts");
const financeReport = read("supabase/functions/baran-finance-report/index.ts");

test("retired BARO customer and admin panels are absent from active HTML", () => {
  assert.doesNotMatch(html, /id="manualGames"|id="baroManual"|data-admin-panel="baro(?:-orders|-finance)?"/);
  assert.doesNotMatch(html, /showAdminPanel\(['"]baro(?:-orders|-finance)?['"]\)/);
  assert.doesNotMatch(html, /baroManual|manualGames|baroFinanceHubCard/);
});

test("BARO lazy modules and panel handlers are no longer reachable", () => {
  assert.doesNotMatch(moduleLoader, /baro\.js|baro-management\.js|baro-orders|baro-finance/);
  assert.doesNotMatch(lazyTools, /baro-finance|baro-orders|loadBaroAdmin|loadBaroFinanceWorkspace/);
});

test("active customer/admin entry points no longer call BARO-only Edge Functions", () => {
  for (const [name, source] of [
    ["storefront HTML", html],
    ["admin module loader", moduleLoader],
    ["admin lazy tools", lazyTools],
    ["customer notifications", community],
    ["customer assistant", assistant],
    ["shared admin assistant", adminAssistant],
    ["offline admin report", adminOffline],
    ["shared finance report", financeReport]
  ]) {
    assert.doesNotMatch(source, /baran-baro-manual|baro-ai-admin|baro-ai\b|leo_manual_|baro_manual_/, name);
  }
});

test("legacy BARO notifications no longer navigate to removed panels", () => {
  assert.doesNotMatch(community, /leo_manual_order|baroManual|baro-orders/);
  assert.match(community, /const isOrderTarget=/);
});

test("retired BARO-only CSS is absent without changing shared BARAN assistant styles", () => {
  assert.doesNotMatch(html, /baro-ai-widget|baroCustomerCatalog|baro-catalog-premium|baran-shipping-manual|baran-baro-status/);
  assert.doesNotMatch(assistantCss, /baro-ai-(?:messages|bubble|form)/);
  assert.match(assistantCss, /\.ai-assistant-messages/);
  assert.match(assistantCss, /\.ai-chat-message/);
});

test("automatic game stores, HomsCard workspace, and generic finance remain", () => {
  assert.match(html, /id="pubgStore"/);
  assert.match(html, /id="freeFireStore"/);
  assert.match(html, /id="homscardHubSection"/);
  assert.match(html, /data-admin-panel="finance"/);
  assert.match(html, /لم يتم ربط القسائم بمسار الشحن الآلي/);
  assert.match(html, /أرصدة النقاط والقسائم محفوظة دون تغيير/);
  const couponNotice = html.split('<section class="baran-club-admin-coupon">')[1]?.split("</section>")[0] ?? "";
  assert.doesNotMatch(couponNotice, /BARO|بارو/i);
  assert.match(couponNotice, /لا يوجد مسار شراء مدعوم للقسائم حالياً/);
  assert.match(moduleLoader, /homscard:/);
  assert.match(lazyTools, /if\(id==="homscard"\)/);
});
