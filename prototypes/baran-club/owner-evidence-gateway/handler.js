// Prototype only. Not deployed as a Supabase Edge Function.
// Dependencies are injected so auth/RPC boundaries can be tested without secrets or a database.
export const OWNER_ID = "7c6f69ed-7786-43ce-b340-78c4c1f9a4d7";
const MAX_REQUEST_BYTES = 4096;
const MAX_RESPONSE_EVENTS = 100;
const ALLOWED_ORIGIN = "https://baran-game.pages.dev";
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
    event_reference: 100,
    order_reference: 100,
    supplier: 40,
    attempt_reference: 100,
    provider_order_reference: 100,
    evidence_fingerprint: 100,
    evidence_classification: 100,
    assurance_note: 240,
  };
  const projectedEvents = result.events.map((event) => {
    if (!isPlainObject(event)) throw new TypeError("Invalid evidence event");
    const projected = {};
    for (const [field, maxLength] of Object.entries(stringFields)) {
      if (event[field] === undefined || event[field] === null) continue;
      if (typeof event[field] !== "string" || event[field].length > maxLength) {
        throw new TypeError("Invalid evidence field");
      }
      projected[field] = event[field];
    }

    if (event.provider_status !== undefined && event.provider_status !== null) {
      const allowedStatuses = new Set(["cancelled", "rejected", "pending", "unclassified"]);
      if (!allowedStatuses.has(event.provider_status)) throw new TypeError("Invalid provider status");
      projected.provider_status = event.provider_status;
    }
    if (event.provider_amount !== undefined && event.provider_amount !== null) {
      if (typeof event.provider_amount !== "string" || !/^\d+(?:\.\d{1,8})?$/.test(event.provider_amount)) {
        throw new TypeError("Invalid provider amount");
      }
      projected.provider_amount = event.provider_amount;
    }
    if (event.provider_currency !== undefined && event.provider_currency !== null) {
      if (typeof event.provider_currency !== "string" || !/^[A-Z]{3}$/.test(event.provider_currency)) {
        throw new TypeError("Invalid provider currency");
      }
      projected.provider_currency = event.provider_currency;
    }
    for (const field of ["received_at", "recorded_at"]) {
      if (event[field] === undefined || event[field] === null) continue;
      if (typeof event[field] !== "string" || !Number.isFinite(Date.parse(event[field]))) {
        throw new TypeError("Invalid evidence timestamp");
      }
      projected[field] = event[field];
    }
    return projected;
  });

  return { case_reference: caseReference, events: projectedEvents };
}

/**
 * Build a testable owner-only, read-only evidence handler.
 *
 * auth.getUser(token) must be backed by Supabase Auth in a future Edge Function.
 * readEvidence must be a server-only, narrow RPC adapter in a future Edge Function.
 * checkRateLimit must enforce a durable per-owner policy in a trusted server boundary.
 * appendAudit must durably append a minimal access event before any evidence is returned.
 * These dependencies are never supplied by browser input.
 */
export function createOwnerEvidenceReadHandler({ auth, readEvidence, appendAudit, checkRateLimit }) {
  if (!auth || typeof auth.getUser !== "function") {
    throw new TypeError("An Auth getUser(token) dependency is required");
  }
  if (typeof readEvidence !== "function") {
    throw new TypeError("A server-only readEvidence dependency is required");
  }
  if (typeof appendAudit !== "function") {
    throw new TypeError("A durable appendAudit dependency is required");
  }
  if (typeof checkRateLimit !== "function") {
    throw new TypeError("A trusted checkRateLimit dependency is required");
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
      body.case_reference.length > 120
    ) {
      return json({ error: "A valid case_reference is required" }, 400);
    }
    if (
      body.order_id !== undefined &&
      (typeof body.order_id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.order_id))
    ) {
      return json({ error: "Invalid order_id" }, 400);
    }

    // Actor identity is always derived from the Auth-verified user, never request JSON.
    const caseReference = body.case_reference.trim();
    const orderId = body.order_id ?? null;

    let withinRateLimit;
    try {
      withinRateLimit = await checkRateLimit({ actor_id: user.id });
    } catch {
      try {
        await appendAudit({
          actor_id: user.id,
          case_reference: caseReference,
          order_id: orderId,
          outcome: "failed",
          rows_returned: 0,
          projection_version: "owner-evidence-v1",
        });
      } catch {
        // Fail closed.
      }
      return json({ error: "Evidence read failed" }, 500);
    }
    if (withinRateLimit !== true) {
      try {
        await appendAudit({
          actor_id: user.id,
          case_reference: caseReference,
          order_id: orderId,
          outcome: "rate_limited",
          rows_returned: 0,
          projection_version: "owner-evidence-v1",
        });
      } catch {
        return json({ error: "Evidence read failed" }, 500);
      }
      return json({ error: "Too many requests" }, 429);
    }

    let data;
    try {
      const result = await readEvidence({
        p_actor_id: user.id,
        p_case_reference: caseReference,
        p_order_id: orderId,
      });
      data = projectEvidenceResult(result, caseReference);
    } catch {
      // A valid, authenticated read attempt is audited even when the adapter/projection fails.
      try {
        await appendAudit({
          actor_id: user.id,
          case_reference: caseReference,
          order_id: orderId,
          outcome: "failed",
          rows_returned: 0,
          projection_version: "owner-evidence-v1",
        });
      } catch {
        // Fail closed; do not disclose whether evidence or audit storage failed.
      }
      return json({ error: "Evidence read failed" }, 500);
    }

    // Do not return evidence unless the minimal access event is durably appended.
    // The production implementation must make the read and audit atomic in one trusted transaction.
    try {
      await appendAudit({
        actor_id: user.id,
        case_reference: caseReference,
        order_id: orderId,
        outcome: data.events.length === 0 ? "zero_rows" : "success",
        rows_returned: data.events.length,
        projection_version: "owner-evidence-v1",
      });
    } catch {
      return json({ error: "Evidence read failed" }, 500);
    }
    return json({ data });
  };
}
