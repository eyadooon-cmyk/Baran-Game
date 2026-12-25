import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migrationPath = new URL("../../supabase/migration-recovery/candidates/20261225165317_baran_club_tier_profit_ledger_phase1.sql", import.meta.url);
const migration = await readFile(migrationPath, "utf8");
const edge = await readFile(new URL("../../supabase/functions/baran-club-public/index.ts", import.meta.url), "utf8");
const customerUi = await readFile(new URL("../../baran-club-live.js", import.meta.url), "utf8");
const adminUi = await readFile(new URL("../../baran-club-admin-controls.js", import.meta.url), "utf8");
const adminEdge = await readFile(new URL("../../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");

test("phase one stores the owner-approved five-tier policy only in the private policy table", () => {
  for (const [code, label, amount] of [
    ["bronze", "BRONZE", "0"],
    ["silver", "SILVER", "10000"],
    ["gold", "GOLD", "25000"],
    ["platinum", "PLATINUM", "50000"],
    ["diamond_vip", "DIAMOND VIP", "100000"],
  ]) {
    assert.match(migration, new RegExp("'" + code + "','" + label + "'," + amount + ","));
  }
  assert.match(migration, /private\.baran_club_tier_policy/);
  assert.match(migration, /baran-club-tiers-v1-2026-12-25/);
  assert.equal((migration.match(/create or replace function/g) || []).length, 6);
  assert.equal((migration.match(/create table if not exists/g) || []).length, 3);
});

test("only post-activation completion transitions can create immutable initial profit events", () => {
  assert.match(migration, /add column if not exists completed_at timestamptz/i);
  assert.match(migration, /order_completed_at_cannot_be_backfilled/);
  assert.match(migration, /order_completed_at_is_immutable/);
  assert.match(migration, /after update of status on public\.orders/i);
  assert.match(migration, /old\.status is distinct from new\.status/);
  assert.match(migration, /v_order\.completed_at < v_control\.activated_at/);
  assert.match(migration, /a\.details #>> '\{after,club_enabled\}'/);
  assert.match(migration, /for share/);
  assert.match(migration, /unique \(order_id, policy_version\)/i);
  assert.match(migration, /initial:' \|\| v_order\.id::text \|\| ':' \|\| v_policy_version/);
  assert.match(migration, /baran_club_profit_events_immutable/);
  assert.ok(migration.includes("extensions.digest(v_evidence::text, 'sha256')"));
  assert.ok(migration.includes("evidence_digest text not null check (evidence_digest ~ '^[0-9a-f]{64}$')"));
  assert.match(migration, /before update or delete on private\.baran_club_profit_events/i);
});

test("profit posting fails closed on payment, finance, refund, supplier, and FX evidence", () => {
  for (const fragment of [
    "original_customer_payment_missing_duplicated_or_mismatched",
    "original_paid_wallet_intent_missing_duplicated_or_mismatched",
    "refund_or_reversal_evidence_requires_review",
    "finance_sale_snapshots_missing_duplicated_or_unsupported",
    "new_order_linked_direct_cost_requires_policy_review",
    "legacy_unverified_supplier_fx_provenance",
    "supplier_fx_source_snapshot_mismatch",
    "supplier_cost_finance_snapshot_mismatch",
    "automatic_supplier_product_link_missing",
    "product_identity_or_automatic_catalog_group_missing",
  ]) assert.ok(migration.includes(fragment), "missing fail-closed reason: " + fragment);

  assert.match(migration, /case when v_product\.category = 'telecom' then 8 else 2 end/i);
  assert.match(migration, /interval '8 hours'/i);
  assert.match(migration, /interval '24 hours'/i);
  assert.match(migration, /v_finance_total_count <> 2/);
  assert.match(migration, /source_updated_at is null/);
  assert.match(migration, /sell_new is null/);
  assert.match(migration, /> 0\.02/);
  assert.match(migration, /round\(\(v_fx_a\.sell_new \+ v_fx_b\.sell_new\) \/ 2, 6\)/);
});

test("private ledger is append-only and not directly accessible to client or service roles", () => {
  assert.match(migration, /alter table private\.baran_club_profit_events enable row level security/i);
  assert.match(migration, /revoke all on table private\.baran_club_tier_policy,[\s\S]*from public, anon, authenticated, service_role/i);
  assert.match(migration, /revoke all on function private\.baran_club_try_record_profit\(uuid\)[\s\S]*from public, anon, authenticated, service_role/i);
  assert.match(migration, /grant execute on function public\.baran_club_my_membership\(\)[\s\S]*to authenticated/i);
  assert.match(migration, /revoke all on function public\.baran_club_my_membership\(\)[\s\S]*from public, anon, service_role/i);
});

test("customer membership read returns tier identity without money or thresholds", () => {
  const start = migration.indexOf("create or replace function public.baran_club_my_membership()");
  const body = migration.slice(start);
  assert.ok(start >= 0);
  assert.match(body, /auth\.uid\(\)/);
  assert.match(body, /sum\(e\.signed_profit_syp\)/);
  assert.match(body, /greatest\(v_as_of - interval '365 days', v_control\.activated_at\)/);
  assert.match(body, /'tier_code'/);
  assert.match(body, /'tier_label'/);
  assert.doesNotMatch(body, /'profit_syp'|'net_profit_syp'|'threshold_profit_syp'/);
  assert.match(edge, /userClient\.rpc\("baran_club_my_membership"\)/);
  assert.match(edge, /membership = \{ active: true, tier_code: membershipData\.tier_code \}/);
});

test("customer UI renders verified tier names and never exposes internal threshold amounts", () => {
  assert.match(customerUi, /renderVerifiedMembership/);
  assert.match(customerUi, /data\.membership\.tier_code/);
  assert.match(customerUi, /"DIAMOND VIP"/);
  assert.match(customerUi, /"مستواك الحالي"/);
  assert.match(customerUi, /"النقاط"/);
  assert.match(customerUi, /"المرحلة الأولى مخصصة للمستويات فقط\."/);
  assert.doesNotMatch(customerUi, /10,?000|25,?000|50,?000|100,?000/);
  assert.doesNotMatch(customerUi, /10000|25000|50000|100000/);
});


test("phase one enforces points disabled in database, admin API, and admin UI", () => {
  assert.match(migration, /check \(points_enabled = false\) not valid/i);
  assert.match(edge, /points_enabled: false/);
  assert.match(adminEdge, /if \(body\.points_enabled\)[\s\S]*النقاط مؤجلة في المرحلة الأولى/);
  assert.match(adminUi, /points\.disabled = true/);
  assert.match(adminUi, /points_enabled: false/);
});


test("posted order evidence cannot be silently rewritten after membership realization", () => {
  assert.match(migration, /baran_club_guard_posted_order_evidence/);
  assert.match(migration, /baran_club_posted_order_requires_verified_correction/);
  assert.match(migration, /baran_club_posted_fulfillment_requires_verified_correction/);
  assert.match(migration, /baran_club_posted_payment_requires_verified_correction/);
  assert.match(migration, /baran_club_posted_finance_requires_verified_correction/);
  assert.match(migration, /baran_club_posted_payment_intent_requires_verified_correction/);
  assert.match(migration, /before update of supplier_id, supplier_reference, supplier_status/);
  assert.match(migration, /before insert on public\.admin_finance_entries/);
  assert.match(migration, /before insert or update of user_id, order_id, amount, currency, transaction_type/);
});


test("customer membership read errors fail closed and allow a fresh retry", () => {
  assert.match(customerUi, /catch \(error\) \{\s*clubFlags = null;\s*clubFlagsPromise = null;/);
  assert.match(customerUi, /تعذر تحميل مستوى عضويتك الموثّق/);
});
\)/);
  assert.match(migration, /before update or delete on private\.baran_club_profit_events/i);
});

