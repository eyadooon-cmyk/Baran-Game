import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const coreMigration = await readFile(new URL("../supabase/migration-recovery/candidates/20261213210000_homscard_balance_poll_fenced_contract.sql", import.meta.url), "utf8");
const schedulerMigration = await readFile(new URL("../supabase/migration-recovery/candidates/20261213210500_homscard_balance_poll_scheduler_inactive.sql", import.meta.url), "utf8");

test("polling is independent and disabled by default", () => {
  assert.match(coreMigration, /balance_poll_enabled boolean not null default false/i);
  const claim = coreMigration.slice(
    coreMigration.indexOf("create or replace function public.baran_homscard_balance_poll_claim"),
    coreMigration.indexOf("revoke all on function public.baran_homscard_balance_poll_claim")
  );
  assert.match(claim, /balance_poll_enabled is not true/);
  assert.match(claim, /integration_enabled/);
  assert.match(claim, /supplier_active/);
  assert.doesNotMatch(claim, /execution_enabled/);
});

test("signature verifier is dedicated, time-bounded, replay-safe, and fail-closed", () => {
  assert.match(coreMigration, /baran_homscard_balance_poll_hmac/);
  assert.doesNotMatch(coreMigration, /baran_homscard_reconcile_hmac/);
  assert.match(coreMigration, /abs\(extract\(epoch from clock_timestamp\(\)\)::bigint - v_epoch\) > 300/);
  assert.match(coreMigration, /for v_i in 0\.\.31 loop[\s\S]*get_byte\(v_expected,v_i\)[\s\S]*get_byte\(v_actual,v_i\)/);
  assert.match(coreMigration, /baran_homscard_balance_poll_replays/);
  assert.match(coreMigration, /on conflict\(request_hash\) do nothing[\s\S]*returning true into v_consumed/);
  assert.match(coreMigration, /when others then[\s\S]*return false/);
});

test("claim uses an atomic token and expiring lease with five-minute throttling", () => {
  assert.match(coreMigration, /balance_poll_claim_token text/);
  assert.match(coreMigration, /balance_poll_lease_expires_at timestamptz/);
  assert.match(coreMigration, /extensions\.gen_random_bytes\(32\)/);
  assert.match(coreMigration, /balance_poll_lease_expires_at=v_now\+interval '5 minutes'/);
  assert.match(coreMigration, /interval '5 minutes'/);
  assert.match(coreMigration, /for update of c/);
});

test("success records balance only and cannot change checkout connection health", () => {
  const start = coreMigration.indexOf("create or replace function public.baran_supplier_commit_balance_poll_success");
  const end = coreMigration.indexOf("revoke all on function public.baran_supplier_commit_balance_poll_success", start);
  const body = coreMigration.slice(start, end);
  assert.match(body, /public\.baran_supplier_record_balance/);
  assert.doesNotMatch(body, /public\.baran_supplier_record_health_check/);
  assert.match(body, /balance_poll_enabled is not true/);
  assert.match(body, /balance_poll_claim_token is distinct from p_claim_token/);
  assert.match(body, /balance_poll_lease_expires_at<=clock_timestamp\(\)/);
  assert.match(body, /raise exception/);
  assert.doesNotMatch(coreMigration, /create or replace function public\.baran_supplier_record_balance\(/);
  assert.doesNotMatch(coreMigration, /create or replace function public\.baran_supplier_record_health_check\(/);
});

test("failure is fenced and cannot change checkout connection health", () => {
  const start = coreMigration.indexOf("create or replace function public.baran_supplier_record_balance_failure");
  const end = coreMigration.indexOf("revoke all on function public.baran_supplier_record_balance_failure", start);
  const body = coreMigration.slice(start, end);
  assert.match(body, /balance_poll_claim_token is distinct from p_claim_token/);
  assert.match(body, /event_type[\s\S]*'error'/);
  assert.match(body, /balance_poll_enabled is not true/);
  assert.match(body, /poll_disabled_during_request/);
  assert.match(body, /transport_failed[\s\S]*coalesce\(p_transport_failed,false\)/);
  assert.doesNotMatch(body, /baran_supplier_record_health_check/);
  assert.doesNotMatch(body, /last_balance_check_at\s*=/);
  assert.doesNotMatch(body, /balance_check_failed/);
});

test("legacy balance-failure overload grants are preserved pending consumer audit", () => {
  assert.doesNotMatch(coreMigration, /revoke all on function public\.baran_supplier_record_balance_failure\(uuid,integer,text,integer\)[^;]*service_role/i);
});

test("scheduler caller uses the dedicated secret and stays inactive", () => {
  assert.match(schedulerMigration, /'\*\/5 \* \* \* \*'/);
  assert.match(schedulerMigration, /baran_homscard_balance_poll_hmac/);
  assert.doesNotMatch(schedulerMigration, /baran_homscard_reconcile_hmac/);
  assert.match(schedulerMigration, /v_body_text := v_body::text/);
  assert.match(schedulerMigration, /body := v_body/);
  assert.match(schedulerMigration, /cron\.alter_job\(v_job_id, active := false\)/);
  assert.doesNotMatch(schedulerMigration, /cron\.alter_job\(v_job_id, active := true\)/i);
  assert.match(schedulerMigration, /select balance_poll_enabled[\s\S]*order by created_at desc[\s\S]*limit 1/);
  const disabledGuard = schedulerMigration.indexOf("select balance_poll_enabled");
  const secretRead = schedulerMigration.indexOf("select decrypted_secret into v_secret");
  const httpPost = schedulerMigration.indexOf("perform net.http_post");
  assert.ok(disabledGuard >= 0 && secretRead > disabledGuard && httpPost > secretRead,
    "effective latest-config poll guard must run before secret lookup and Edge Function HTTP request");
  assert.match(schedulerMigration, /coalesce\(\([\s\S]*select balance_poll_enabled/);
  assert.match(schedulerMigration, /net\.http_post/);
});

test("poll contract cannot create orders or change purchase and wallet paths", () => {
  assert.doesNotMatch(coreMigration + schedulerMigration, /\/order\.php|baran_supplier_prepare_order|baran_supplier_finalize_order|update public\.orders|update public\.wallets/i);
});
