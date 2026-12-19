/**
 * Fail-closed in-memory binding contract for captured HomsCard responses.
 *
 * This module performs no database access, network calls, classification,
 * persistence, settlement, wallet, refund, or supplier dispatch.
 * A missing attempt ID (including duplicate-create responses that omit it)
 * is deliberately unbindable; callers must not guess or select "latest".
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validUuid(value) {
  return typeof value === "string" && UUID_RE.test(value.trim());
}

export function bindHomsCardTransportEvidence(input) {
  if (!input || typeof input !== "object") {
    return { ok: false, reason: "invalid_input" };
  }

  const method = String(input.requestMethod ?? "").toUpperCase();
  const path = String(input.requestPath ?? "").split("?", 1)[0];
  const allowed = (method === "POST" && path === "/order.php") ||
    (method === "GET" && path === "/check.php");
  if (!allowed) return { ok: false, reason: "unsupported_transport_route" };

  if (!validUuid(input.orderId)) return { ok: false, reason: "missing_or_invalid_order_id" };
  if (!validUuid(input.supplierId)) return { ok: false, reason: "missing_or_invalid_supplier_id" };
  if (!validUuid(input.supplierAttemptId)) {
    return { ok: false, reason: "missing_or_invalid_supplier_attempt_id" };
  }
  if (!validUuid(input.supplierUuid)) return { ok: false, reason: "missing_or_invalid_supplier_uuid" };

  const response = input.transportResponse;
  if (!response || !(response.response_bytes instanceof Uint8Array)) {
    return { ok: false, reason: "missing_exact_response_bytes" };
  }
  const httpStatus = Number(response.http_status);
  if (!Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599) {
    return { ok: false, reason: "invalid_response_http_status" };
  }
  if (typeof response.response_received_at !== "string" ||
      !Number.isFinite(Date.parse(response.response_received_at))) {
    return { ok: false, reason: "missing_or_invalid_response_timestamp" };
  }

  // Return only an in-memory adapter input. The byte array is passed by
  // reference and is never copied, logged, serialized, or persisted here.
  return {
    ok: true,
    adapterInput: Object.freeze({
      orderId: input.orderId.trim().toLowerCase(),
      supplierId: input.supplierId.trim().toLowerCase(),
      supplierAttemptId: input.supplierAttemptId.trim().toLowerCase(),
      supplierUuid: input.supplierUuid.trim().toLowerCase(),
      requestMethod: method,
      requestPath: path,
      responseBytes: response.response_bytes,
      responseHttpStatus: httpStatus,
      responseContentType: response.response_content_type ?? null,
      receivedAt: response.response_received_at,
    }),
  };
}
