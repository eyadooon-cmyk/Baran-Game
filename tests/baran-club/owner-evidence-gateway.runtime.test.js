import test from "node:test";
import assert from "node:assert/strict";
import { createOwnerEvidenceReadHandler, OWNER_ID } from "../../prototypes/baran-club/owner-evidence-gateway/handler.js";

const OTHER_ID = "a1b2c3d4-e5f6-4789-8abc-1234567890ab";
const ORDER_ID = "123e4567-e89b-42d3-a456-426614174000";
const REQUEST_ID = "e1000000-0000-4000-8000-000000000099";
const SAFE_EVENT = {
  event_reference: "d2000000-0000-4000-8000-000000000001",
  order_reference: ORDER_ID,
  supplier: "homscard",
  attempt_reference: "d4000000-0000-4000-8000-000000000001",
  request_method: "POST",
  request_path: "/check.php",
  response_http_status: 200,
  response_content_type: "application/json",
  credential_key_fingerprint: "sha256:" + "d".repeat(64),
  request_body_fingerprint: "sha256:" + "b".repeat(64),
  request_auth_scheme: "hmac-sha256",
  request_hmac_key_fingerprint: "sha256:" + "c".repeat(64),
  response_signature_status: "not_documented",
  provider_order_reference: "provider-mask-01",
  provider_order_uuid: "d5000000-0000-4000-8000-000000000001",
  provider_event_id: "HC-EVENT-01",
  provider_error_code: null,
  provider_error_message_redacted: null,
  provider_status: "cancelled",
  provider_amount: "19.04803220",
  provider_currency: "USD",
  provider_quantity: 1,
  provider_created_at: "2026-12-19T10:00:00Z",
  evidence_fingerprint: "sha256:" + "a".repeat(64),
  received_at: "2026-12-19T10:00:00Z",
  recorded_at: "2026-12-19T10:00:01Z",
  evidence_classification: "provider_cancelled_order_return_signal",
  assurance_note: "Authenticated HTTPS API response; provider response signature not documented",
};

function makeRequest({ method = "POST", token = "valid-token", body = { case_reference: "CASE-123", order_id: ORDER_ID }, headers = {} } = {}) {
  const requestHeaders = {
    ...(token === null ? {} : { Authorization: token === "" ? "Bearer " : `Bearer ${token}` }),
    ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
    ...headers,
  };
  return new Request("https://prototype.invalid/owner-evidence", {
    method,
    headers: requestHeaders,
    body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });
}

function setup({
  authResult,
  authThrows = false,
  transactionResult = { outcome: "success", events: [SAFE_EVENT], audit_persisted: true },
  transactionThrows = false,
  requestIdFactory = () => REQUEST_ID,
} = {}) {
  const calls = { auth: [], transactions: [] };
  const auth = {
    async getUser(token) {
      calls.auth.push(token);
      if (authThrows) throw new Error("auth unavailable");
      return authResult ?? { data: { user: { id: OWNER_ID } }, error: null };
    },
  };
  const readEvidenceTransaction = async (args) => {
    calls.transactions.push(args);
    if (transactionThrows) throw new Error("private SQL details");
    return transactionResult;
  };
  return {
    handler: createOwnerEvidenceReadHandler({ auth, readEvidenceTransaction, requestIdFactory }),
    calls,
  };
}

test("missing bearer token is rejected before Auth and transaction", async () => {
  const { handler, calls } = setup();
  const response = await handler(makeRequest({ token: null }));
  assert.equal(response.status, 401);
  assert.equal(calls.auth.length, 0);
  assert.equal(calls.transactions.length, 0);
});

test("invalid session is rejected before transaction", async () => {
  const { handler, calls } = setup({ authResult: { data: { user: null }, error: new Error("invalid") } });
  const response = await handler(makeRequest());
  assert.equal(response.status, 401);
  assert.deepEqual(calls.auth, ["valid-token"]);
  assert.equal(calls.transactions.length, 0);
});

test("Auth exception fails closed", async () => {
  const { handler, calls } = setup({ authThrows: true });
  assert.equal((await handler(makeRequest())).status, 401);
  assert.equal(calls.transactions.length, 0);
});

test("authenticated admin/customer who is not the exact owner is rejected", async () => {
  const { handler, calls } = setup({ authResult: { data: { user: { id: OTHER_ID } }, error: null } });
  assert.equal((await handler(makeRequest())).status, 403);
  assert.equal(calls.transactions.length, 0);
});

