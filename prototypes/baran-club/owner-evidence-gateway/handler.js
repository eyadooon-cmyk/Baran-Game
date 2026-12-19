// Prototype only. Not deployed as a Supabase Edge Function.
// Dependencies are injected so auth/RPC boundaries can be tested without secrets or a database.
export const OWNER_ID = "7c6f69ed-7786-43ce-b340-78c4c1f9a4d7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://baran-game.pages.dev",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Build a testable owner-only, read-only evidence handler.
 *
 * auth.getUser(token) must be backed by Supabase Auth in a future Edge Function.
 * readEvidence must be a server-only, narrow RPC adapter in a future Edge Function.
 * Neither dependency is supplied by browser input.
 */
export function createOwnerEvidenceReadHandler({ auth, readEvidence }) {
  if (!auth || typeof auth.getUser !== "function") {
    throw new TypeError("An Auth getUser(token) dependency is required");
  }
  if (typeof readEvidence !== "function") {
    throw new TypeError("A server-only readEvidence dependency is required");
  }

  return async function handle(request) {
    if (request.method === "OPTIONS") {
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

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }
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

    try {
      // Actor identity is always derived from the Auth-verified user, never request JSON.
      const result = await readEvidence({
        p_actor_id: user.id,
        p_case_reference: body.case_reference.trim(),
        p_order_id: body.order_id ?? null,
      });
      return json({ data: result });
    } catch {
      return json({ error: "Evidence read failed" }, 500);
    }
  };
}
