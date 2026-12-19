import test from "node:test";
import assert from "node:assert/strict";
import { resolveHomsCardAttemptIdentity } from "../../supabase/functions/_shared/homscard-readonly-attempt-identity.mjs";

const orderId = "11111111-1111-4111-8111-111111111111";
const supplierId = "22222222-2222-4222-8222-222222222222";
const attemptId = "33333333-3333-4333-8333-333333333333";
const supplierUuid = "44444444-4444-4444-8444-444444444444";
const row = { attempt_id: attemptId, order_id: orderId, supplier_id: supplierId, supplier_order_uuid: supplierUuid };

test("performs only the exact identity RPC and accepts exactly one fully matching row", async () => {
  let call;
  const admin = { rpc: async (...args) => { call = args; return { data: [row], error: null }; } };
  const result = await resolveHomsCardAttemptIdentity(admin, { orderId, supplierId, supplierUuid });
  assert.deepEqual(result, { ok: true, attemptId });
  assert.deepEqual(call, ["baran_resolve_homscard_attempt_identity", {
    p_order_id: orderId, p_supplier_id: supplierId, p_supplier_uuid: supplierUuid,
  }]);
});

test("zero and multiple matches fail closed", async () => {
  for (const [data, reason] of [[[], "no_exact_attempt_match"], [[row, row], "multiple_exact_attempt_matches"]]) {
    const result = await resolveHomsCardAttemptIdentity({ rpc: async () => ({ data, error: null }) },
      { orderId, supplierId, supplierUuid });
    assert.deepEqual(result, { ok: false, reason });
  }
});

test("RPC errors and mismatched returned identities fail closed", async () => {
  assert.deepEqual(await resolveHomsCardAttemptIdentity(
    { rpc: async () => ({ data: null, error: new Error("db") }) }, { orderId, supplierId, supplierUuid }),
  { ok: false, reason: "identity_lookup_failed" });
  assert.deepEqual(await resolveHomsCardAttemptIdentity(
    { rpc: async () => ({ data: [{ ...row, supplier_order_uuid: supplierId }], error: null }) },
    { orderId, supplierId, supplierUuid }), { ok: false, reason: "lookup_identity_mismatch" });
});

test("rejects malformed IDs before calling RPC", async () => {
  let called = false;
  const result = await resolveHomsCardAttemptIdentity({ rpc: async () => { called = true; } },
    { orderId: "bad", supplierId, supplierUuid });
  assert.deepEqual(result, { ok: false, reason: "invalid_order_id" });
  assert.equal(called, false);
});
