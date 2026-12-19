import test from "node:test";
import assert from "node:assert/strict";
import { createOwnerEvidenceReadHandler, OWNER_ID } from "../../prototypes/baran-club/owner-evidence-gateway/handler.js";

const OTHER_ID = "a1b2c3d4-e5f6-4789-8abc-1234567890ab";
const ORDER_ID = "123e4567-e89b-42d3-a456-426614174000";
const SAFE_EVENT = {
  event_reference: "event-mask-01",
  order_reference: "order-mask-01",
  supplier: "homscard",
  attempt_reference: "attempt-mask-01",
  provider_order_reference: "provider-mask-01",
  provider_status: "cancelled",
  provider_amount: "19.04803220",
  provider_currency: "USD",
  evidence_fingerprint: "sha256:abc123",
  received_at: "2026-12-19T10:00:00Z",
  recorded_at: "2026-12-19T10:00:01Z",
  evidence_classification: "provider_cancelled_order_return_signal",
  assurance_note: "Authenticated HTTPS API response; provider response signature not documented",
};

function makeRequest({ method = "POST", token = "valid-token", body = { case_reference: "CASE-123" }, headers = {} } = {}) {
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

function setup({ authResult, authThrows = false, readResult = { events: [SAFE_EVENT] }, readThrows = false, auditThrows = false, rateLimitAllowed = true, rateLimitThrows = false } = {}) {
  const calls = { auth: [], reads: [], audits: [], rateLimits: [] };
  const auth = {
    async getUser(token) {
      calls.auth.push(token);
      if (authThrows) throw new Error("auth unavailable");
      return authResult ?? { data: { user: { id: OWNER_ID } }, error: null };
    },
  };
  const readEvidence = async (args) => {
    calls.reads.push(args);
    if (readThrows) throw new Error("private SQL details");
    return readResult;
  };
  const appendAudit = async (event) => {
    calls.audits.push(event);
    if (auditThrows) throw new Error("audit storage unavailable");
    return { persisted: true };
  };
  const checkRateLimit = async (args) => {
    calls.rateLimits.push(args);
    if (rateLimitThrows) throw new Error("rate limit store unavailable");
    return rateLimitAllowed;
  };
  return { handler: createOwnerEvidenceReadHandler({ auth, readEvidence, appendAudit, checkRateLimit }), calls };
}

test("missing bearer token is rejected before Auth and evidence RPC", async () => {
  const { handler, calls } = setup();
  const response = await handler(makeRequest({ token: null }));
  assert.equal(response.status, 401);
  assert.equal(calls.auth.length, 0);
  assert.equal(calls.reads.length, 0);
});

test("invalid session is rejected before evidence RPC", async () => {
  const { handler, calls } = setup({ authResult: { data: { user: null }, error: new Error("invalid") } });
  const response = await handler(makeRequest());
  assert.equal(response.status, 401);
  assert.deepEqual(calls.auth, ["valid-token"]);
  assert.equal(calls.reads.length, 0);
});

test("Auth exception fails closed", async () => {
  const { handler, calls } = setup({ authThrows: true });
  const response = await handler(makeRequest());
  assert.equal(response.status, 401);
  assert.equal(calls.reads.length, 0);
});

test("authenticated admin/customer who is not the exact owner is rejected", async () => {
  const { handler, calls } = setup({ authResult: { data: { user: { id: OTHER_ID } }, error: null } });
  const response = await handler(makeRequest());
  assert.equal(response.status, 403);
  assert.equal(calls.reads.length, 0);
});

test("exact owner can invoke only the read adapter with Auth-derived actor id", async () => {
  const { handler, calls } = setup();
  const response = await handler(makeRequest({ body: { case_reference: "CASE-123", order_id: ORDER_ID } }));
  assert.equal(response.status, 200);
  assert.deepEqual(calls.reads, [{
    p_actor_id: OWNER_ID,
    p_case_reference: "CASE-123",
    p_order_id: ORDER_ID,
  }]);
  assert.deepEqual(await response.json(), { data: { case_reference: "CASE-123", events: [SAFE_EVENT] } });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(calls.audits, [{
    actor_id: OWNER_ID,
    case_reference: "CASE-123",
    order_id: ORDER_ID,
    outcome: "success",
    rows_returned: 1,
    projection_version: "owner-evidence-v1",
  }]);
});

test("caller cannot inject actor, role, or authorization fields", async () => {
  const { handler, calls } = setup();
  for (const body of [
    { case_reference: "CASE-123", actor_id: OWNER_ID },
    { case_reference: "CASE-123", p_actor_id: OWNER_ID },
    { case_reference: "CASE-123", role: "owner" },
    { case_reference: "CASE-123", app_role: "owner" },
  ]) {
    const response = await handler(makeRequest({ body }));
    assert.equal(response.status, 400);
  }
  assert.equal(calls.reads.length, 0);
});

test("invalid scope is rejected and no read is attempted", async () => {
  const { handler, calls } = setup();
  const response = await handler(makeRequest({ body: { case_reference: "x", order_id: "not-a-uuid" } }));
  assert.equal(response.status, 400);
  assert.equal(calls.reads.length, 0);
});

test("read adapter failure is audited and returns a generic error", async () => {
  const { handler, calls } = setup({ readThrows: true });
  const response = await handler(makeRequest());
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Evidence read failed" });
  assert.deepEqual(calls.audits, [{
    actor_id: OWNER_ID,
    case_reference: "CASE-123",
    order_id: null,
    outcome: "failed",
    rows_returned: 0,
    projection_version: "owner-evidence-v1",
  }]);
});

test("non-POST methods are rejected and preflight is side-effect free", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(makeRequest({ method: "GET" }))).status, 405);
  assert.equal((await handler(makeRequest({ method: "OPTIONS" }))).status, 200);
  assert.equal(calls.auth.length, 0);
  assert.equal(calls.reads.length, 0);
});

