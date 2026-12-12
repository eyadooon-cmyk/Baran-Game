import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  buildProfileRequest,
  normalizeHomsCardProfile,
  parseRetryAfterSeconds,
} from "../supabase/functions/baran-homscard-balance-poll/core.mjs";

const worker = await readFile(new URL("../supabase/functions/baran-homscard-balance-poll/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261212145000_homscard_balance_auto_poll.sql", import.meta.url), "utf8");

test("profile parser accepts only successful non-negative configured-currency balances", () => {
  assert.deepEqual(normalizeHomsCardProfile({
    status: "OK", data: { balance: "18.7800", currency: "USD", discount: -1 },
  }, "USD"), { balance: 18.78, currency: "USD", discount: -1 });

  assert.throws(() => normalizeHomsCardProfile({ status: "ERROR", data: { balance: 10 } }, "USD"), TypeError);
  assert.throws(() => normalizeHomsCardProfile({ status: "OK", data: {} }, "USD"), TypeError);
  assert.throws(() => normalizeHomsCardProfile({ status: "OK", data: { balance: "-1" } }, "USD"), TypeError);
  assert.throws(() => normalizeHomsCardProfile({ status: "OK", data: { balance: "NaN" } }, "USD"), TypeError);
  assert.throws(() => normalizeHomsCardProfile({ status: "OK", data: { balance: "5", currency: "SYP" } }, "USD"), TypeError);
  assert.deepEqual(normalizeHomsCardProfile({ status: "OK", data: { balance: "1" } }, "USD"), { balance: 1, currency: "USD", discount: null });
});

test("profile request is pinned to the HomsCard reseller profile endpoint over HTTPS", () => {
  assert.deepEqual(buildProfileRequest("https://homscard.com/reseller", "/profile.php"), {
    url: "https://homscard.com/reseller/profile.php",
    signingPath: "/reseller/profile.php",
  });
  assert.throws(() => buildProfileRequest("http://homscard.com/reseller", "/profile.php"), TypeError);
  assert.throws(() => buildProfileRequest("https://evil.example/reseller", "/profile.php"), TypeError);
  assert.throws(() => buildProfileRequest("https://homscard.com/reseller", "/order.php"), TypeError);
});

test("Retry-After supports seconds and HTTP dates and is bounded", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  assert.equal(parseRetryAfterSeconds("120", now), 120);
  assert.equal(parseRetryAfterSeconds("9000", now), 3600);
  assert.equal(parseRetryAfterSeconds("bad", now), 0);
  assert.equal(parseRetryAfterSeconds("Sat, 12 Dec 2026 12:02:00 GMT", now), 120);
  assert.equal(parseRetryAfterSeconds("Sat, 12 Dec 2026 11:59:00 GMT", now), 0);
});

test("scheduled worker authenticates its dedicated signed cron route and records only balance/health telemetry", () => {
  assert.match(worker, /baran_verify_homscard_balance_signature/);
  assert.match(worker, /baran_homscard_balance_poll_claim/);
  assert.match(worker, /baran_supplier_record_balance_failure/);
  assert.match(worker, /baran_supplier_record_balance/);
  assert.match(worker, /baran_supplier_record_health_check/);
  assert.match(worker, /config.claimed !== true/);
  assert.doesNotMatch(worker, /execution_enabled|integration_enabled|supplier_active/);
  assert.match(worker, /AbortSignal\.timeout\(15000\)/);
  assert.match(worker, /Retry-After/);
  assert.doesNotMatch(worker, /\/order\.php|baran_supplier_prepare_order|baran_supplier_finalize_order|baran-order-gateway/);
  assert.doesNotMatch(worker, /wallet|orders\.insert|supplier_products/);
  const successHealthCall = worker.lastIndexOf('const { error: healthError } = await admin.rpc("baran_supplier_record_health_check"');
  const successBalanceCall = worker.indexOf('const { data: balanceResult, error: balanceError } = await admin.rpc("baran_supplier_record_balance"');
  assert.ok(successHealthCall >= 0 && successBalanceCall > successHealthCall);
  assert.doesNotMatch(worker, /Promise\.all/);
});

test("balance migration limits privileged RPCs to service_role and signs the exact dedicated path", () => {
  assert.match(migration, /baran_verify_homscard_balance_signature/);
  assert.match(migration, /\/functions\/v1\/baran-homscard-balance-poll/);
  assert.match(migration, /auth\.jwt\(\)->>'role'/);
  assert.match(migration, /revoke all[\s\S]*from public, anon, authenticated/i);
  assert.match(migration, /grant execute[\s\S]*to service_role/i);
  assert.match(migration, /baran_homscard_balance_poll_claim/);
  assert.match(migration, /balance_poll_last_attempt_at/);
  assert.match(migration, /for update of c/i);
  assert.match(migration, /interval '4 minutes'/);
  assert.match(migration, /baran_supplier_record_balance_failure/);
  assert.match(migration, /balance_check_failed/);
  assert.match(migration, /baran_supplier_events_event_type_check/);
});

test("scheduler requires the HMAC secret and remains paused until the Edge Function is deployed", () => {
  assert.match(migration, /baran-homscard-balance-poll-every-five-minutes/);
  assert.match(migration, /'\*\/5 \* \* \* \*'/);
  assert.match(migration, /vault\.decrypted_secrets/);
  assert.match(migration, /baran_homscard_reconcile_hmac/);
  assert.match(migration, /cron\.schedule/);
  assert.match(migration, /schedule was not created/);
  assert.match(migration, /update cron\.job set active=false where jobid=v_job_id/);
  assert.match(migration, /timeout_milliseconds := 25000/);
});

test("failed polls never refresh the successful balance timestamp; successful polls clear the error and retry pause", () => {
  const failureStart = migration.indexOf("create or replace function public.baran_supplier_record_balance_failure");
  const successStart = migration.indexOf("create or replace function public.baran_supplier_record_balance(", failureStart);
  const failure = migration.slice(failureStart, successStart);
  const success = migration.slice(successStart);
  assert.doesNotMatch(failure, /last_balance_check_at\s*=/);
  assert.match(failure, /balance_check_failed/);
  assert.match(failure, /balance_poll_retry_after_until/);
  assert.match(success, /last_balance_check_at=now\(\)/);
  assert.match(success, /last_error=case when v_new_status='low' then[\s\S]*else null end/);
  assert.match(success, /balance_poll_retry_after_until=null/);
  assert.doesNotMatch(migration, /update public\.orders|update public\.wallets|baran_supplier_prepare_order|baran_supplier_finalize_order/);
});
