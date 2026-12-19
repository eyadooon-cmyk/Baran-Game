import test from "node:test";
import assert from "node:assert/strict";
import { prepareHomsCardEvidencePersistenceCandidate } from "../../supabase/functions/_shared/homscard-evidence-pipeline.mjs";

const ids = {
  orderId: "10000000-0000-4000-8000-000000000001",
  supplierId: "20000000-0000-4000-8000-000000000002",
  attemptId: "30000000-0000-4000-8000-000000000003",
  supplierUuid: "40000000-0000-4000-8000-000000000004",
};
const apiToken = "TEST-API-TOKEN-NEVER-RETURN";
const hmacSecret = "TEST-HMAC-SECRET-NEVER-RETURN";

function input(payload, overrides = {}) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const calls = [];
  const admin = {
    async rpc(name, args) {
      calls.push({ name, args });
      return { data: [{
        attempt_id: ids.attemptId,
        order_id: ids.orderId,
        supplier_id: ids.supplierId,
        supplier_order_uuid: ids.supplierUuid,
      }], error: null };
    },
  };
  return {
    calls,
    value: {
      admin, orderId: ids.orderId, supplierId: ids.supplierId,
      supplierUuid: ids.supplierUuid,
      requestMethod: "GET", requestPath: "/check.php?uuid=1&orders=" + ids.supplierUuid,
      transportResponse: {
        http_status: 200, response_bytes: bytes,
        response_content_type: "application/json; charset=utf-8",
        response_received_at: "2026-12-19T18:00:00.000Z",
      },
      apiToken,
      hmacSecret: null,
      ...overrides,
    },
  };
}

test("composes exact read-only identity, byte binding, adapter and mapper without writing", async () => {
  const fixture = input({ status: "OK", data: [{
    order_uuid: ids.supplierUuid, order_id: "HC-CANCEL-123",
    status: "cancelled", price: "2.75", currency: "USD", quantity: 1,
    delivery: "PRIVATE-DELIVERY-MUST-NOT-ESCAPE",
  }] });
  const result = await prepareHomsCardEvidencePersistenceCandidate(fixture.value);
  assert.equal(result.ok, true);
  assert.equal(fixture.calls.length, 1);
  assert.equal(fixture.calls[0].name, "baran_resolve_homscard_attempt_identity");
  assert.deepEqual(fixture.calls[0].args, {
    p_order_id: ids.orderId,
    p_supplier_id: ids.supplierId,
    p_supplier_uuid: ids.supplierUuid,
  });
  const row = result.persistenceCandidate;
  assert.equal(row.order_id, ids.orderId);
  assert.equal(row.supplier_id, ids.supplierId);
  assert.equal(row.supplier_attempt_id, ids.attemptId);
  assert.equal(row.provider_status, "cancelled");
  assert.equal(row.request_path, "/check.php");
  assert.equal(row.request_auth_scheme, "unknown");
  assert.match(row.credential_key_fingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.equal(row.request_hmac_key_fingerprint, null);
  assert.equal(JSON.stringify(result).includes(apiToken), false);
  assert.equal(row.response_sha256.charCodeAt(0), 92);
  assert.equal(row.response_sha256.charCodeAt(1), 120);
  assert.match(row.response_sha256.slice(2), /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(result).includes("PRIVATE-DELIVERY-MUST-NOT-ESCAPE"), false);
  assert.equal(Object.hasOwn(row, "response_bytes"), false);
  assert.equal(Object.hasOwn(row, "delivery"), false);
});

test("status-check ERROR never becomes definitive rejection evidence", async () => {
  const fixture = input({ status: "ERROR", error: { code: 114, message: "private" } });
  const result = await prepareHomsCardEvidencePersistenceCandidate(fixture.value);
  assert.equal(result.ok, true);
  assert.equal(result.persistenceCandidate.provider_status, "unclassified");
  assert.equal(result.persistenceCandidate.provider_error_code, null);
});

test("missing or ambiguous exact attempt identity fails closed before evidence mapping", async () => {
  for (const data of [[], [
    { attempt_id: ids.attemptId, order_id: ids.orderId, supplier_id: ids.supplierId, supplier_order_uuid: ids.supplierUuid },
    { attempt_id: "50000000-0000-4000-8000-000000000005", order_id: ids.orderId, supplier_id: ids.supplierId, supplier_order_uuid: ids.supplierUuid },
  ]]) {
    const fixture = input({ status: "OK", data: [] });
    fixture.value.admin.rpc = async () => ({ data, error: null });
    const result = await prepareHomsCardEvidencePersistenceCandidate(fixture.value);
    assert.equal(result.ok, false);
    assert.equal(result.stage, "identity");
    assert.equal(Object.hasOwn(result, "persistenceCandidate"), false);
  }
});

test("RPC errors and invalid fingerprints do not produce persistence candidates", async () => {
  const failed = input({ status: "OK", data: [] });
  failed.value.admin.rpc = async () => ({ data: null, error: { message: "private db error" } });
  const failedResult = await prepareHomsCardEvidencePersistenceCandidate(failed.value);
  assert.deepEqual(failedResult, { ok: false, stage: "identity", reason: "identity_lookup_failed" });

  const invalid = input({ status: "OK", data: [] }, { apiToken: "" });
  const invalidResult = await prepareHomsCardEvidencePersistenceCandidate(invalid.value);
  assert.deepEqual(invalidResult, { ok: false, stage: "credentials", reason: "invalid_credential_material" });
});

test("optional HMAC secret is fingerprinted separately and never returned", async () => {
  const fixture = input({ status: "OK", data: [{ order_uuid: ids.supplierUuid, status: "pending" }] }, {
    hmacSecret,
  });
  const result = await prepareHomsCardEvidencePersistenceCandidate(fixture.value);
  assert.equal(result.ok, true);
  assert.equal(result.persistenceCandidate.request_auth_scheme, "hmac-sha256");
  assert.match(result.persistenceCandidate.request_hmac_key_fingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(result).includes(hmacSecret), false);
  assert.equal(JSON.stringify(result).includes(apiToken), false);
});
