/**
 * Isolated HomsCard evidence-envelope adapter.
 *
 * Pure transformation only: no fetch, Supabase client, database write, order
 * settlement, wallet, refund, points, or supplier dispatch.
 *
 * The caller must pass the exact response bytes captured from the HTTP body.
 * Only allow-listed recovery metadata is returned; delivery/player data and
 * arbitrary provider messages are deliberately excluded.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER_REF_RE = /^HC-[A-Za-z0-9-]{1,140}$/i;
const CONFIRMED_REJECTIONS = new Set([100, 103, 109, 110, 112, 113, 114]);

function requireUuid(value, field) {
  const text = String(value ?? "").trim();
  if (!UUID_RE.test(text)) throw new TypeError(`Invalid ${field}`);
  return text.toLowerCase();
}

function safeOrderReference(value) {
  return typeof value === "string" && ORDER_REF_RE.test(value.trim())
    ? value.trim()
    : null;
}

function safeAmount(value) {
  if (value === null || value === undefined || value === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function safeQuantity(value) {
  const quantity = Number(value);
  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
}

function safeTimestamp(value) {
  if (typeof value !== "string" || value.length > 64) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function classify(payload, expectedUuid, requestMethod, requestPath) {
  const providerEnvelopeStatus = String(payload?.status ?? "").toUpperCase();
  if (providerEnvelopeStatus === "ERROR") {
    // Definitive rejection codes are accepted only from the order-creation
    // endpoint. A status-check error is not proof that the original order
    // was rejected and must remain unclassified.
    if (requestMethod !== "POST" || requestPath !== "/order.php") {
      return {
        provider_status: "unclassified",
        evidence_classification: "homscard_unclassified_response",
        assurance_note: "Error came from a status-check response; it is not definitive rejection evidence.",
      };
    }
    const rawCode = payload?.error?.code;
    const code = rawCode === null || rawCode === undefined ? "" : String(rawCode);
    const numericCode = Number(code);
    if (CONFIRMED_REJECTIONS.has(numericCode) && String(numericCode) === code) {
      return {
        provider_status: "rejected",
        provider_order_reference: safeOrderReference(payload?.data?.order_id),
        provider_error_code: code,
        provider_error_message_redacted: "Documented HomsCard rejection; original message intentionally omitted.",
        evidence_classification: "homscard_confirmed_rejection",
        assurance_note: "HTTP response parsed; documented rejection code allow-listed; no financial action performed.",
      };
    }
    return {
      provider_status: "unclassified",
      evidence_classification: "homscard_unclassified_response",
      assurance_note: "Provider error was not an allow-listed definitive rejection; requires manual verification.",
    };
  }

  if (providerEnvelopeStatus !== "OK") {
    return {
      provider_status: "unclassified",
      evidence_classification: "homscard_unclassified_response",
      assurance_note: "Missing or unrecognized provider envelope status; requires manual verification.",
    };
  }

  const rows = Array.isArray(payload.data) ? payload.data
    : payload.data && typeof payload.data === "object" ? [payload.data] : [];
  const matches = rows.filter(row =>
    row && String(row.order_uuid ?? "").trim().toLowerCase() === expectedUuid
  );
  if (matches.length !== 1) {
    return {
      provider_status: "unclassified",
      evidence_classification: "homscard_unclassified_response",
      assurance_note: matches.length === 0
        ? "No exact matching supplier UUID in response; requires manual verification."
        : "Duplicate matching supplier UUID rows; requires manual verification.",
    };
  }

  const row = matches[0];
  const status = String(row.status ?? "").toLowerCase();
  if (status === "cancelled") {
    return {
      provider_status: "cancelled",
      provider_order_reference: safeOrderReference(row.order_id),
      provider_amount: safeAmount(row.price),
      provider_currency: String(row.currency ?? "").toUpperCase() === "USD" ? "USD" : null,
      provider_quantity: safeQuantity(row.quantity),
      provider_created_at: safeTimestamp(row.created_at),
      evidence_classification: "homscard_cancelled_response",
      assurance_note: "Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.",
    };
  }
  if (status === "pending") {
    return {
      provider_status: "pending",
      provider_order_reference: safeOrderReference(row.order_id),
      provider_created_at: safeTimestamp(row.created_at),
      evidence_classification: "homscard_pending_response",
      assurance_note: "Exact supplier UUID matched a pending status; no success or refund is inferred.",
    };
  }

  // Completed responses are deliberately not represented as refund evidence.
  return {
    provider_status: "unclassified",
    provider_order_reference: safeOrderReference(row.order_id),
    evidence_classification: "homscard_unclassified_response",
    assurance_note: "Response is outside the failed-supplier recovery evidence classes; no delivery content is retained.",
  };
}

/**
 * Build a record compatible with the existing isolated owner-evidence table.
 * This function does not persist the record and does not decide any financial
 * outcome. responseBytes must be the exact bytes of the HTTP response body.
 */
