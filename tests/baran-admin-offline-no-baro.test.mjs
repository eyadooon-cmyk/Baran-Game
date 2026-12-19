import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const source = readFileSync("supabase/functions/baran-admin-offline/index.ts", "utf8");

test("shared offline admin report has no retired BARO database dependencies", () => {
  assert.doesNotMatch(source, /leo_manual_|baro_manual_|manual_orders|baroFinance|BARO اليدوي/);
});

test("shared offline admin report keeps automatic orders and fulfillment visibility", () => {
  assert.match(source, /from\("orders"\)/);
  assert.match(source, /from\("order_fulfillment"\)/);
  assert.match(source, /const orders=\[\.\.\.baseOrders\]/);
  assert.match(source, /متابعة الطلبات — المصدر التلقائي/);
});

test("shared offline admin report preserves support, deposits, wallet, and loyalty reads", () => {
  for (const table of [
    "customer_feedback",
    "baran_guest_support_tickets",
    "deposit_requests",
    "wallet_transactions",
    "customer_loyalty",
    "loyalty_coupons",
    "loyalty_transactions",
  ]) {
    assert.ok(source.includes(`from("${table}")`), `missing preserved read: ${table}`);
  }
});

test("shared offline admin report remains read-only for business operations", () => {
  assert.match(source, /mode:"offline_readonly"/);
  assert.match(source, /لا تعديل منتجات أو طلبات أو موردين/);
  assert.doesNotMatch(source, /rpc\("(?:baro_|admin_review_deposit|wallet_credit)/);
});
