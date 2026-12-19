/**
 * Pure mapping from the isolated HomsCard evidence envelope to the existing
 * private.baran_owner_supplier_evidence insert shape.
 *
 * This module performs no database/network operation. PostgreSQL bytea values
 * are represented using PostgreSQL's hex input form (\\x followed by 32 bytes).
 * The caller remains responsible for proving the order/attempt/supplier FK
 * relationship and for any separately approved persistence operation.
 */
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function byteaHex(value, field, optional = false) {
  if (value === null && optional) return null;
  if (typeof value !== "string" || !SHA256_HEX_RE.test(value)) {
    throw new TypeError(`Invalid ${field}; expected 32-byte SHA-256 hex`);
  }
  return `\\x${value}`;
}

function uuid(value, field) {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new TypeError(`Invalid ${field}`);
  }
  return value.toLowerCase();
}

/**
 * Return only columns accepted by the existing evidence table.
 * No generated id/ingested_at values are supplied; database defaults own them.
 */
export function mapHomsCardEvidenceToPersistence(envelope) {
  if (!envelope || typeof envelope !== "object") {
    throw new TypeError("Evidence envelope is required");
  }

  const responseSha256 = byteaHex(envelope.response_sha256_hex, "response_sha256_hex");
  const requestBodySha256 = envelope.request_body_sha256_hex == null
    ? null
    : byteaHex(envelope.request_body_sha256_hex, "request_body_sha256_hex");

  const requiredText = [
    "supplier", "provider_status", "evidence_classification", "assurance_note",
    "received_at", "request_method", "request_path", "request_auth_scheme",
    "credential_key_fingerprint", "response_signature_status",
  ];
  for (const field of requiredText) {
    if (typeof envelope[field] !== "string" || envelope[field].trim() === "") {
      throw new TypeError(`Invalid ${field}`);
    }
  }

  if (!/^sha256:[a-f0-9]{64}$/.test(envelope.credential_key_fingerprint)) {
    throw new TypeError("Invalid credential_key_fingerprint");
  }
  if (envelope.request_hmac_key_fingerprint != null &&
      (typeof envelope.request_hmac_key_fingerprint !== "string" ||
       !/^sha256:[a-f0-9]{64}$/.test(envelope.request_hmac_key_fingerprint))) {
    throw new TypeError("Invalid request_hmac_key_fingerprint");
  }
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(envelope.supplier)) {
    throw new TypeError("Invalid supplier");
  }
  if (!["cancelled", "rejected", "pending", "unclassified"].includes(envelope.provider_status)) {
    throw new TypeError("Invalid provider_status");
  }
  if (envelope.evidence_classification.length > 100 || envelope.assurance_note.length > 240) {
    throw new TypeError("Evidence metadata exceeds database limits");
  }
  if (!["GET", "POST"].includes(envelope.request_method) ||
      typeof envelope.request_path !== "string" ||
      envelope.request_path.length > 200 ||
      !envelope.request_path.startsWith("/") ||
      envelope.request_path.includes("?")) {
    throw new TypeError("Invalid request method or path");
  }
  if (!["hmac-sha256", "bearer", "basic", "none", "unknown"].includes(envelope.request_auth_scheme)) {
    throw new TypeError("Invalid request_auth_scheme");
  }
  if (!["not_documented", "absent", "verified", "invalid", "not_checked"].includes(envelope.response_signature_status)) {
    throw new TypeError("Invalid response_signature_status");
  }
  if (!Number.isInteger(envelope.response_http_status) ||
      envelope.response_http_status < 100 || envelope.response_http_status > 599) {
    throw new TypeError("Invalid response_http_status");
  }
  if (envelope.provider_amount != null &&
      (!Number.isFinite(Number(envelope.provider_amount)) || Number(envelope.provider_amount) < 0)) {
    throw new TypeError("Invalid provider_amount");
  }
  if (envelope.provider_currency != null && !/^[A-Z]{3}$/.test(envelope.provider_currency)) {
    throw new TypeError("Invalid provider_currency");
  }
  if (envelope.provider_quantity != null &&
      (!Number.isSafeInteger(envelope.provider_quantity) || envelope.provider_quantity <= 0)) {
    throw new TypeError("Invalid provider_quantity");
  }
  if (envelope.provider_order_uuid != null &&
      (typeof envelope.provider_order_uuid !== "string" || !UUID_RE.test(envelope.provider_order_uuid))) {
    throw new TypeError("Invalid provider_order_uuid");
  }
  if (envelope.provider_error_code != null &&
      (typeof envelope.provider_error_code !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(envelope.provider_error_code))) {
    throw new TypeError("Invalid provider_error_code");
  }

  return Object.freeze({
    order_id: uuid(envelope.order_id, "order_id"),
    supplier_id: uuid(envelope.supplier_id, "supplier_id"),
    supplier_attempt_id: uuid(envelope.supplier_attempt_id, "supplier_attempt_id"),
    supplier: envelope.supplier,
    provider_order_reference: envelope.provider_order_reference ?? null,
    provider_event_id: null,
    provider_status: envelope.provider_status,
    provider_amount: envelope.provider_amount ?? null,
    provider_currency: envelope.provider_currency ?? null,
    provider_quantity: envelope.provider_quantity ?? null,
    provider_created_at: envelope.provider_created_at ?? null,
    response_sha256: responseSha256,
    evidence_classification: envelope.evidence_classification,
    assurance_note: envelope.assurance_note,
    received_at: envelope.received_at,
    request_method: envelope.request_method,
    request_path: envelope.request_path,
    response_http_status: envelope.response_http_status,
    response_content_type: envelope.response_content_type ?? null,
    credential_key_fingerprint: envelope.credential_key_fingerprint,
    request_body_sha256: requestBodySha256,
    request_auth_scheme: envelope.request_auth_scheme,
    request_hmac_key_fingerprint: envelope.request_hmac_key_fingerprint ?? null,
    response_signature_status: envelope.response_signature_status,
    provider_order_uuid: envelope.provider_order_uuid ?? null,
    provider_error_code: envelope.provider_error_code ?? null,
    provider_error_message_redacted: envelope.provider_error_message_redacted ?? null,
  });
}
