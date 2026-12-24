import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const html = read("../index.html");
const adminLazy = read("../baran-admin-lazy-tools.js");
const experience = read("../customer-experience-suite.js");
const operations = read("../admin-operations.js");
const adminApi = read("../supabase/functions/baran-admin/index.ts");

test("retired customer points and coupon screens are no longer reachable", () => {
  assert.doesNotMatch(html, /id="rewards"/);
  assert.doesNotMatch(html, /loyalty-coupons\.js/);
  assert.doesNotMatch(html, /baroCouponCode|baroCouponQuote/);
  assert.doesNotMatch(html, /class="drawer-vip-card"/);
  assert.doesNotMatch(html, /النقاط والمكافآت/);
  assert.match(html, /if\(id==="rewards"\)/);
});

test("legacy loyalty admin entry points are blocked and not rendered", () => {
  assert.match(html, /data-admin-panel="loyalty"/);
  assert.match(html, /النقاط والقسائم القديمة متوقفة/);
  // Check rendered DOM hooks, not inert getElementById references in the shared admin router.
  assert.doesNotMatch(html, /id=["']opsLoyaltyCustomers?["']|id=["']opsLoyaltyStats["']|id=["']opsPoints(?:Delta|Reason)["']/);
  assert.doesNotMatch(html, /class="[^"]*baran-club-admin-hub-card[^"]*"/);
  assert.match(adminLazy, /if\(id==="loyalty"\)/);
  assert.doesNotMatch(experience, /الولاء والنقاط|loyalty_customers|loyalty_points/);
  assert.doesNotMatch(adminApi, /admin_adjust_loyalty|customer_loyalty|loyalty_customers|loyalty_points|loyalty_adjust/);
  assert.doesNotMatch(operations, /renderOpsLoyalty\(data\.customers\|\|/);
});
