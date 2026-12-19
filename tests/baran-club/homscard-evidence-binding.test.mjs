import test from "node:test";
import assert from "node:assert/strict";
import { bindHomsCardTransportEvidence } from "../../supabase/functions/_shared/homscard-evidence-binding.mjs";

const orderId = "11111111-1111-4111-8111-111111111111";
const supplierId = "22222222-2222-4222-8222-222222222222";
const attemptId = "33333333-3333-4333-8333-333333333333";
const supplierUuid = "44444444-4444-4444-8444-444444444444";
const response = () => ({
  http_status: 200,
  response_bytes: new Uint8Array([0x7b, 0x7d]),
  response_content_type: "application/json",
  response_received_at: "2026-12-19T16:00:00.000Z",
});

test("binds exact order, supplier, attempt and supplier UUID to the captured response", () => {
  const transportResponse = response();
  const result = bindHomsCardTransportEvidence({
    orderId, supplierId, supplierAttemptId: attemptId, supplierUuid,
    requestMethod: "POST", requestPath: "/order.php?ignored=1",
    transportResponse,
  });
  assert.equal(result.ok, true);
  assert.equal(result.adapterInput.orderId, orderId);
  assert.equal(result.adapterInput.supplierId, supplierId);
  assert.equal(result.adapterInput.supplierAttemptId, attemptId);
  assert.equal(result.adapterInput.supplierUuid, supplierUuid);
  assert.equal(result.adapterInput.requestPath, "/order.php");
  assert.equal(result.adapterInput.responseBytes, transportResponse.response_bytes);
  assert.equal(result.adapterInput.responseHttpStatus, 200);
});

test("duplicate create response without attempt_id is explicitly unbindable; never guesses latest", () => {
  const result = bindHomsCardTransportEvidence({
    orderId, supplierId, supplierAttemptId: undefined, supplierUuid,
    requestMethod: "GET", requestPath: "/check.php",
    transportResponse: response(),
  });
  assert.deepEqual(result, { ok: false, reason: "missing_or_invalid_supplier_attempt_id" });
});

test("rejects invalid or missing identity fields independently", () => {
  const base = {
    orderId, supplierId, supplierAttemptId: attemptId, supplierUuid,
    requestMethod: "POST", requestPath: "/order.php",
    transportResponse: response(),
  };
  for (const [field, value, reason] of [
    ["orderId", null, "missing_or_invalid_order_id"],
    ["supplierId", "not-a-uuid", "missing_or_invalid_supplier_id"],
    ["supplierAttemptId", "", "missing_or_invalid_supplier_attempt_id"],
    ["supplierUuid", "bad", "missing_or_invalid_supplier_uuid"],
  ]) {
    const result = bindHomsCardTransportEvidence({ ...base, [field]: value });
    assert.deepEqual(result, { ok: false, reason });
  }
});

test("rejects mismatched method/path and never binds an arbitrary endpoint", () => {
  for (const [requestMethod, requestPath] of [
    ["GET", "/order.php"],
    ["POST", "/check.php"],
    ["GET", "/products.php"],
    ["GET", "/check.php/extra"],
  ]) {
    const result = bindHomsCardTransportEvidence({
      orderId, supplierId, supplierAttemptId: attemptId, supplierUuid,
      requestMethod, requestPath, transportResponse: response(),
    });
    assert.deepEqual(result, { ok: false, reason: "unsupported_transport_route" });
  }
});

test("requires exact bytes, valid HTTP status and timestamp", () => {
  const base = {
    orderId, supplierId, supplierAttemptId: attemptId, supplierUuid,
    requestMethod: "GET", requestPath: "/check.php",
    transportResponse: response(),
  };
  assert.deepEqual(
    bindHomsCardTransportEvidence({ ...base, transportResponse: { ...response(), response_bytes: "raw" } }),
    { ok: false, reason: "missing_exact_response_bytes" },
  );
  assert.deepEqual(
    bindHomsCardTransportEvidence({ ...base, transportResponse: { ...response(), http_status: 99 } }),
    { ok: false, reason: "invalid_response_http_status" },
  );
  assert.deepEqual(
    bindHomsCardTransportEvidence({ ...base, transportResponse: { ...response(), response_received_at: "bad" } }),
    { ok: false, reason: "missing_or_invalid_response_timestamp" },
  );
});
