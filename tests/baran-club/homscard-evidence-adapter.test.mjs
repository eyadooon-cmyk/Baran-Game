import test from "node:test";
import assert from "node:assert/strict";
import { buildHomsCardEvidenceEnvelope } from "../../supabase/functions/_shared/homscard-evidence-adapter.mjs";

const ids = {
  orderId: "10000000-0000-4000-8000-000000000001",
  supplierId: "20000000-0000-4000-8000-000000000002",
  supplierAttemptId: "30000000-0000-4000-8000-000000000003",
  supplierUuid: "40000000-0000-4000-8000-000000000004",
};

async function build(payload, overrides = {}) {
  const bytes = new TextEncoder().encode(typeof payload === "string" ? payload : JSON.stringify(payload));
  return buildHomsCardEvidenceEnvelope({
    ...ids,
    responseBytes: bytes,
    requestMethod: "GET",
    requestPath: "/check.php",
    responseHttpStatus: 200,
    responseContentType: "application/json; charset=utf-8",
    credentialKeyFingerprint: "sha256:" + "a".repeat(64),
    requestAuthScheme: "unknown",
    requestBodyBytes: new TextEncoder().encode("test-request"),
    receivedAt: "2026-12-19T15:00:00Z",
    ...overrides,
  });
}

test("cancelled response maps to existing evidence status and retains only allow-listed fields", async () => {
  const result = await build({ status: "OK", data: [{
    order_uuid: ids.supplierUuid, order_id: "HC-CANCEL-123", status: "cancelled",
    price: "2.75", currency: "USD", quantity: 1, created_at: "2026-12-19T14:59:00Z",
    delivery: "PRIVATE-DELIVERY-CODE", player_id: "PLAYER-SECRET",
  }] });
  assert.equal(result.provider_status, "cancelled");
  assert.equal(result.provider_order_reference, "HC-CANCEL-123");
  assert.equal(result.provider_amount, 2.75);
  assert.equal(result.provider_currency, "USD");
  assert.match(result.credential_key_fingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.match(result.request_body_sha256_hex, /^[a-f0-9]{64}$/);
  assert.equal(result.request_auth_scheme, "unknown");
  assert.equal(result.provider_quantity, 1);
  assert.equal(Object.hasOwn(result, "delivery"), false);
  assert.equal(Object.hasOwn(result, "player_id"), false);
  assert.equal(JSON.stringify(result).includes("PRIVATE-DELIVERY-CODE"), false);
  assert.equal(JSON.stringify(result).includes("PLAYER-SECRET"), false);
});

test("only documented definitive rejection codes map to rejected", async () => {
  const result = await build({ status: "ERROR", error: { code: 114, message: "do not retain this private text" },
    data: { order_id: "HC-REJECT-114", price: "8.5" } }, {
      requestMethod: "POST", requestPath: "/order.php",
    });
  assert.equal(result.provider_status, "rejected");
  assert.equal(result.provider_error_code, "114");
  assert.equal(JSON.stringify(result).includes("do not retain"), false);
});

test("unknown provider error is unclassified, never treated as confirmed rejection", async () => {
  const result = await build({ status: "ERROR", error: { code: 500, message: "secret" } });
  assert.equal(result.provider_status, "unclassified");
  assert.equal(Object.hasOwn(result, "provider_error_code"), false);
});

test("pending response remains pending and carries no delivery or amount assumption", async () => {
  const result = await build({ status: "OK", data: [{
    order_uuid: ids.supplierUuid, order_id: "HC-PENDING-1", status: "pending",
    delivery: "WAITING",
  }] });
  assert.equal(result.provider_status, "pending");
  assert.equal(Object.hasOwn(result, "provider_amount"), false);
  assert.equal(Object.hasOwn(result, "delivery"), false);
});

test("missing, mismatched, or duplicate UUID responses fail closed as unclassified", async () => {
  const row = { order_uuid: ids.supplierUuid, status: "cancelled" };
  for (const data of [
    [{ order_uuid: "50000000-0000-4000-8000-000000000005", status: "cancelled" }],
    [row, { ...row }],
    [],
  ]) {
    const result = await build({ status: "OK", data });
    assert.equal(result.provider_status, "unclassified");
  }
});

test("completed delivery response is not mislabeled as refund evidence and delivery is omitted", async () => {
  const result = await build({ status: "OK", data: [{
    order_uuid: ids.supplierUuid, order_id: "HC-DONE-1", status: "completed",
    price: "3.25", quantity: 1, delivery: "SECRET-CODE",
  }] });
  assert.equal(result.provider_status, "unclassified");
  assert.equal(Object.hasOwn(result, "delivery"), false);
  assert.equal(JSON.stringify(result).includes("SECRET-CODE"), false);
});

test("raw response bytes are fingerprinted and malformed JSON remains unclassified", async () => {
  const first = await build("{not-json");
  const second = await build("{not-json ");
  assert.equal(first.provider_status, "unclassified");
  assert.match(first.response_sha256_hex, /^[a-f0-9]{64}$/);
  assert.notEqual(first.response_sha256_hex, second.response_sha256_hex);
});

test("rejects invalid identifiers, request paths, and response metadata", async () => {
  const valid = { status: "OK", data: [] };
  await assert.rejects(() => build(valid, { orderId: "not-a-uuid" }), /Invalid orderId/);
  await assert.rejects(() => build(valid, { requestPath: "/products.php" }), /Unsupported/);
  await assert.rejects(() => build(valid, { responseHttpStatus: 99 }), /Invalid response HTTP status/);
  await assert.rejects(() => build(valid, { credentialKeyFingerprint: "raw-secret" }), /Invalid credentialKeyFingerprint/);
  await assert.rejects(() => build(valid, { requestAuthScheme: "api-token+hmac-sha256" }), /Invalid requestAuthScheme/);\n  await assert.rejects(() => build(valid, { requestAuthScheme: "bearer" }), /Invalid requestAuthScheme/);\n  await assert.rejects(() => build(valid, { requestAuthScheme: "hmac-sha256" }), /HMAC fingerprint do not match/);
});

test("non-2xx HTTP response never becomes definitive rejection evidence", async () => {
  const result = await build({ status: "ERROR", error: { code: 114 } }, {
    requestMethod: "POST", requestPath: "/order.php", responseHttpStatus: 500,
  });
  assert.equal(result.provider_status, "unclassified");
  assert.equal(result.evidence_classification, "homscard_unclassified_response");
});

test("non-JSON content type never classifies a cancelled-looking payload", async () => {
  const result = await build({ status: "OK", data: [{
    order_uuid: ids.supplierUuid, status: "cancelled",
  }] }, { responseContentType: "text/plain" });
  assert.equal(result.provider_status, "unclassified");
});

test("status-check error codes are never treated as definitive order rejection", async () => {
  const result = await build({ status: "ERROR", error: { code: 114, message: "private" } }, {
    requestMethod: "GET", requestPath: "/check.php",
  });
  assert.equal(result.provider_status, "unclassified");
  assert.equal(Object.hasOwn(result, "provider_error_code"), false);
});


test("HMAC auth scheme requires and preserves its one-way key fingerprint", async () => {
  const fingerprint = "sha256:" + "d".repeat(64);
  const result = await build({ status: "OK", data: [] }, {
    requestAuthScheme: "hmac-sha256",
    requestHmacKeyFingerprint: fingerprint,
  });
  assert.equal(result.request_auth_scheme, "hmac-sha256");
  assert.equal(result.request_hmac_key_fingerprint, fingerprint);
});
