// Prototype only. Not deployed as a Supabase Edge Function.
// Dependencies are injected so auth/RPC boundaries can be tested without secrets or a database.
export const OWNER_ID = "7c6f69ed-7786-43ce-b340-78c4c1f9a4d7";
const MAX_REQUEST_BYTES = 4096;
const MAX_RESPONSE_EVENTS = 25;
const ALLOWED_ORIGIN = "https://baran-club-refund-evidence-v.baran-game.pages.dev";
const ALLOWED_PREFLIGHT_HEADERS = new Set(["authorization", "apikey", "content-type", "x-client-info"]);

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Vary": "Origin",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function readBoundedJson(request) {
  const declaredLength = request.headers.get("Content-Length");
  if (declaredLength !== null && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > MAX_REQUEST_BYTES)) {
    return { error: "Request body too large", status: 413 };
  }
  const contentType = request.headers.get("Content-Type") ?? "";
  const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    return { error: "Content-Type must be application/json", status: 415 };
  }
  if (!request.body) return { error: "Invalid JSON body", status: 400 };

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel();
        return { error: "Request body too large", status: 413 };
      }
      chunks.push(value);
    }
  } catch {
    return { error: "Invalid JSON body", status: 400 };
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { body: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) };
  } catch {
    return { error: "Invalid JSON body", status: 400 };
  }
}

