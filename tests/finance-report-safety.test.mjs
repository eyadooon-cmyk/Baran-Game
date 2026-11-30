import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const edge = readFileSync(new URL("../supabase/functions/baran-finance-report/index.ts", import.meta.url), "utf8");
const client = readFileSync(new URL("../admin-assistant.js", import.meta.url), "utf8");

test("financial report authenticates the user and administrator before financial reads", () => {
  const auth = edge.indexOf("auth.getUser(token)");
  const admin = edge.indexOf('admin.rpc("admin_is_user"');
  const read = edge.indexOf('admin.from("orders")');
  assert.ok(auth >= 0 && admin > auth && read > admin);
  assert.match(edge, /isAdmin !== true/);
});

test("financial report is read-only and has no wallet, order, supplier or finance mutations", () => {
  assert.match(edge, /read_only: true/);
  assert.doesNotMatch(edge, /\.insert\(|\.update\(|\.upsert\(|\.delete\(/);
  assert.doesNotMatch(edge, /create_order|\/order\.php|wallet.*(charge|debit)|refund/i);
});

test("financial report keeps USD and SYP separate and isolates BARO", () => {
  assert.match(edge, /const bookedSales = emptyTotals\(\), confirmedSales = emptyTotals\(\)/);
  assert.match(edge, /const supplierCosts = emptyTotals\(\)/);
  assert.match(edge, /const recordedExpenses = emptyTotals\(\)/);
  assert.match(edge, /BARO اليدوي — حساب منفصل لا يدخل في إجمالي المتجر العام/);
  assert.match(edge, /لا يوجد تحويل بين USD وSYP/);
});

test("financial analysis bypasses the legacy action classifier and calls its dedicated endpoint", () => {
  assert.match(client, /function isFinancialReadOnlyQuery\(command\)/);
  assert.match(client, /if \(isFinancialReadOnlyQuery\(clean\)\)/);
  assert.match(client, /functions\/v1\/baran-finance-report/);
  assert.match(client, /السجلات/);
});

test("financial report includes only the new financial cycle and excludes legacy audit history", () => {
  assert.match(edge, /const REPORT_START = "2026-11-30T00:00:00\+03:00"/);
  assert.match(edge, /admin\.from\("orders"\)[^\n]*\.gte\("created_at", REPORT_START\)/);
  assert.match(edge, /admin\.from\("leo_manual_orders"\)[^\n]*\.gte\("created_at", REPORT_START\)/);
  assert.match(edge, /admin\.from\("admin_finance_entries"\)[^\n]*\.gte\("created_at", REPORT_START\)/);
  assert.match(edge, /admin\.from\("baro_manual_finance_entries"\)[^\n]*\.gte\("created_at", REPORT_START\)/);
  assert.doesNotMatch(edge, /admin\.from\("admin_audit_log"\)/);
  assert.match(edge, /كل ما قبل بداية الدورة مستبعد من الحسابات/);
});
