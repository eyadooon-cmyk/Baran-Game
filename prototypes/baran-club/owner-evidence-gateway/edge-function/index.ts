// Test-only Supabase Edge Function prototype.
// Deploy only to Baran-Restore-Test. Do not copy into production functions without review.
import { createClient } from "npm:@supabase/supabase-js@2";

const OWNER_ID = "7c6f69ed-7786-43ce-b340-78c4c1f9a4d7";
const ALLOWED_ORIGINS = new Set([
  "https://baran-game.pages.dev",
  "https://baran-club-refund-evidence-verified.baran-game.pages.dev",
]);
const MAX_BODY_BYTES = 4096;
const MAX_EVENTS = 25;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUS_ALLOWLIST = new Set(["cancelled", "rejected", "pending", "unclassified"]);
const PREFLIGHT_HEADERS = new Set(["authorization", "apikey", "content-type", "x-client-info"]);

function readKeyObject(name: string): string | undefined {
  const raw = Deno.env.get(name);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed?.default === "string" ? parsed.default : undefined;
  } catch {
    return undefined;
  }
}

function responseHeaders(origin: string | null): Headers {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  });
  if (origin !== null && ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  return headers;
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: responseHeaders(req.headers.get("Origin")),
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function readBoundedJson(req: Request): Promise<
  { body: unknown } | { error: string; status: number }
> {
  const declaredLength = req.headers.get("Content-Length");
  if (
    declaredLength !== null &&
    (!/^\d+$/.test(declaredLength) || Number(declaredLength) > MAX_BODY_BYTES)
  ) {
    return { error: "Request body too large", status: 413 };
  }
  const mediaType = (req.headers.get("Content-Type") ?? "").split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    return { error: "Content-Type must be application/json", status: 415 };
  }
  if (!req.body) return { error: "Invalid JSON body", status: 400 };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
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

function projectEvent(value: unknown): Record<string, unknown> {
  if (!isPlainObject(value)) throw new TypeError("Invalid evidence event");

  const requiredStrings: Record<string, number> = {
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
  const output: Record<string, unknown> = {};

  for (const [field, max] of Object.entries(requiredStrings)) {
    const item = value[field];
    if (typeof item !== "string" || item.length === 0 || item.length > max) {
      throw new TypeError("Invalid evidence field");
    }
    output[field] = item;
  }

  if (!UUID_RE.test(output.event_reference as string) ||
      !UUID_RE.test(output.order_reference as string) ||
      !UUID_RE.test(output.attempt_reference as string)) {
    throw new TypeError("Invalid evidence reference");
  }
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(output.supplier as string)) {
    throw new TypeError("Invalid supplier");
  }
  if (!/^sha256:[0-9a-f]{64}$/i.test(output.evidence_fingerprint as string) ||
      !/^sha256:[0-9a-f]{64}$/i.test(output.credential_key_fingerprint as string)) {
    throw new TypeError("Invalid evidence fingerprint");
  }
  if (output.request_method !== "GET" && output.request_method !== "POST") {
    throw new TypeError("Invalid request method");
  }
  if (!(output.request_path as string).startsWith("/") || (output.request_path as string).includes("?")) {
    throw new TypeError("Request path must be redacted");
  }
  if (!new Set(["hmac-sha256", "bearer", "basic", "none", "unknown"]).has(output.request_auth_scheme as string)) {
    throw new TypeError("Invalid request authentication scheme");
  }
  if (!new Set(["not_documented", "absent", "verified", "invalid", "not_checked"]).has(output.response_signature_status as string)) {
    throw new TypeError("Invalid response signature status");
  }

  if (!STATUS_ALLOWLIST.has(value.provider_status as string)) {
    throw new TypeError("Invalid provider status");
  }
  output.provider_status = value.provider_status;

  const responseStatus = value.response_http_status;
  if (!Number.isInteger(responseStatus) || (responseStatus as number) < 100 || (responseStatus as number) > 599) {
    throw new TypeError("Invalid HTTP response status");
  }
  output.response_http_status = responseStatus;

  for (const field of ["response_content_type"] as const) {
    const item = value[field];
    if (item !== null && item !== undefined && (typeof item !== "string" || item.length > 120)) {
      throw new TypeError("Invalid content type");
    }
    output[field] = item ?? null;
  }

  for (const field of ["request_body_fingerprint", "request_hmac_key_fingerprint"] as const) {
    const item = value[field];
    if (item !== null && item !== undefined &&
        (typeof item !== "string" || !/^sha256:[0-9a-f]{64}$/i.test(item))) {
      throw new TypeError("Invalid request fingerprint");
    }
    output[field] = item ?? null;
  }

  const quantity = value.provider_quantity;
  if (quantity !== null && quantity !== undefined &&
      (!Number.isInteger(quantity) || (quantity as number) < 1)) {
    throw new TypeError("Invalid provider quantity");
  }
  output.provider_quantity = quantity ?? null;

  const providerCreatedAt = value.provider_created_at;
  if (providerCreatedAt !== null && providerCreatedAt !== undefined &&
      (typeof providerCreatedAt !== "string" || !Number.isFinite(Date.parse(providerCreatedAt)))) {
    throw new TypeError("Invalid provider created timestamp");
  }
  output.provider_created_at = providerCreatedAt ?? null;

  for (const field of ["provider_order_reference", "provider_event_id"] as const) {
    const item = value[field];
    if (item !== null && item !== undefined && (typeof item !== "string" || item.length > 100)) {
      throw new TypeError("Invalid provider reference");
    }
    output[field] = item ?? null;
  }

  const providerOrderUuid = value.provider_order_uuid;
  if (providerOrderUuid !== null && providerOrderUuid !== undefined &&
      (typeof providerOrderUuid !== "string" || !UUID_RE.test(providerOrderUuid))) {
    throw new TypeError("Invalid provider order UUID");
  }
  output.provider_order_uuid = providerOrderUuid ?? null;

  const providerErrorCode = value.provider_error_code;
  if (providerErrorCode !== null && providerErrorCode !== undefined &&
      (typeof providerErrorCode !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(providerErrorCode))) {
    throw new TypeError("Invalid provider error code");
  }
  output.provider_error_code = providerErrorCode ?? null;

  const redactedErrorMessage = value.provider_error_message_redacted;
  if (redactedErrorMessage !== null && redactedErrorMessage !== undefined &&
      (typeof redactedErrorMessage !== "string" || redactedErrorMessage.length > 240)) {
    throw new TypeError("Invalid redacted provider error message");
  }
  output.provider_error_message_redacted = redactedErrorMessage ?? null;

  const amount = value.provider_amount;
  if (amount !== null && amount !== undefined &&
      (typeof amount !== "string" || !/^\d+(?:\.\d{1,8})?$/.test(amount))) {
    throw new TypeError("Invalid provider amount");
  }
  output.provider_amount = amount ?? null;

  const currency = value.provider_currency;
  if (currency !== null && currency !== undefined &&
      (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency))) {
    throw new TypeError("Invalid provider currency");
  }
  output.provider_currency = currency ?? null;

  for (const field of ["received_at", "recorded_at"] as const) {
    const item = value[field];
    if (typeof item !== "string" || !Number.isFinite(Date.parse(item))) {
      throw new TypeError("Invalid evidence timestamp");
    }
    output[field] = item;
  }
  return output;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin !== null && !ALLOWED_ORIGINS.has(origin)) {
    return json(req, { error: "Origin not allowed" }, 403);
  }

  if (req.method === "OPTIONS") {
    const requestedMethod = req.headers.get("Access-Control-Request-Method");
    const requestedHeaders = (req.headers.get("Access-Control-Request-Headers") ?? "")
      .split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
    if (
      (requestedMethod !== null && requestedMethod !== "POST") ||
      requestedHeaders.some((item) => !PREFLIGHT_HEADERS.has(item))
    ) {
      return json(req, { error: "Preflight request not allowed" }, 403);
    }
    return new Response(null, { status: 204, headers: responseHeaders(origin) });
  }

  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) {
    return json(req, { error: "Authentication required" }, 401);
  }
  const token = authorization.slice(7).trim();
  if (!token) return json(req, { error: "Authentication required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ??
    readKeyObject("SUPABASE_PUBLISHABLE_KEYS");
  const serviceRoleJwt = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const secretKey = readKeyObject("SUPABASE_SECRET_KEYS");
  if (!url || !publishableKey || !serviceRoleJwt) {
    return json(req, { error: "Server configuration is incomplete" }, 500);
  }

  const userClient = createClient(url, publishableKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let user: { id: string } | null = null;
  try {
    const result = await userClient.auth.getUser(token);
    user = result.data?.user ? { id: result.data.user.id } : null;
    if (result.error || !user) return json(req, { error: "Invalid session" }, 401);
  } catch {
    return json(req, { error: "Invalid session" }, 401);
  }

  if (user.id !== OWNER_ID) {
    return json(req, { error: "Owner access required" }, 403);
  }

  const parsed = await readBoundedJson(req);
  if ("error" in parsed) return json(req, { error: parsed.error }, parsed.status);
  if (!isPlainObject(parsed.body)) return json(req, { error: "Invalid request" }, 400);

  const allowedKeys = new Set(["case_reference", "order_id"]);
  if (Object.keys(parsed.body).some((key) => !allowedKeys.has(key))) {
    return json(req, { error: "Unsupported request field" }, 400);
  }

  const caseReference = parsed.body.case_reference;
  const orderId = parsed.body.order_id;
  if (
    typeof caseReference !== "string" ||
    caseReference.trim().length < 3 ||
    caseReference.length > 100
  ) {
    return json(req, { error: "A valid case_reference is required" }, 400);
  }
  if (typeof orderId !== "string" || !UUID_RE.test(orderId)) {
    return json(req, { error: "A valid order_id is required" }, 400);
  }

  // Never accept actor_id, role, or request_id from the browser.
  const requestId = crypto.randomUUID();
  const adminClient = createClient(url, secretKey ?? serviceRoleJwt, {
    global: { headers: { Authorization: `Bearer ${serviceRoleJwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let rpcData: unknown;
  try {
    const result = await adminClient.rpc("baran_owner_evidence_read_gateway", {
      p_actor_id: user.id,
      p_case_reference: caseReference.trim(),
      p_order_id: orderId,
      p_request_id: requestId,
    });
    if (result.error) {
      console.error("baran-owner-evidence-read-test: RPC failed", { requestId });
      return json(req, { error: "Evidence read failed" }, 500);
    }
    rpcData = result.data;
  } catch {
    console.error("baran-owner-evidence-read-test: RPC exception", { requestId });
    return json(req, { error: "Evidence read failed" }, 500);
  }

  if (!isPlainObject(rpcData) || rpcData.audit_persisted !== true ||
      !Array.isArray(rpcData.events) || rpcData.events.length > MAX_EVENTS) {
    return json(req, { error: "Evidence read failed" }, 500);
  }

  if (rpcData.outcome === "rate_limited") {
    if (rpcData.events.length !== 0) return json(req, { error: "Evidence read failed" }, 500);
    return json(req, { error: "Too many requests" }, 429);
  }
  if (rpcData.outcome === "failed") {
    if (rpcData.events.length !== 0) return json(req, { error: "Evidence read failed" }, 500);
    return json(req, { error: "Evidence read failed" }, 500);
  }
  if (rpcData.outcome !== "success" && rpcData.outcome !== "zero_rows") {
    return json(req, { error: "Evidence read failed" }, 500);
  }

  let events: Record<string, unknown>[];
  try {
    events = rpcData.events.map(projectEvent);
  } catch {
    return json(req, { error: "Evidence read failed" }, 500);
  }
  if (
    (rpcData.outcome === "success" && events.length === 0) ||
    (rpcData.outcome === "zero_rows" && events.length !== 0)
  ) {
    return json(req, { error: "Evidence read failed" }, 500);
  }

  return json(req, { data: { case_reference: caseReference.trim(), events } });
});