function projectEvidenceResult(result, caseReference) {
  if (!isPlainObject(result) || !Array.isArray(result.events) || result.events.length > MAX_RESPONSE_EVENTS) {
    throw new TypeError("Invalid evidence projection");
  }

  const stringFields = {
    event_reference: 36,
    order_reference: 36,
    supplier: 40,
    attempt_reference: 36,
    request_method: 4,
    request_path: 200,
    credential_key_fingerprint: 71,
    request_auth_scheme: 30,
    response_signature_status: 30,
    evidence_fingerprint: 71,
    evidence_classification: 100,
    assurance_note: 240,
  };
  const projectedEvents = result.events.map((event) => {
    if (!isPlainObject(event)) throw new TypeError("Invalid evidence event");
    const projected = {};
    for (const [field, maxLength] of Object.entries(stringFields)) {
      if (typeof event[field] !== "string" || event[field].length === 0 || event[field].length > maxLength) {
        throw new TypeError("Invalid evidence field");
      }
      projected[field] = event[field];
    }

    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    for (const field of ["event_reference", "order_reference", "attempt_reference"]) {
      if (!uuidPattern.test(projected[field])) throw new TypeError("Invalid evidence reference");
    }
    if (!/^[a-z][a-z0-9_-]{1,39}$/.test(projected.supplier)) throw new TypeError("Invalid supplier");
    if (projected.request_method !== "GET" && projected.request_method !== "POST") {
      throw new TypeError("Invalid request method");
    }
    if (!projected.request_path.startsWith("/") || projected.request_path.includes("?")) {
      throw new TypeError("Request path must be redacted");
    }
    const fingerprintPattern = /^sha256:[0-9a-f]{64}$/i;
    if (!fingerprintPattern.test(projected.evidence_fingerprint) ||
        !fingerprintPattern.test(projected.credential_key_fingerprint)) {
      throw new TypeError("Invalid evidence fingerprint");
    }
    if (!new Set(["hmac-sha256", "bearer", "basic", "none", "unknown"]).has(projected.request_auth_scheme)) {
      throw new TypeError("Invalid request authentication scheme");
    }
    if (!new Set(["not_documented", "absent", "verified", "invalid", "not_checked"]).has(projected.response_signature_status)) {
      throw new TypeError("Invalid response signature status");
    }

    if (!Number.isInteger(event.response_http_status) || event.response_http_status < 100 || event.response_http_status > 599) {
      throw new TypeError("Invalid response HTTP status");
    }
    projected.response_http_status = event.response_http_status;

    for (const field of ["response_content_type", "request_body_fingerprint", "request_hmac_key_fingerprint"]) {
      const item = event[field];
      if (item !== undefined && item !== null && typeof item !== "string") {
        throw new TypeError("Invalid evidence metadata");
      }
      if (field === "response_content_type" && typeof item === "string" && item.length > 120) {
        throw new TypeError("Invalid content type");
      }
      if (field !== "response_content_type" && typeof item === "string" && !fingerprintPattern.test(item)) {
        throw new TypeError("Invalid request fingerprint");
      }
      projected[field] = item ?? null;
    }

    if (!new Set(["cancelled", "rejected", "pending", "unclassified"]).has(event.provider_status)) {
      throw new TypeError("Invalid provider status");
    }
    projected.provider_status = event.provider_status;

    for (const field of ["provider_order_reference", "provider_event_id"]) {
      const item = event[field];
      if (item !== undefined && item !== null && (typeof item !== "string" || item.length > 100)) {
        throw new TypeError("Invalid provider reference");
      }
      projected[field] = item ?? null;
    }
    const uuidPatternForProvider = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (event.provider_order_uuid !== undefined && event.provider_order_uuid !== null &&
        (typeof event.provider_order_uuid !== "string" || !uuidPatternForProvider.test(event.provider_order_uuid))) {
      throw new TypeError("Invalid provider order UUID");
    }
    projected.provider_order_uuid = event.provider_order_uuid ?? null;
    if (event.provider_error_code !== undefined && event.provider_error_code !== null &&
        (typeof event.provider_error_code !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(event.provider_error_code))) {
      throw new TypeError("Invalid provider error code");
    }
    projected.provider_error_code = event.provider_error_code ?? null;
    if (event.provider_error_message_redacted !== undefined && event.provider_error_message_redacted !== null &&
        (typeof event.provider_error_message_redacted !== "string" || event.provider_error_message_redacted.length > 240)) {
      throw new TypeError("Invalid redacted provider error message");
    }
    projected.provider_error_message_redacted = event.provider_error_message_redacted ?? null;
    if (event.provider_amount !== undefined && event.provider_amount !== null) {
      if (typeof event.provider_amount !== "string" || !/^\d+(?:\.\d{1,8})?$/.test(event.provider_amount)) {
        throw new TypeError("Invalid provider amount");
      }
      projected.provider_amount = event.provider_amount;
    } else projected.provider_amount = null;

    if (event.provider_currency !== undefined && event.provider_currency !== null) {
      if (typeof event.provider_currency !== "string" || !/^[A-Z]{3}$/.test(event.provider_currency)) {
        throw new TypeError("Invalid provider currency");
      }
      projected.provider_currency = event.provider_currency;
    } else projected.provider_currency = null;

    if (event.provider_quantity !== undefined && event.provider_quantity !== null) {
      if (!Number.isInteger(event.provider_quantity) || event.provider_quantity < 1) {
        throw new TypeError("Invalid provider quantity");
      }
      projected.provider_quantity = event.provider_quantity;
    } else projected.provider_quantity = null;

    for (const field of ["provider_created_at", "received_at", "recorded_at"]) {
      const item = event[field];
      if (item !== undefined && item !== null && (typeof item !== "string" || !Number.isFinite(Date.parse(item)))) {
        throw new TypeError("Invalid evidence timestamp");
      }
      projected[field] = item ?? null;
    }
    return projected;
  });

  return { case_reference: caseReference, events: projectedEvents };
}

/**
 * Build a testable owner-only, read-only evidence handler.
 *
 * auth.getUser(token) must be backed by Supabase Auth in a future Edge Function.
 * readEvidenceTransaction must be one trusted database transaction that atomically
 * checks the per-owner rate limit, reads the bounded projection, and appends the audit.
 * These dependencies are never supplied by browser input.
 */
