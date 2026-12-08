import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function readKeyObject(name: string): string | undefined {
  const raw = Deno.env.get(name);
  if (!raw) return undefined;
  try { return JSON.parse(raw).default; } catch { return undefined; }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? readKeyObject("SUPABASE_PUBLISHABLE_KEYS");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secretKey = readKeyObject("SUPABASE_SECRET_KEYS");
    const apiToken = Deno.env.get("SHAMCASH_API_TOKEN");

    if (!url || !anonKey || !serviceKey || !apiToken) {
      return json({ error: "Server configuration incomplete. No registration request was sent." }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!jwt) return json({ error: "Authentication required" }, 401);

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(jwt);
    const user = authData?.user;
    if (authError || !user) return json({ error: "Invalid session" }, 401);

    const admin = createClient(url, secretKey ?? serviceKey, {
      global: { headers: { Authorization: `Bearer ${serviceKey}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: isAdmin, error: adminError } = await admin.rpc("admin_is_user", {
      p_user_id: user.id,
    });
    if (adminError) return json({ error: "Could not verify administrator; no registration request was sent." }, 500);
    if (isAdmin !== true) return json({ error: "Administrator access required" }, 403);

    const webhookUrl = "https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-shamcash-webhook";
    const response = await fetch("https://api.shamcash-api.com/v1/webhook", {
      method: "PUT",
      headers: {
        "Authorization": `Bearer ${apiToken}`,
        "Accept": "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url: webhookUrl }),
      signal: AbortSignal.timeout(20000),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.status === "error" || payload?.success === false) {
      return json({
        registered: false,
        provider_status: response.status,
        error: payload?.message ?? payload?.error ?? "ShamCash API rejected the webhook registration.",
        code: payload?.code ?? null,
      }, 502);
    }

    const signingSecret =
      payload?.data?.signing_secret ??
      payload?.data?.signingSecret ??
      payload?.signing_secret ??
      payload?.signingSecret ??
      payload?.data?.secret ??
      payload?.secret;

    if (typeof signingSecret !== "string" || signingSecret.length < 16) {
      return json({
        registered: true,
        secret_received: false,
        warning: "Provider accepted the request, but no recognized signing-secret field was returned. Do not assume webhook verification is ready.",
        provider_response_keys: payload && typeof payload === "object" ? Object.keys(payload) : [],
      }, 200);
    }

    // This one-time authenticated admin response is non-cacheable. Never log the secret.
    return json({
      registered: true,
      webhook_url: webhookUrl,
      secret_received: true,
      signing_secret: signingSecret,
      next_step: "Copy signing_secret directly into Supabase Edge Function Secrets as SHAMCASH_WEBHOOK_SIGNING_SECRET. Do not share it in chat.",
    }, 200);
  } catch (_error) {
    return json({ error: "Unexpected registration failure. Check function logs without exposing secrets." }, 500);
  }
});