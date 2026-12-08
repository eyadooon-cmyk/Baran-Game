import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const admin = readFileSync(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261201070000_admin_customer_directory_totals.sql", import.meta.url), "utf8");

test("customer directory returns one bounded page and exact global totals", () => {
  const start = admin.indexOf('searchParams.get("scope") === "customers"');
  const end = admin.indexOf('if (req.method === "GET")', start + 1);
  assert.ok(start >= 0 && end > start);
  const scope = admin.slice(start, end);
  assert.match(scope, /const pageSize = 40/);
  assert.match(scope, /\.range\(offset, offset \+ pageSize - 1\)/);
  assert.match(scope, /count: "exact"/);
  assert.match(scope, /admin_customer_directory_totals/);
  assert.match(scope, /pagination: \{ page, page_size: pageSize, total/);
});

test("customer directory never scans all Auth users and computes full order history only for visible IDs", () => {
  const start = admin.indexOf('searchParams.get("scope") === "customers"');
  const end = admin.indexOf('if (req.method === "GET")', start + 1);
  const scope = admin.slice(start, end);
  assert.doesNotMatch(scope, /auth\.admin\.listUsers/);
  assert.match(scope, /auth\.admin\.getUserById\(customerId\)/);
  assert.match(scope, /\.in\("user_id", customerIds\)/);
  assert.match(scope, /current\.count \+= 1/);
  assert.match(scope, /current\.spendUsd \+= Number\(order\.total_price_usd/);
  assert.match(scope, /current\.spendSyp \+= Number\(order\.total_price_syp/);
});

test("customer aggregate totals are admin-checked and service-role only", () => {
  assert.match(migration, /security definer/i);
  assert.match(migration, /Administrator access required/);
  assert.match(migration, /revoke all on function public\.admin_customer_directory_totals\(uuid\) from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.admin_customer_directory_totals\(uuid\) to service_role/i);
  assert.match(migration, /sum\(w\.balance_usd\)/i);
  assert.match(migration, /sum\(w\.balance_syp\)/i);
});

test("customer UI uses remote search and pagination instead of a full local directory", () => {
  assert.match(html, /async function callAdminApi\(method="GET",payload=null,scope=null,options=\{\}\)/);
  assert.match(html, /params\.set\("page",String\(options\.page\|\|1\)\)/);
  assert.match(html, /searchBaranCustomerDirectory\(this\.value\)/);
  assert.match(html, /changeBaranCustomerPage\(page\+1\)/);
  assert.match(html, /renderBaranCustomerDirectory\(result\.customers\|\|\[\],result\.pagination\|\|\{\},result\.stats\|\|\{\}\)/);
});


test("customer directory builds expanded detail rows only when a customer opens their card", () => {
  const start = html.indexOf('const details=document.createElement("div");details.className="customer-directory-details";');
  const end = html.indexOf("const actionRow=", start);
  assert.ok(start >= 0 && end > start);
  const card = html.slice(start, end);
  assert.match(card, /let detailsRendered=false/);
  assert.match(card, /if\(isOpen&&!detailsRendered\)/);
  assert.ok(card.indexOf("if(isOpen&&!detailsRendered)") < card.indexOf("const detailRows=["));
  assert.match(card, /detailsRendered=true/);
  assert.doesNotMatch(html, /function renderBaranUserDirectory\(/);
});
