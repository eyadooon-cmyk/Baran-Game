import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(
  new URL("../../prototypes/baran-club/sql/qualification-store-only-preview-test-only.sql", import.meta.url),
  "utf8"
);

test("store-only preview is read-only and has no supplier API dependency", () => {
  assert.match(sql, /^\s*--[\s\S]*?\bwith\s+club_control\b/i);
  assert.doesNotMatch(sql, /^\s*(insert|update|delete|merge|truncate|alter|drop|create|grant|revoke|call|do)\b/im);
  assert.doesNotMatch(sql, /https?:\/\/|fetch\s*\(|supplier_credit|credit_note|homscard.*api/i);
});

test("store-only candidate requires local launch, payment, fulfillment, cost and refund evidence", () => {
  for (const fragment of [
    "cc.activated_at is not null and (o.created_at is null or o.created_at < cc.activated_at)",
    "activated_at is null then 'club_not_launched'",
    "o.status <> 'completed'",
    "f.supplier_status is distinct from 'completed'",
    "supplier_not_completed",
    "f.dispatch_state is distinct from 'succeeded'",
    "f.refund_status is distinct from 'not_required'",
    "f.refund_transaction_id is not null",
    "coalesce(pe.refund_rows, 0) > 0",
    "payment_missing_or_duplicated",
    "payment_user_mismatch",
    "payment_currency_mismatch",
    "payment_amount_mismatch",
    "missing_or_invalid_supplier_cost",
    "legacy_unverified_supplier_fx_provenance",
    "supplier_fx_source_snapshot_mismatch",
    "fulfillment_supplier_fx_snapshot_mismatch",
    "missing_syp_sale_snapshot",
    "finance_usd_sale_snapshot_missing_or_duplicated",
    "finance_usd_sale_snapshot_mismatch",
    "finance_syp_sale_snapshot_missing_or_duplicated",
    "finance_syp_sale_snapshot_mismatch",
    "finance_syp_cost_snapshot_mismatch"
  ]) assert.ok(sql.includes(fragment), `missing fail-closed condition: ${fragment}`);
});

test("all automatic-store product categories remain eligible", () => {
  assert.doesNotMatch(sql, /category_not_approved|category\s+not\s+in|eligible_categories/i);
  assert.match(sql, /when p\.id is null then 'product_unmatched'/i);
});

test("SYP is the canonical accounting currency and USD remains source audit evidence", () => {
  assert.match(sql, /SYP is the canonical BARAN CLUB accounting currency/i);
  assert.match(sql, /finance_syp_cost_snapshot_mismatch/i);
  assert.match(sql, /o\.supplier_cost_exchange_rate_snapshot/i);
  assert.match(sql, /o\.supplier_cost_fx_source_a_id/i);
  assert.match(sql, /o\.supplier_cost_fx_source_b_id/i);
  assert.match(sql, /o\.supplier_cost_fx_captured_at/i);
  assert.match(sql, /public\.fx_rate_snapshots s_a/i);
  assert.match(sql, /public\.fx_rate_snapshots s_b/i);
  assert.match(sql, /s_a\.provider is distinct from 'Liraty'/i);
  assert.match(sql, /s_b\.provider is distinct from 'LiraScope'/i);
  assert.match(sql, /round\(\(s_a\.sell_new \+ s_b\.sell_new\) \/ 2, 6\)/i);
  assert.match(sql, /f\.supplier_cost_exchange_rate is distinct from o\.supplier_cost_exchange_rate_snapshot/i);
  assert.match(sql, /supplier_cost_fx_captured_at < o\.created_at - interval '8 hours'/i);
  assert.match(sql, /supplier_cost_fx_captured_at > o\.created_at \+ interval '5 minutes'/i);
  assert.match(sql, /legacy_unverified_supplier_fx_provenance/i);
  assert.match(sql, /f\.supplier_cost_currency = 'SYP'[\s\S]{0,180}round\(f\.supplier_total_cost, 2\)/i);
  assert.match(sql, /finance_usd_sale_snapshot_missing_or_duplicated/i);
  assert.match(sql, /finance_usd_sale_snapshot_mismatch/i);
});

test("finance ledger sale and cost snapshots must reconcile", () => {
  assert.match(sql, /from public\.admin_finance_entries afe/i);
  assert.match(sql, /syp_sale_rows/i);
  assert.match(sql, /finance_syp_cost_snapshot_mismatch/i);
});

test("direct-expense presence alone never approves net-profit qualification", () => {
  assert.match(sql, /no additional direct[\s\S]*?order costs exist/i);
  assert.match(sql, /unlinked general overhead to orders/i);
  assert.match(sql, /linked_direct_expense_rows/i);
  assert.doesNotMatch(sql, /linked_direct_expense_rows\s*=\s*0[\s\S]{0,100}then/i);
});

test("supplier recovery is not a gate for successfully delivered completed orders", () => {
  assert.match(sql, /store_evidence_candidate_pending_policy_and_ledger_review/i);
  assert.match(sql, /supplier recovery is never inferred/i);
  assert.match(sql, /not an approved profit calculation/i);
});


test("supplier submit estimate is never used as final cost or direct expense evidence", () => {
  assert.doesNotMatch(sql, /baran_supplier_events|estimated_cost/i);
  assert.match(sql, /f\.supplier_total_cost/);
  assert.match(sql, /no additional direct/);
});


test("disabled club state does not mask legacy financial evidence gaps", () => {
  assert.ok(!sql.includes("when cc.activated_at is null then 'not_launched'"));
  assert.match(sql, /legacy_unverified_supplier_fx_provenance/i);
  assert.ok(sql.includes("when activated_at is null then 'club_not_launched'"));
  assert.match(sql, /Preview intentionally reports financial evidence even while the club is disabled/i);
});


test("USD sale reconciliation preserves the finance trigger precision by product category", () => {
  assert.match(sql, /v_usd_scale := CASE WHEN v_product_category='telecom' THEN 8 ELSE 2 END/i);
  assert.match(sql, /case when p\\.category = 'telecom' then 8 else 2 end/i);
  assert.doesNotMatch(sql, /fe\\.usd_sale_amount is distinct from round\\(o\\.total_price_usd, 2\\)/i);
});
