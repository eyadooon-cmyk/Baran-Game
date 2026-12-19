import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("legacy loyalty customer module is an inert compatibility notice", () => {
  const source = read("../../loyalty-coupons.js");
  assert.match(source, /loadMyRewards/);
  assert.match(source, /قيد التجهيز/);
  assert.doesNotMatch(source, /\.from\(["']customer_loyalty|\.from\(["']loyalty_transactions|\.from\(["']loyalty_tiers|\.rpc\(/);
});

test("customer and admin screens no longer expose legacy loyalty balances", () => {
  const html = read("../../index.html");
  const admin = read("../../admin-operations.js");
  const experience = read("../../customer-experience-suite.js");
  for (const [name, source] of [["index.html", html], ["admin-operations.js", admin], ["customer-experience-suite.js", experience]]) {
    assert.doesNotMatch(source, /customer_loyalty|loyalty_transactions|loyalty_tiers|loyalty_points|loyalty_customers|redeem_loyalty_coupon/, name);
  }
  assert.match(admin, /إيقاف تعديل نقاط النظام القديم/);
});

test("admin edge function does not query or return legacy loyalty data", () => {
  const source = read("../../supabase/functions/baran-admin/index.ts");
  assert.doesNotMatch(source, /customer_loyalty|loyalty_transactions|loyalty_tiers|loyalty_points|loyalty_customers/);
  assert.match(source, /body\.action === "loyalty_adjust"/);
  assert.match(source, /},410\)/);
});

test("legacy adjustment endpoint is rejected and historical migration records remain untouched", () => {
  const source = read("../../supabase/functions/baran-admin/index.ts");
  const migration = read("../../supabase/migrations/20261121190000_pause_legacy_low_value_loyalty_redemption.sql");
  assert.match(source, /تم إيقاف إدارة نقاط برنامج الولاء السابق/);
  assert.match(migration, /REVOKE EXECUTE ON FUNCTION public\.redeem_loyalty_coupon\(\)/);
});


test("BARO manual orders remain outside the automatic-store reward source", () => {
  const sql = read("../../prototypes/baran-club/sql/001_isolated_schema_draft.sql");
  const awardStart = sql.indexOf("create or replace function baran_club_private.award_completed_order");
  assert.notEqual(awardStart, -1, "server-side award function must exist");
  const awardEnd = sql.indexOf("\n$$;", awardStart);
  assert.notEqual(awardEnd, -1, "award function must have a bounded body");
  const awardFunction = sql.slice(awardStart, awardEnd);
  assert.match(awardFunction, /public\.orders/);
  assert.doesNotMatch(awardFunction, /leo_manual_orders|leo_manual_products|baro_manual_create_customer_order/i);
});
