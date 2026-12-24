import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(
  new URL("../../prototypes/baran-club/sql/qualification-read-preview-test-only.sql", import.meta.url),
  "utf8"
);

test("qualification preview is a SELECT-only read artifact", () => {
  assert.match(sql, /^\s*--[\s\S]*?\bwith\s+club_control\b/i);
  assert.match(sql, /select\s+activated_at\s+from\s+public\.baran_club_controls/i);
  assert.doesNotMatch(sql, /^\s*(insert|update|delete|merge|truncate|alter|drop|create|grant|revoke|call|do)\b/im);
  assert.doesNotMatch(sql, /\b(pg_advisory|nextval|setval)\s*\(/i);
});

test("qualification preview requires post-activation completed orders and trusted local evidence", () => {
  for (const fragment of [
    "cc.activated_at is null",
    "o.created_at < cc.activated_at",
    "o.status <> 'completed'",
    "p.category is null or p.category not in ('game', 'telecom')",
    "f.dispatch_state is distinct from 'succeeded'",
    "f.refund_status is distinct from 'not_required'",
    "payment_missing_or_duplicated",
    "payment_user_mismatch",
    "payment_currency_mismatch",
    "payment_amount_mismatch",
    "missing_or_invalid_supplier_cost",
    "missing_or_invalid_supplier_fx",
    "supplier_currency_needs_policy_review",
    "refund_or_reversal_review"
  ]) assert.ok(sql.includes(fragment), `missing fail-closed condition: ${fragment}`);
});

test("all otherwise-complete candidates remain quarantined pending authoritative correction evidence", () => {
  assert.match(sql, /when evidence_state <> 'evidence_complete_candidate_only'[\s\S]*?then 'excluded_or_needs_reconciliation'/i);
  assert.match(sql, /else 'quarantined_missing_authoritative_completed_refund_and_supplier_credit_evidence'/i);
  assert.match(sql, /ALWAYS quarantined/i);
  assert.match(sql, /Do not remove that quarantine/i);
});
