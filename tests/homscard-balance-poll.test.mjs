import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../supabase/functions/baran-homscard-balance-poll/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261212153000_homscard_balance_poll_security_and_error_log.sql", import.meta.url), "utf8");

test("balance poll is authenticated by a path-bound scheduler signature", () => {
  assert.match(worker, /baran_verify_homscard_balance_signature/);
  assert.match(migration, /\/functions\/v1\/baran-homscard-balance-poll/);
  assert.match(migration, /abs\(extract\(epoch from clock_timestamp\(\)::bigint - v_epoch\) > 300/);
});

test("balance poll can only call the read-only HomsCard profile endpoint", () => {
  assert.match(worker, /const path = "\/reseller\/profile\.php"/);
  assert.doesNotMatch(worker, /order\.php|check\.php|create_order|baran_supplier_prepare_order/);
  assert.match(worker, /Only the signed scheduler may invoke this worker/);
});

test("successful balance snapshots use the existing audited balance RPC", () => {
  assert.match(worker, /baran_supplier_record_balance/);
  assert.match(worker, /baran_supplier_record_health_check/);
  assert.match(worker, /wallet_changed: false/);
  assert.match(worker, /supplier_order_sent: false/);
});

test("failed balance checks create an error snapshot that blocks stale balance use", () => {
  assert.match(worker, /baran_supplier_record_balance_error/);
  assert.match(migration, /'error'/);
  assert.match(migration, /last_balance_check_at=now\(\)/);
  assert.match(migration, /baran_supplier_events/);
});

test("privileged audit RPCs are unavailable to public and authenticated clients", () => {
  assert.match(migration, /revoke all on function public\.baran_verify_homscard_balance_signature/);
  assert.match(migration, /revoke all on function public\.baran_supplier_record_balance_error/);
  assert.match(migration, /to service_role/);
});
