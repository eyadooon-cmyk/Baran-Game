import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../supabase/functions/baran-homscard-reconcile/index.ts", import.meta.url), "utf8");

test("balance polling reuses the existing signed HomsCard reconciliation scheduler", () => {
  assert.match(worker, /baran_verify_homscard_reconcile_signature/);
  assert.match(worker, /pollBalanceIfDue\(admin, supplier\.id, token, hmacSecret\)/);
  assert.match(worker, /await pollBalanceIfDue\(admin, supplier\.id, token, hmacSecret\)/);
});

test("balance polling reads only the HomsCard profile endpoint and runs no more than every five minutes", () => {
  assert.match(worker, /signedGet\("\/reseller\/profile\.php", token, hmacSecret, 8000\)/);
  assert.match(worker, /deferred_queue_busy/);
  assert.match(worker, /5 \* 60 \* 1000/);
  assert.match(worker, /\.eq\("last_balance_check_at", config\.last_balance_check_at\)/);
  assert.match(worker, /\.is\("last_balance_check_at", null\)/);
  assert.match(worker, /Atomic compare-and-set claim/);
  assert.doesNotMatch(worker, /\/order\.php/);
  assert.doesNotMatch(worker, /baran_supplier_prepare_order/);
});

test("successful balance polling records a snapshot and healthy connection through existing RPCs", () => {
  assert.match(worker, /baran_supplier_record_balance/);
  assert.match(worker, /baran_supplier_record_health_check/);
  assert.match(worker, /source: "homscard_scheduled_profile"/);
  assert.match(worker, /status: "updated"/);
});

test("failed balance polling persists an error and forces supplier offline", () => {
  assert.match(worker, /connection_status: "offline"/);
  assert.match(worker, /last_balance_check_at: checkedAt/);
  assert.match(worker, /last_error: message/);
  assert.match(worker, /let httpStatus: number \| null = null/);
  assert.match(worker, /p_http_status: httpStatus/);
  assert.match(worker, /baran_supplier_record_health_check/);
  assert.match(worker, /p_is_healthy: false/);
  assert.match(worker, /status: "failed"/);
});

test("polling is independent from order execution toggle and reports separately", () => {
  assert.match(worker, /config\.integration_enabled !== true/);
  assert.doesNotMatch(worker, /config\.execution_enabled/);
  assert.match(worker, /balance_poll: balancePoll/);
  assert.match(worker, /read_only_supplier_status_reconciliation/);
});

test("existing order reconciliation runs before balance polling and remains read-only", () => {
  assert.ok(worker.indexOf("for (const row of rows ?? [])") < worker.indexOf("const balancePoll ="));
  assert.match(worker, /buildCheckPath\(uuid\)/);
  assert.match(worker, /parseHomsCardCheck\(payload, uuid\)/);
  assert.match(worker, /baran_supplier_finalize_order/);
  assert.match(worker, /\.limit\(3\)/);
});
