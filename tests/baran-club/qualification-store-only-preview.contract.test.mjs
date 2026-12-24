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
    "cc.activated_at is null",
    "o.created_at < cc.activated_at",
    "o.status <> 'completed'",
    "f.dispatch_state is distinct from 'succeeded'",
    "f.refund_status is distinct from 'not_required'",
    "f.refund_transaction_id is not null",
    "coalesce(pe.refund_rows, 0) > 0",
    "payment_missing_or_duplicated",
    "payment_user_mismatch",
    "payment_currency_mismatch",
    "payment_amount_mismatch",
    "missing_or_invalid_supplier_cost",
    "missing_sale_usd_or_fx_snapshot",
    "missing_immutable_cost_fx_provenance"
  ]) assert.ok(sql.includes(fragment), `missing fail-closed condition: ${fragment}`);
});

test("all automatic-store product categories remain eligible", () => {
  assert.doesNotMatch(sql, /category_not_approved|category\s+not\s+in|eligible_categories/i);
  assert.match(sql, /when p\.id is null then 'product_unmatched'/i);
});

test("USD supplier costs need no cost FX conversion; SYP costs remain quarantined", () => {
  assert.match(sql, /f\.supplier_cost_currency = 'SYP' and \(f\.supplier_cost_exchange_rate is null or f\.supplier_cost_exchange_rate <= 0\)/i);
  assert.match(sql, /f\.supplier_cost_currency = 'SYP' then 'missing_immutable_cost_fx_provenance'/i);
  assert.match(sql, /f\.supplier_cost_currency <> 'USD' then 'unsupported_supplier_cost_currency'/i);
  assert.doesNotMatch(sql, /supplier_cost_exchange_rate is not null then 'missing_immutable_fx_provenance'/i);
});

test("supplier recovery is not a gate for successfully delivered completed orders", () => {
  assert.match(sql, /else 'store_evidence_candidate_pending_policy_and_ledger_review'/i);
  assert.match(sql, /supplier recovery is relevant to/i);
  assert.match(sql, /failed\/cancelled supplier orders/i);
  assert.match(sql, /not an approved profit calculation/i);
});