test("exact owner calls one atomic transaction with Auth-derived actor id", async () => {
  const { handler, calls } = setup();
  const response = await handler(makeRequest({ body: { case_reference: "CASE-123", order_id: ORDER_ID } }));
  assert.equal(response.status, 200);
  assert.deepEqual(calls.transactions, [{
    p_actor_id: OWNER_ID,
    p_case_reference: "CASE-123",
    p_order_id: ORDER_ID,
    p_request_id: REQUEST_ID,
  }]);
  assert.deepEqual(await response.json(), { data: { case_reference: "CASE-123", events: [SAFE_EVENT] } });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("caller cannot inject actor, role, or authorization fields", async () => {
  const { handler, calls } = setup();
  for (const body of [
    { case_reference: "CASE-123", actor_id: OWNER_ID },
    { case_reference: "CASE-123", p_actor_id: OWNER_ID },
    { case_reference: "CASE-123", role: "owner" },
    { case_reference: "CASE-123", app_role: "owner" },
    { case_reference: "CASE-123", order_id: ORDER_ID, request_id: REQUEST_ID },
  ]) {
    assert.equal((await handler(makeRequest({ body }))).status, 400);
  }
  assert.equal(calls.transactions.length, 0);
});

test("order scope is mandatory and invalid scope is rejected", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(makeRequest({ body: { case_reference: "CASE-123" } }))).status, 400);
  assert.equal((await handler(makeRequest({ body: { case_reference: "CASE-123", order_id: "not-a-uuid" } }))).status, 400);
  assert.equal((await handler(makeRequest({ body: { case_reference: "C".repeat(101), order_id: ORDER_ID } }))).status, 400);
  assert.equal(calls.transactions.length, 0);
});

test("non-POST methods are rejected and preflight is side-effect free", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(makeRequest({ method: "GET" }))).status, 405);
  assert.equal((await handler(makeRequest({ method: "OPTIONS" }))).status, 200);
  assert.equal(calls.auth.length, 0);
  assert.equal(calls.transactions.length, 0);
});

test("oversized request is rejected before JSON parsing and transaction", async () => {
  const { handler, calls } = setup();
  const body = JSON.stringify({ case_reference: "CASE-123", extra: "x".repeat(5000) });
  assert.equal((await handler(makeRequest({ body })).then((r) => r.status)), 413);
  assert.equal(calls.transactions.length, 0);
});

test("non-JSON content type is rejected", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(makeRequest({ headers: { "Content-Type": "text/plain" } }))).status, 415);
  assert.equal(calls.transactions.length, 0);
});

test("response projection strips raw payload, credentials, player data and unknown fields", async () => {
  const { handler } = setup({
    transactionResult: {
      outcome: "success",
      audit_persisted: true,
      events: [{
        ...SAFE_EVENT,
        raw_response: { api_token: "do-not-return" },
        player_id: "do-not-return",
        wallet_balance: "999",
        internal_sql: "do-not-return",
      }],
    },
  });
  const response = await handler(makeRequest());
  const output = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(output, { data: { case_reference: "CASE-123", events: [SAFE_EVENT] } });
  assert.doesNotMatch(JSON.stringify(output), /do-not-return|player_id|wallet_balance|service_role_key/);
});

test("invalid provider amount, currency, status, or unbounded event list fails closed", async () => {
  for (const event of [
    { ...SAFE_EVENT, provider_amount: "1.2 USD" },
    { ...SAFE_EVENT, provider_currency: "US" },
    { ...SAFE_EVENT, provider_status: "supplier_confirmed_recovery" },
    { ...SAFE_EVENT, request_path: "/check.php?token=secret" },
    { ...SAFE_EVENT, response_http_status: 99 },
    { ...SAFE_EVENT, credential_key_fingerprint: "secret" },
    { ...SAFE_EVENT, request_body_fingerprint: "not-a-sha256" },
    { ...SAFE_EVENT, response_signature_status: "supplier_verified" },
    { ...SAFE_EVENT, provider_quantity: 0 },
    { ...SAFE_EVENT, provider_order_uuid: "not-a-uuid" },
    { ...SAFE_EVENT, provider_error_code: "error code with spaces" },
    { ...SAFE_EVENT, provider_error_message_redacted: "token=secret" },
    { ...SAFE_EVENT, provider_error_message_redacted: "x".repeat(241) },
  ]) {
    const { handler } = setup({ transactionResult: { outcome: "success", audit_persisted: true, events: [event] } });
    assert.equal((await handler(makeRequest())).status, 500);
  }
  const { handler } = setup({
    transactionResult: { outcome: "success", audit_persisted: true, events: Array.from({ length: 26 }, () => SAFE_EVENT) },
  });
  assert.equal((await handler(makeRequest())).status, 500);
});