test("profit posting fails closed on payment, finance, refund, supplier, and FX evidence", () => {
  for (const fragment of [
    "original_customer_payment_missing_duplicated_or_mismatched",
    "original_paid_wallet_intent_missing_duplicated_or_mismatched",
    "refund_or_reversal_evidence_requires_review",
    "finance_sale_snapshots_missing_duplicated_or_unsupported",
    "new_order_linked_direct_cost_requires_policy_review",
    "legacy_unverified_supplier_fx_provenance",
    "supplier_fx_source_snapshot_mismatch",
    "supplier_cost_finance_snapshot_mismatch",
    "automatic_supplier_product_link_missing",
    "product_identity_or_automatic_catalog_group_missing",
  ]) assert.ok(migration.includes(fragment), "missing fail-closed reason: " + fragment);

  assert.match(migration, /case when v_product\.category = 'telecom' then 8 else 2 end/i);
  assert.match(migration, /interval '8 hours'/i);
  assert.match(migration, /interval '24 hours'/i);
  assert.match(migration, /v_finance_total_count <> 2/);
  assert.match(migration, /source_updated_at is null/);
  assert.match(migration, /sell_new is null/);
  assert.match(migration, /> 0\.02/);
  assert.match(migration, /round\(\(v_fx_a\.sell_new \+ v_fx_b\.sell_new\) \/ 2, 6\)/);
});