test("oversized request is rejected before JSON parsing and evidence RPC", async () => {
  const { handler, calls } = setup();
  const body = JSON.stringify({ case_reference: "CASE-123", extra: "x".repeat(5000) });
  const response = await handler(makeRequest({ body }));
  assert.equal(response.status, 413);
  assert.equal(calls.reads.length, 0);
});

test("non-JSON content type is rejected", async () => {
  const { handler, calls } = setup();
  const response = await handler(makeRequest({ headers: { "Content-Type": "text/plain" } }));
  assert.equal(response.status, 415);
  assert.equal(calls.reads.length, 0);
});

test("response projection strips raw payload, credentials, player data and unknown fields", async () => {
  const { handler } = setup({
    readResult: {
      events: [{
        ...SAFE_EVENT,
        raw_response: { api_token: "do-not-return" },
        player_id: "do-not-return",
        wallet_balance: "999",
        internal_sql: "do-not-return",
      }],
      service_role_key: "do-not-return",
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
  ]) {
    const { handler } = setup({ readResult: { events: [event] } });
    assert.equal((await handler(makeRequest())).status, 500);
  }
  const { handler } = setup({ readResult: { events: Array.from({ length: 101 }, () => SAFE_EVENT) } });
  assert.equal((await handler(makeRequest())).status, 500);
});


test("zero-result reads are audited before an empty result is returned", async () => {
  const { handler, calls } = setup({ readResult: { events: [] } });
  const response = await handler(makeRequest());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { case_reference: "CASE-123", events: [] } });
  assert.deepEqual(calls.audits, [{
    actor_id: OWNER_ID,
    case_reference: "CASE-123",
    order_id: null,
    outcome: "zero_rows",
    rows_returned: 0,
    projection_version: "owner-evidence-v1",
  }]);
});

test("audit append failure fails closed and never returns evidence", async () => {
  const { handler, calls } = setup({ auditThrows: true });
  const response = await handler(makeRequest());
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Evidence read failed" });
  assert.equal(calls.reads.length, 1);
  assert.equal(calls.audits.length, 1);
});


test("CORS rejects foreign origins before authentication or evidence access", async () => {
  const { handler, calls } = setup();
  const response = await handler(makeRequest({ headers: { Origin: "https://evil.example" } }));
  assert.equal(response.status, 403);
  assert.equal(calls.auth.length, 0);
  assert.equal(calls.reads.length, 0);
});

test("CORS preflight permits only the production origin and approved request headers", async () => {
  const { handler, calls } = setup();
  const allowed = await handler(new Request("https://prototype.invalid/owner-evidence", {
    method: "OPTIONS",
    headers: {
      Origin: "https://baran-game.pages.dev",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization, content-type",
    },
  }));
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), "https://baran-game.pages.dev");

  const badMethod = await handler(new Request("https://prototype.invalid/owner-evidence", {
    method: "OPTIONS",
    headers: { Origin: "https://baran-game.pages.dev", "Access-Control-Request-Method": "DELETE" },
  }));
  assert.equal(badMethod.status, 403);

  const badHeader = await handler(new Request("https://prototype.invalid/owner-evidence", {
    method: "OPTIONS",
    headers: {
      Origin: "https://baran-game.pages.dev",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization, x-unapproved-secret",
    },
  }));
  assert.equal(badHeader.status, 403);
  assert.equal(calls.auth.length, 0);
  assert.equal(calls.reads.length, 0);
});

test("JSON content type is matched exactly and rejects JSONP-like media types", async () => {
  const { handler, calls } = setup();
  const response = await handler(makeRequest({ headers: { "Content-Type": "application/jsonp" } }));
  assert.equal(response.status, 415);
  assert.equal(calls.reads.length, 0);
});


test("per-owner rate limit is checked before evidence read and records denied attempts", async () => {
  const { handler, calls } = setup({ rateLimitAllowed: false });
  const response = await handler(makeRequest());
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { error: "Too many requests" });
  assert.deepEqual(calls.rateLimits, [{ actor_id: OWNER_ID }]);
  assert.equal(calls.reads.length, 0);
  assert.deepEqual(calls.audits, [{
    actor_id: OWNER_ID,
    case_reference: "CASE-123",
    order_id: null,
    outcome: "rate_limited",
    rows_returned: 0,
    projection_version: "owner-evidence-v1",
  }]);
});

test("rate limit store failure fails closed and never reads evidence", async () => {
  const { handler, calls } = setup({ rateLimitThrows: true });
  const response = await handler(makeRequest());
  assert.equal(response.status, 500);
  assert.equal(calls.reads.length, 0);
  assert.equal(calls.audits[0].outcome, "failed");
});
