import test from "node:test";
import assert from "node:assert/strict";
import { createOwnerEvidenceReadHandler, OWNER_ID } from "../../prototypes/baran-club/owner-evidence-gateway/handler.js";

const OTHER_ID = "a1b2c3d4-e5f6-4789-8abc-1234567890ab";
const ORDER_ID = "123e4567-e89b-42d3-a456-426614174000";

function makeRequest({ method = "POST", token = "valid-token", body = { case_reference: "CASE-123" } } = {}) {
  const headers = token === null ? {} : { Authorization: token === "" ? "Bearer " : `Bearer ${token}` };
  return new Request("https://prototype.invalid/owner-evidence", {
    method,
    headers,
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
}

function setup({ authResult, authThrows = false } = {}) {
  const calls = { auth: [], reads: [] };
  const auth = {
    async getUser(token) {
      calls.auth.push(token);
      if (authThrows) throw new Error("auth unavailable");
      return authResult ?? { data: { user: { id: OWNER_ID } }, error: null };
    },
  };
  const readEvidence = async (args) => {
    calls.reads.push(args);
    return [{ event_id: "synthetic-event-1" }];
  };
  return { handler: createOwnerEvidenceReadHandler({ auth, readEvidence }), calls };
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

test("read adapter failure returns a generic error without leaking details", async () => {
  const auth = { async getUser() { return { data: { user: { id: OWNER_ID } }, error: null }; } };
  const handler = createOwnerEvidenceReadHandler({
    auth,
    async readEvidence() { throw new Error("private SQL details"); },
  });
  const response = await handler(makeRequest());
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Evidence read failed" });
});

test("non-POST methods are rejected and preflight is side-effect free", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(makeRequest({ method: "GET" }))).status, 405);
  assert.equal((await handler(makeRequest({ method: "OPTIONS" }))).status, 200);
  assert.equal(calls.auth.length, 0);
  assert.equal(calls.reads.length, 0);
});
