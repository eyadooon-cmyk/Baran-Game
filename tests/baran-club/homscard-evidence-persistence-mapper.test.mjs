import test from "node:test";
import assert from "node:assert/strict";
import { mapHomsCardEvidenceToPersistence } from "../../supabase/functions/_shared/homscard-evidence-persistence-mapper.mjs";
import { buildHomsCardEvidenceEnvelope } from "../../supabase/functions/_shared/homscard-evidence-adapter.mjs";

const envelope = {
  order_id: "10000000-0000-4000-8000-000000000001",
  supplier_id: "20000000-0000-4000-8000-000000000002",
  supplier_attempt_id: "30000000-0000-4000-8000-000000000003",
  supplier: "homscard",
  provider_order_reference: "HC-CANCEL-123",
  provider_status: "cancelled",
  provider_amount: 2.75,
  provider_currency: "USD",
  provider_quantity: 1,
  provider_created_at: "2026-12-19T14:59:00.000Z",
  response_sha256_hex: "a".repeat(64),
  evidence_classification: "homscard_cancelled_response",
  assurance_note: "Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.",
  received_at: "2026-12-19T15:00:00.000Z",
  request_method: "GET",
  request_path: "/check.php",
  response_http_status: 200,
  response_content_type: "application/json",
  credential_key_fingerprint: "sha256:" + "b".repeat(64),
  request_body_sha256_hex: "c".repeat(64),
  request_auth_scheme: "unknown",
  response_signature_status: "not_documented",
  provider_order_uuid: "40000000-0000-4000-8000-000000000004",
  provider_error_code: null,
  provider_error_message_redacted: null,
};

test("maps SHA-256 hex to PostgreSQL bytea hex input and exact table columns", () => {
  const row = mapHomsCardEvidenceToPersistence(envelope);
  assert.equal(row.response_sha256, "\\x" + "a".repeat(64));
  assert.equal(row.request_body_sha256, "\\x" + "c".repeat(64));
  assert.equal(row.order_id, envelope.order_id);
  assert.equal(row.provider_status, "cancelled");
  assert.equal(Object.hasOwn(row, "response_sha256_hex"), false);
  assert.equal(Object.hasOwn(row, "request_body_sha256_hex"), false);
  assert.equal(Object.hasOwn(row, "id"), false);
  assert.equal(Object.hasOwn(row, "ingested_at"), false);
  assert.equal(Object.hasOwn(row, "delivery"), false);
});

test("optional HMAC key fingerprint is preserved and validated", () => {
  const fingerprint = "sha256:" + "d".repeat(64);
  const row = mapHomsCardEvidenceToPersistence({
    ...envelope, request_auth_scheme: "hmac-sha256", request_hmac_key_fingerprint: fingerprint,
  });
  assert.equal(row.request_hmac_key_fingerprint, fingerprint);
  assert.throws(() => mapHomsCardEvidenceToPersistence({
    ...envelope, request_auth_scheme: "hmac-sha256",
  }), /request_auth_scheme/);
  assert.throws(() => mapHomsCardEvidenceToPersistence({
    ...envelope, request_auth_scheme: "unknown", request_hmac_key_fingerprint: fingerprint,
  }), /request_auth_scheme/);
  assert.throws(() => mapHomsCardEvidenceToPersistence({
    ...envelope, request_auth_scheme: "hmac-sha256", request_hmac_key_fingerprint: "raw-secret",
  }), /request_hmac_key_fingerprint/);
});

test("nullable request body digest remains SQL null", () => {
  const row = mapHomsCardEvidenceToPersistence({ ...envelope, request_body_sha256_hex: null });
  assert.equal(row.request_body_sha256, null);
});

test("rejects malformed or absent SHA-256 digests", () => {
  assert.throws(() => mapHomsCardEvidenceToPersistence({ ...envelope, response_sha256_hex: "bad" }), /response_sha256_hex/);
  assert.throws(() => mapHomsCardEvidenceToPersistence({ ...envelope, request_body_sha256_hex: "bad" }), /request_body_sha256_hex/);
});

test("rejects invalid foreign-key identifiers and missing required metadata", () => {
  assert.throws(() => mapHomsCardEvidenceToPersistence({ ...envelope, supplier_attempt_id: "missing" }), /supplier_attempt_id/);
  assert.throws(() => mapHomsCardEvidenceToPersistence({ ...envelope, assurance_note: "" }), /assurance_note/);
});


test("rejects candidates that do not match the SQL RPC allowlist", () => {
  assert.throws(() => mapHomsCardEvidenceToPersistence({
    ...envelope, assurance_note: "Evidence only; no automatic financial action.",
  }), /assurance_note/);
  assert.throws(() => mapHomsCardEvidenceToPersistence({
    ...envelope, provider_order_uuid: null,
  }), /provider_order_uuid/);
  assert.throws(() => mapHomsCardEvidenceToPersistence({
    ...envelope, request_auth_scheme: "bearer",
  }), /request_auth_scheme/);
  assert.throws(() => mapHomsCardEvidenceToPersistence({
    ...envelope, request_method: "POST",
  }), /request method or path/);
  assert.throws(() => mapHomsCardEvidenceToPersistence({
    ...envelope, provider_currency: "EUR",
  }), /provider_currency/);
});


test("adapter output maps into the exact RPC/table contract", async () => {
  const ids = {
    orderId: "10000000-0000-4000-8000-000000000001",
    supplierId: "20000000-0000-4000-8000-000000000002",
    supplierAttemptId: "30000000-0000-4000-8000-000000000003",
    supplierUuid: "40000000-0000-4000-8000-000000000004",
  };
  const responseBytes = new TextEncoder().encode(JSON.stringify({
    status: "OK",
    data: [{
      order_uuid: ids.supplierUuid,
      order_id: "HC-CANCEL-123",
      status: "cancelled",
      price: "2.75",
      currency: "USD",
      quantity: 1,
      created_at: "2026-12-19T14:59:00.000Z",
    }],
  }));
  const built = await buildHomsCardEvidenceEnvelope({
    ...ids,
    responseBytes,
    requestMethod: "GET",
    requestPath: "/check.php",
    responseHttpStatus: 200,
    responseContentType: "application/json",
    credentialKeyFingerprint: "sha256:" + "b".repeat(64),
    requestAuthScheme: "unknown",
    receivedAt: "2026-12-19T15:00:00.000Z",
  });
  const row = mapHomsCardEvidenceToPersistence(built);
  assert.equal(row.supplier, "homscard");
  assert.equal(row.provider_status, "cancelled");
  assert.equal(row.provider_order_uuid, ids.supplierUuid);
  assert.equal(row.assurance_note, built.assurance_note);
  assert.equal(row.request_auth_scheme, "unknown");
  assert.equal(row.response_sha256, "\\\\x" + built.response_sha256_hex);
});
