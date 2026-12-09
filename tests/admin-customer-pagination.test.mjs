import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const admin = readFileSync(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261201070000_admin_customer_directory_totals.sql", import.meta.url), "utf8");
const pageEnrichmentMigration = readFileSync(new URL("../supabase/migrations/20261208194500_admin_customer_directory_page_enrichment.sql", import.meta.url), "utf8");

test("customer directory returns one bounded page and exact global totals", () => {
  const start = admin.indexOf('searchParams.get("scope") === "customers"');
  const end = admin.indexOf('if (req.method === "GET")', start + 1);
  assert.ok(start >= 0 && end > start);
  const scope = admin.slice(start, end);
  assert.match(scope, /const pageSize = 20/);
  assert.match(scope, /\.range\(offset, offset \+ pageSize - 1\)/);
  assert.match(scope, /count: "exact"/);
  assert.match(scope, /admin_customer_directory_totals/);
  assert.match(scope, /pagination: \{ page, page_size: pageSize, total/);
});

test("customer directory uses one database aggregate instead of downloading full order history and calling Auth per customer", () => {
  const start = admin.indexOf('searchParams.get("scope") === "customers"');
  const end = admin.indexOf('if (req.method === "GET")', start + 1);
  const scope = admin.slice(start, end);
  assert.doesNotMatch(scope, /auth\.admin\.listUsers/);
  assert.doesNotMatch(scope, /auth\.admin\.getUserById\(customerId\)/);
  assert.doesNotMatch(scope, /admin\.from\("orders"\)/);
  assert.match(scope, /admin\.rpc\("admin_customer_directory_page_enrichment"/);
  assert.match(scope, /customerEnrichmentByUser\.get\(profile\.id\)/);
  assert.match(scope, /Number\(enrichment\?\.order_count \?\? 0\)/);
  assert.match(scope, /Number\(enrichment\?\.lifetime_spend_usd \?\? 0\)/);
  assert.match(scope, /last_activity_at: enrichment\?\.last_seen_at/);
  assert.match(scope, /push_subscription_count: Number\(enrichment\?\.push_subscription_count \?\? 0\)/);
  assert.doesNotMatch(scope, /for\s*\(let from = 0/);
  assert.doesNotMatch(scope, /from\("baran_push_subscriptions"\)/);
  assert.doesNotMatch(scope, /from\("customer_presence"\)/);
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


test("customer page enrichment aggregates complete order history behind a bounded admin-only RPC", () => {
  assert.match(pageEnrichmentMigration, /create index if not exists orders_customer_directory_user_created_idx/i);
  assert.match(pageEnrichmentMigration, /create or replace function public\.admin_customer_directory_page_enrichment/i);
  assert.match(pageEnrichmentMigration, /security definer/i);
  assert.match(pageEnrichmentMigration, /auth\.users/i);
  assert.match(pageEnrichmentMigration, /auth\.identities/i);
  assert.match(pageEnrichmentMigration, /left join lateral[\s\S]*public\.orders/i);
  assert.match(pageEnrichmentMigration, /count\(\*\)/i);
  assert.match(pageEnrichmentMigration, /sum\(o\.total_price_usd\)/i);
  assert.match(pageEnrichmentMigration, /sum\(o\.total_price_syp\)/i);
  assert.match(pageEnrichmentMigration, /max\(o\.created_at\)/i);
  assert.match(pageEnrichmentMigration, /public\.customer_presence/i);
  assert.match(pageEnrichmentMigration, /public\.baran_push_subscriptions/i);
  assert.match(pageEnrichmentMigration, /push_subscription_count bigint/i);
  assert.match(pageEnrichmentMigration, /last_seen_at timestamptz/i);
  assert.match(pageEnrichmentMigration, /create index if not exists baran_push_subscriptions_user_id_idx/i);
  assert.match(pageEnrichmentMigration, /cardinality\(p_customer_ids\)[\s\S]*> 50/i);
  assert.match(pageEnrichmentMigration, /Administrator access required/i);
  assert.match(pageEnrichmentMigration, /grant execute on function public\.admin_customer_directory_page_enrichment\(uuid, uuid\[\]\) to service_role/i);
  assert.match(pageEnrichmentMigration, /create index if not exists customer_loyalty_positive_updated_at_idx[\s\S]*where points_balance > 0/i);
  assert.match(pageEnrichmentMigration, /create or replace function public\.admin_customer_email_lookup/i);
  assert.match(pageEnrichmentMigration, /create or replace function public\.admin_customer_loyalty_summary/i);
  assert.match(pageEnrichmentMigration, /grant execute on function public\.admin_customer_email_lookup\(uuid, uuid\[\]\) to service_role/i);
  assert.match(pageEnrichmentMigration, /grant execute on function public\.admin_customer_loyalty_summary\(uuid\) to service_role/i);
});
