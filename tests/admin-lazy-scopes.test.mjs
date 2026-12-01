import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const admin = await readFile(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");

test("admin finance panel requests only the finance scope", () => {
  assert.ok(index.includes('id==="finance"?"finance":(id==="support"||id==="financial-support")?"support":id==="recovery"?"recovery":"all"'));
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

test("orders and deposits keep separate read-only scopes", () => {
  assert.match(admin, /searchParams\.get\("scope"\) === "orders"/);
  assert.match(admin, /searchParams\.get\("scope"\) === "deposits"/);
  assert.match(index, /callAdminApi\("GET",null,"orders"\)/);
  assert.match(index, /callAdminApi\("GET",null,"deposits"\)/);
});