export async function buildHomsCardEvidenceEnvelope(input) {
  if (!input || !(input.responseBytes instanceof Uint8Array)) {
    throw new TypeError("responseBytes must be the exact HTTP response bytes");
  }
  const orderId = requireUuid(input.orderId, "orderId");
  const supplierId = requireUuid(input.supplierId, "supplierId");
  const supplierAttemptId = requireUuid(input.supplierAttemptId, "supplierAttemptId");
  const supplierUuid = requireUuid(input.supplierUuid, "supplierUuid");
  const method = String(input.requestMethod ?? "").toUpperCase();
  const path = String(input.requestPath ?? "");
  const credentialFingerprint = String(input.credentialKeyFingerprint ?? "");
  if (!/^sha256:[a-f0-9]{64}$/.test(credentialFingerprint)) {
    throw new TypeError("Invalid credentialKeyFingerprint");
  }
  const authScheme = String(input.requestAuthScheme ?? "unknown");
  if (!["hmac-sha256", "unknown"].includes(authScheme)) {
    throw new TypeError("Invalid requestAuthScheme");
  }
  const hmacFingerprint = input.requestHmacKeyFingerprint ?? null;
  if (hmacFingerprint !== null && !/^sha256:[a-f0-9]{64}$/.test(hmacFingerprint)) {
    throw new TypeError("Invalid requestHmacKeyFingerprint");
  }
  if ((authScheme === "hmac-sha256") !== (hmacFingerprint !== null)) {
    throw new TypeError("requestAuthScheme and HMAC fingerprint do not match");
  }
  if (!((method === "POST" && path === "/order.php") || (method === "GET" && path === "/check.php"))) {
    throw new TypeError("Unsupported HomsCard evidence request path");
  }
  const httpStatus = Number(input.responseHttpStatus);
  if (!Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599) {
    throw new TypeError("Invalid response HTTP status");
  }
  const receivedAt = safeTimestamp(input.receivedAt);
  if (!receivedAt) throw new TypeError("Invalid receivedAt timestamp");

  const digest = await crypto.subtle.digest("SHA-256", input.responseBytes);
  let requestBodySha256Hex = null;
  if (input.requestBodyBytes !== undefined && input.requestBodyBytes !== null) {
    if (!(input.requestBodyBytes instanceof Uint8Array)) throw new TypeError("requestBodyBytes must be Uint8Array");
    const requestDigest = await crypto.subtle.digest("SHA-256", input.requestBodyBytes);
    requestBodySha256Hex = Array.from(new Uint8Array(requestDigest), byte =>
      byte.toString(16).padStart(2, "0")
    ).join("");
  }
  const responseSha256 = Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, "0")
  ).join("");

  let payload = null;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(input.responseBytes));
  } catch {
    payload = null;
  }

  const contentType = String(input.responseContentType ?? "").split(";")[0].trim().toLowerCase();
  const isJson = contentType === "application/json" || contentType.endsWith("+json");
  const allowedContentType = contentType.length <= 120 && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(contentType) ? contentType : null;
  const classified = httpStatus >= 200 && httpStatus < 300 && isJson
    ? classify(payload, supplierUuid, method, path)
    : {
        provider_status: "unclassified",
        evidence_classification: "homscard_unclassified_response",
        assurance_note: httpStatus < 200 || httpStatus >= 300
          ? "Non-success HTTP status; provider payload is not treated as definitive evidence."
          : "Response content type is not JSON; provider payload is not classified.",
      };

  return Object.freeze({
    order_id: orderId,
    supplier_id: supplierId,
    supplier_attempt_id: supplierAttemptId,
    supplier: "homscard",
    ...classified,
    provider_order_uuid: supplierUuid,
    response_sha256_hex: responseSha256,
    credential_key_fingerprint: credentialFingerprint,
    request_hmac_key_fingerprint: hmacFingerprint,
    request_body_sha256_hex: requestBodySha256Hex,
    received_at: receivedAt,
    request_method: method,
    request_path: path,
    response_http_status: httpStatus,
    response_content_type: allowedContentType,
    request_auth_scheme: authScheme,
    response_signature_status: "not_documented",
  });
}