export function createOwnerEvidenceReadHandler({ auth, readEvidenceTransaction, requestIdFactory = () => globalThis.crypto.randomUUID() }) {
  if (!auth || typeof auth.getUser !== "function") {
    throw new TypeError("An Auth getUser(token) dependency is required");
  }
  if (typeof readEvidenceTransaction !== "function") {
    throw new TypeError("A trusted atomic readEvidenceTransaction dependency is required");
  }
  if (typeof requestIdFactory !== "function") {
    throw new TypeError("A server-side requestIdFactory is required");
  }

  return async function handle(request) {
    const origin = request.headers.get("Origin");
    if (origin !== null && origin !== ALLOWED_ORIGIN) {
      return json({ error: "Origin not allowed" }, 403);
    }
    if (request.method === "OPTIONS") {
      const requestedMethod = request.headers.get("Access-Control-Request-Method");
      const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") ?? "")
        .split(",").map((header) => header.trim().toLowerCase()).filter(Boolean);
      if (
        (requestedMethod !== null && requestedMethod !== "POST") ||
        requestedHeaders.some((header) => !ALLOWED_PREFLIGHT_HEADERS.has(header))
      ) {
        return json({ error: "Preflight request not allowed" }, 403);
      }
      return new Response("ok", { headers: corsHeaders });
    }
    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405);
    }

    const authorization = request.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) {
      return json({ error: "Authentication required" }, 401);
    }
    const token = authorization.slice(7).trim();
    if (!token) return json({ error: "Authentication required" }, 401);

    let authResult;
    try {
      authResult = await auth.getUser(token);
    } catch {
      return json({ error: "Invalid session" }, 401);
    }
    const user = authResult?.data?.user;
    if (authResult?.error || !user?.id) {
      return json({ error: "Invalid session" }, 401);
    }
    if (user.id !== OWNER_ID) {
      return json({ error: "Owner access required" }, 403);
    }

    const parsed = await readBoundedJson(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    const body = parsed.body;
    if (!isPlainObject(body)) return json({ error: "Invalid request" }, 400);

    const allowedKeys = new Set(["case_reference", "order_id"]);
    if (Object.keys(body).some((key) => !allowedKeys.has(key))) {
      return json({ error: "Unsupported request field" }, 400);
    }
    if (
      typeof body.case_reference !== "string" ||
      body.case_reference.trim().length < 3 ||
      body.case_reference.length > 100
    ) {
      return json({ error: "A valid case_reference is required" }, 400);
    }
    if (
      typeof body.order_id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.order_id)
    ) {
      return json({ error: "A valid order_id is required" }, 400);
    }

    // Actor identity is always derived from the Auth-verified user, never request JSON.
    const caseReference = body.case_reference.trim();
    const orderId = body.order_id;
    let requestId;
    try {
      requestId = requestIdFactory();
    } catch {
      return json({ error: "Evidence read failed" }, 500);
    }
    if (typeof requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return json({ error: "Evidence read failed" }, 500);
    }

    let transaction;
    try {
      transaction = await readEvidenceTransaction({
        p_actor_id: user.id,
        p_case_reference: caseReference,
        p_order_id: orderId,
        p_request_id: requestId,
      });
    } catch {
      // The database transaction must own failure auditing; never return evidence on an uncertain result.
      return json({ error: "Evidence read failed" }, 500);
    }

    if (!isPlainObject(transaction) || transaction.audit_persisted !== true) {
      return json({ error: "Evidence read failed" }, 500);
    }
    if (transaction.outcome === "rate_limited") {
      if (!Array.isArray(transaction.events) || transaction.events.length !== 0) {
        return json({ error: "Evidence read failed" }, 500);
      }
      return json({ error: "Too many requests" }, 429);
    }
    if (transaction.outcome === "failed") {
      if (!Array.isArray(transaction.events) || transaction.events.length !== 0) {
        return json({ error: "Evidence read failed" }, 500);
      }
      return json({ error: "Evidence read failed" }, 500);
    }
    if (transaction.outcome !== "success" && transaction.outcome !== "zero_rows") {
      return json({ error: "Evidence read failed" }, 500);
    }

    let data;
    try {
      data = projectEvidenceResult({ events: transaction.events }, caseReference);
    } catch {
      return json({ error: "Evidence read failed" }, 500);
    }
    if (
      (transaction.outcome === "success" && data.events.length === 0) ||
      (transaction.outcome === "zero_rows" && data.events.length !== 0)
    ) {
      return json({ error: "Evidence read failed" }, 500);
    }
    return json({ data });
  };
}
