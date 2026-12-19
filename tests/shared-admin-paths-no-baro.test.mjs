import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const assistant = readFileSync("supabase/functions/baran-admin-assistant/index.ts", "utf8");
const finance = readFileSync("supabase/functions/baran-finance-report/index.ts", "utf8");
const offline = readFileSync("supabase/functions/baran-admin-offline/index.ts", "utf8");

test("shared admin assistant has no retired BARO manual data dependencies", () => {
  assert.doesNotMatch(assistant, /leo_manual_|baro_manual_|recent_baro_manual_orders|baro_manual_sales/);
});

test("shared admin assistant keeps automatic orders, finance, support, deposits and wallet context", () => {
  for (const token of [
    'from("orders")',
    'from("order_fulfillment")',
    'from("customer_feedback")',
    'from("deposit_requests")',
    'from("wallet_transactions")',
    'rpc("admin_finance_data"',
    'rpc("admin_finance_product_report"',
  ]) assert.ok(assistant.includes(token), `missing preserved admin assistant path: ${token}`);
});

test("shared finance report reads only automatic orders and generic finance ledger", () => {
  assert.doesNotMatch(finance, /leo_manual_|baro_manual_/);
  assert.match(finance, /from\("orders"\)/);
  assert.match(finance, /from\("order_fulfillment"\)/);
  assert.match(finance, /from\("admin_finance_entries"\)/);
  assert.match(finance, /read_only: true/);
});

test("shared offline report and finance paths remain read-only", () => {
  assert.doesNotMatch(offline, /leo_manual_|baro_manual_/);
  assert.match(offline, /mode:"offline_readonly"/);
  assert.match(finance, /🔒 قراءة فقط/);
});
