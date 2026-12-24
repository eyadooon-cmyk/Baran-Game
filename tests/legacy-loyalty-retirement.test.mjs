import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const html = read("../index.html");
const adminLazy = read("../baran-admin-lazy-tools.js");
const experience = read("../customer-experience-suite.js");
const operations = read("../admin-operations.js");
const adminApi = read("../supabase/functions/baran-admin/index.ts");

test("legacy points and coupon UI stays retired while the new BARAN CLUB customer page is reachable", () => {
  assert.match(html, /<section id="rewards"/);
  assert.match(html, /id="baranClubPage"/);
  assert.match(html, /showSection\('rewards',null\)/);
  assert.doesNotMatch(html, /تم إيقاف نظام النقاط والقسائم السابق/);
  assert.doesNotMatch(html, /loyalty-coupons\.js/);
  assert.doesNotMatch(html, /baroCouponCode|baroCouponQuote/);
  assert.doesNotMatch(html, /class="drawer-vip-card"/);
  assert.doesNotMatch(html, /النقاط والمكافآت/);
});

test("legacy loyalty admin entry stays blocked and the new club controls are isolated", () => {
  assert.match(html, /data-admin-panel="baran-club"/);
  assert.match(html, /id="baranClubEnabled"/);
  assert.match(html, /id="baranClubPointsEnabled"/);
  assert.doesNotMatch(html, /data-admin-panel="loyalty"/);
  assert.doesNotMatch(html, /id=["']opsLoyaltyCustomers?["']|id=["']opsLoyaltyStats["']|id=["']opsPoints(?:Delta|Reason)["']/);
  assert.match(adminLazy, /if\(id==="loyalty"\)/);
  assert.match(adminLazy, /id==="baran-club"\?"baran-club-controls"/);
  assert.doesNotMatch(experience, /الولاء والنقاط|loyalty_customers|loyalty_points/);
  assert.doesNotMatch(adminApi, /admin_adjust_loyalty|customer_loyalty|loyalty_customers|loyalty_points|loyalty_adjust/);
  assert.doesNotMatch(operations, /renderOpsLoyalty\(data\.customers\|\|/);
});