test("zero-result transaction must confirm its audit before returning empty result", async () => {
  const { handler } = setup({ transactionResult: { outcome: "zero_rows", events: [], audit_persisted: true } });
  const response = await handler(makeRequest());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { case_reference: "CASE-123", events: [] } });
});

test("transaction that did not durably audit never returns evidence", async () => {
  const { handler } = setup({ transactionResult: { outcome: "success", events: [SAFE_EVENT], audit_persisted: false } });
  const response = await handler(makeRequest());
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Evidence read failed" });
});

test("rate-limited transaction returns no evidence and reports 429 only after audit", async () => {
  const { handler } = setup({ transactionResult: { outcome: "rate_limited", events: [], audit_persisted: true } });
  const response = await handler(makeRequest());
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { error: "Too many requests" });
});

test("database transaction failure returns generic error and no evidence", async () => {
  const { handler, calls } = setup({ transactionThrows: true });
  const response = await handler(makeRequest());
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Evidence read failed" });
  assert.equal(calls.transactions.length, 1);
});

test("failed outcome is never represented as a successful evidence read", async () => {
  const { handler } = setup({ transactionResult: { outcome: "failed", events: [], audit_persisted: true } });
  const response = await handler(makeRequest());
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Evidence read failed" });
});

test("CORS rejects production and foreign origins before authentication or transaction", async () => {
  const { handler, calls } = setup();
  for (const origin of ["https://baran-game.pages.dev", "https://evil.example"]) {
    const response = await handler(makeRequest({ headers: { Origin: origin } }));
    assert.equal(response.status, 403);
  }
  assert.equal(calls.auth.length, 0);
  assert.equal(calls.transactions.length, 0);
});

test("CORS preflight permits only isolated preview origin and approved request headers", async () => {
  const { handler, calls } = setup();
  const allowed = await handler(new Request("https://prototype.invalid/owner-evidence", {
    method: "OPTIONS",
    headers: {
      Origin: "https://baran-club-refund-evidence-v.baran-game.pages.dev",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization, content-type",
    },
  }));
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), "https://baran-club-refund-evidence-v.baran-game.pages.dev");

  const badMethod = await handler(new Request("https://prototype.invalid/owner-evidence", {
    method: "OPTIONS",
    headers: { Origin: "https://baran-club-refund-evidence-v.baran-game.pages.dev", "Access-Control-Request-Method": "DELETE" },
  }));
  assert.equal(badMethod.status, 403);

  const badHeader = await handler(new Request("https://prototype.invalid/owner-evidence", {
    method: "OPTIONS",
    headers: {
      Origin: "https://baran-club-refund-evidence-v.baran-game.pages.dev",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization, x-unapproved-secret",
    },
  }));
  assert.equal(badHeader.status, 403);
  assert.equal(calls.auth.length, 0);
  assert.equal(calls.transactions.length, 0);
});

test("JSON content type is matched exactly and rejects JSONP-like media types", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(makeRequest({ headers: { "Content-Type": "application/jsonp" } }))).status, 415);
  assert.equal(calls.transactions.length, 0);
});


test("request ID is generated server-side and passed to the single transaction", async () => {
  let generated = 0;
  const { handler, calls } = setup({ requestIdFactory: () => { generated += 1; return REQUEST_ID; } });
  const response = await handler(makeRequest());
  assert.equal(response.status, 200);
  assert.equal(generated, 1);
  assert.equal(calls.transactions[0].p_request_id, REQUEST_ID);
});

test("invalid server-generated request ID fails closed before database call", async () => {
  const { handler, calls } = setup({ requestIdFactory: () => "not-a-uuid" });
  assert.equal((await handler(makeRequest())).status, 500);
  assert.equal(calls.transactions.length, 0);
});

test("request ID generation failure fails closed before database call", async () => {
  const { handler, calls } = setup({ requestIdFactory: () => { throw new Error("no secure UUID"); } });
  assert.equal((await handler(makeRequest())).status, 500);
  assert.equal(calls.transactions.length, 0);
});
