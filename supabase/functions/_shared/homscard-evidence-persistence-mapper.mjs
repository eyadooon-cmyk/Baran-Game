/**
 * Pure mapping from the isolated HomsCard evidence envelope to the candidate
 * private evidence RPC shape. This validates the same contract as SQL 010
 * before a candidate reaches the database boundary.
 *
 * No database/network operation is performed here.
 */
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ERROR_CODES = new Set(["100", "103", "109", "110", "112", "113", "114"]);
const REDACTED_ERROR_MESSAGE = "Documented HomsCard rejection; original message intentionally omitted.";
const ASSURANCE_NOTES = new Set([
  "Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.",
  "Exact supplier UUID matched a pending status; no success or refund is inferred.",
  "HTTP response parsed; documented rejection code allow-listed; no financial action performed.",
  "Error came from a status-check response; it is not definitive rejection evidence.",
  "Missing or unrecognized provider envelope status; requires manual verification.",
  "Provider error was not an allow-listed definitive rejection; requires manual verification.",
  "No exact matching supplier UUID in response; requires manual verification.",
  "Duplicate matching supplier UUID rows; requires manual verification.",
  "Response is outside the failed-supplier recovery evidence classes; no delivery content is retained.",
  "Non-success HTTP status; provider payload is not treated as definitive evidence.",
  "Response content type is not JSON; provider payload is not classified.",
]);

function byteaHex(value, field, optional = false) {
  if (value === null && optional) return null;
  if (typeof value !== "string" || !SHA256_HEX_RE.test(value)) {
    throw new TypeError("Invalid " + field + "; expected 32-byte SHA-256 hex");
  }
  return "\\x" + value;
}

function uuid(value, field) {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new TypeError("Invalid " + field);
  }
  return value.toLowerCase();
}

function validTimestamp(value) {
  return typeof value === "string" && value.length <= 64 && Number.isFinite(Date.parse(value));
}

/** Return only columns accepted by the evidence table and ingestion RPC. */
export function mapHomsCardEvidenceToPersistence(envelope) {
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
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
      throw new TypeError("Invalid " + field);
    }
  }

  if (envelope.supplier !== "homscard") throw new TypeError("Invalid supplier");
  if (!/^sha256:[a-f0-9]{64}$/.test(envelope.credential_key_fingerprint)) {
    throw new TypeError("Invalid credential_key_fingerprint");
  }

  const hmacFingerprint = envelope.request_hmac_key_fingerprint ?? null;
  if (hmacFingerprint !== null &&
      (typeof hmacFingerprint !== "string" || !/^sha256:[a-f0-9]{64}$/.test(hmacFingerprint))) {
    throw new TypeError("Invalid request_hmac_key_fingerprint");
  }

  if (!["hmac-sha256", "unknown"].includes(envelope.request_auth_scheme) ||
      (envelope.request_auth_scheme === "hmac-sha256") !== (hmacFingerprint !== null)) {
    throw new TypeError("request_auth_scheme and HMAC fingerprint do not match");
  }

  const validOrderRoute = envelope.request_method === "POST" && envelope.request_path === "/order.php";
  const validCheckRoute = envelope.request_method === "GET" && envelope.request_path === "/check.php";
  if (!validOrderRoute && !validCheckRoute) {
    throw new TypeError("Invalid request method or path");
  }

  if (envelope.response_signature_status !== "not_documented") {
    throw new TypeError("Invalid response_signature_status");
  }
  if (!validTimestamp(envelope.received_at)) throw new TypeError("Invalid received_at");
  if (envelope.provider_created_at != null && !validTimestamp(envelope.provider_created_at)) {
    throw new TypeError("Invalid provider_created_at");
  }

  if (!Number.isInteger(envelope.response_http_status) ||
      envelope.response_http_status < 100 || envelope.response_http_status > 599) {
    throw new TypeError("Invalid response_http_status");
  }
  if (envelope.response_content_type != null &&
      (typeof envelope.response_content_type !== "string" ||
       envelope.response_content_type.length < 1 || envelope.response_content_type.length > 120 ||
       !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(envelope.response_content_type))) {
    throw new TypeError("Invalid response_content_type");
  }

  if (envelope.provider_amount != null &&
      (!Number.isFinite(Number(envelope.provider_amount)) ||
       Number(envelope.provider_amount) < 0 ||
       Number(envelope.provider_amount) > 999999999999.9999)) {
    throw new TypeError("Invalid provider_amount");
  }
  if (envelope.provider_currency != null && envelope.provider_currency !== "USD") {
    throw new TypeError("Invalid provider_currency");
  }
  if (envelope.provider_quantity != null &&
      (!Number.isSafeInteger(envelope.provider_quantity) ||
       envelope.provider_quantity <= 0 ||
       envelope.provider_quantity > 2147483647)) {
    throw new TypeError("Invalid provider_quantity");
  }

  const providerOrderUuid = uuid(envelope.provider_order_uuid, "provider_order_uuid");
  if (envelope.provider_order_reference != null &&
      (typeof envelope.provider_order_reference !== "string" ||
       !/^HC-[A-Za-z0-9-]{1,140}$/i.test(envelope.provider_order_reference))) {
    throw new TypeError("Invalid provider_order_reference");
  }

  const expectedClassification = {
    cancelled: "homscard_cancelled_response",
    pending: "homscard_pending_response",
    rejected: "homscard_confirmed_rejection",
    unclassified: "homscard_unclassified_response",
  }[envelope.provider_status];
  if (!expectedClassification || envelope.evidence_classification !== expectedClassification) {
    throw new TypeError("provider_status and evidence_classification do not match");
  }
  if (!ASSURANCE_NOTES.has(envelope.assurance_note)) {
    throw new TypeError("Invalid assurance_note");
  }

  if (envelope.provider_status === "cancelled" &&
      envelope.assurance_note !== "Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.") {
    throw new TypeError("Cancelled evidence assurance note does not match");
  }
  if (envelope.provider_status === "pending" &&
      envelope.assurance_note !== "Exact supplier UUID matched a pending status; no success or refund is inferred.") {
    throw new TypeError("Pending evidence assurance note does not match");
  }
  if (envelope.provider_status === "rejected" &&
      (envelope.assurance_note !== "HTTP response parsed; documented rejection code allow-listed; no financial action performed." ||
       !ERROR_CODES.has(envelope.provider_error_code) ||
       envelope.provider_error_message_redacted !== REDACTED_ERROR_MESSAGE ||
       !validOrderRoute)) {
    throw new TypeError("Rejected evidence is not definitive or safely redacted");
  }
  if (envelope.provider_status !== "rejected" &&
      (envelope.provider_error_code != null || envelope.provider_error_message_redacted != null)) {
    throw new TypeError("Non-rejection evidence cannot contain provider error details");
  }

  return Object.freeze({
    order_id: uuid(envelope.order_id, "order_id"),
    supplier_id: uuid(envelope.supplier_id, "supplier_id"),
    supplier_attempt_id: uuid(envelope.supplier_attempt_id, "supplier_attempt_id"),
    supplier: "homscard",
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
    request_hmac_key_fingerprint: hmacFingerprint,
    response_signature_status: "not_documented",
    provider_order_uuid: providerOrderUuid,
    provider_error_code: envelope.provider_error_code ?? null,
    provider_error_message_redacted: envelope.provider_error_message_redacted ?? null,
  });
}