test("private ledger is append-only and not directly accessible to client or service roles", () => {
  assert.match(migration, /alter table private\.baran_club_profit_events enable row level security/i);
  assert.match(migration, /revoke all on table private\.baran_club_tier_policy,[\s\S]*from public, anon, authenticated, service_role/i);
  assert.match(migration, /revoke all on function private\.baran_club_try_record_profit\(uuid\)[\s\S]*from public, anon, authenticated, service_role/i);
  assert.match(migration, /grant execute on function public\.baran_club_my_membership\(\)[\s\S]*to authenticated/i);
  assert.match(migration, /revoke all on function public\.baran_club_my_membership\(\)[\s\S]*from public, anon, service_role/i);
});

test("customer membership read returns tier identity without money or thresholds", () => {
  const start = migration.indexOf("create or replace function public.baran_club_my_membership()");
  const body = migration.slice(start);
  assert.ok(start >= 0);
  assert.match(body, /auth\.uid\(\)/);
  assert.match(body, /sum\(e\.signed_profit_syp\)/);
  assert.match(body, /greatest\(v_as_of - interval '365 days', v_control\.activated_at\)/);
  assert.match(body, /'tier_code'/);
  assert.match(body, /'tier_label'/);
  assert.doesNotMatch(body, /'profit_syp'|'net_profit_syp'|'threshold_profit_syp'/);
  assert.match(edge, /userClient\.rpc\("baran_club_my_membership"\)/);
  assert.match(edge, /membership = \{ active: true, tier_code: membershipData\.tier_code \}/);
});

test("customer UI renders verified tier names and never exposes internal threshold amounts", () => {
  assert.match(customerUi, /renderVerifiedMembership/);
  assert.match(customerUi, /data\.membership\.tier_code/);
  assert.match(customerUi, /"DIAMOND VIP"/);
  assert.match(customerUi, /"مستواك الحالي"/);
  assert.match(customerUi, /"النقاط"/);
  assert.match(customerUi, /"المرحلة الأولى مخصصة للمستويات فقط\."/);
  assert.doesNotMatch(customerUi, /10,?000|25,?000|50,?000|100,?000/);
  assert.doesNotMatch(customerUi, /10000|25000|50000|100000/);
});


test("phase one enforces points disabled in database, admin API, and admin UI", () => {
  assert.match(migration, /check \(points_enabled = false\) not valid/i);
  assert.match(edge, /points_enabled: false/);
  assert.match(adminEdge, /if \(body\.points_enabled\)[\s\S]*النقاط مؤجلة في المرحلة الأولى/);
  assert.match(adminUi, /points\.disabled = true/);
  assert.match(adminUi, /points_enabled: false/);
});


test("posted order evidence cannot be silently rewritten after membership realization", () => {
  assert.match(migration, /baran_club_guard_posted_order_evidence/);
  assert.match(migration, /baran_club_posted_order_requires_verified_correction/);
  assert.match(migration, /baran_club_posted_fulfillment_requires_verified_correction/);
  assert.match(migration, /baran_club_posted_payment_requires_verified_correction/);
  assert.match(migration, /baran_club_posted_finance_requires_verified_correction/);
  assert.match(migration, /baran_club_posted_payment_intent_requires_verified_correction/);
  assert.match(migration, /before update of supplier_id, supplier_reference, supplier_status/);
  assert.match(migration, /before insert on public\.admin_finance_entries/);
  assert.match(migration, /before insert or update of user_id, order_id, amount, currency, transaction_type/);
});


test("customer membership read errors fail closed and allow a fresh retry", () => {
  assert.match(customerUi, /catch \(error\) \{\s*clubFlags = null;\s*clubFlagsPromise = null;/);
  assert.match(customerUi, /تعذر تحميل مستوى عضويتك الموثّق/);
});
