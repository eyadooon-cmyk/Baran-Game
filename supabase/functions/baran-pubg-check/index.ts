import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "METHOD_NOT_ALLOWED" }, 405);

  const apiKey = Deno.env.get("VOLSEVER_API_KEY");
  if (!apiKey) return json({ ok: false, error: "CHECKER_NOT_CONFIGURED" }, 503);

  let body: { id?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "INVALID_JSON" }, 400);
  }

  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!/^\d{5,20}$/.test(id)) {
    return json({ ok: false, error: "INVALID_PLAYER_ID", message: "أدخل ID صحيحاً مكوّناً من 5 إلى 20 رقماً." }, 400);
  }

  try {
    const upstream = await fetch(
      "https://gate.volsever.com/proxy/api/game/pubg-mobile-global?id=" + encodeURIComponent(id),
      {
        method: "GET",
        headers: { "X-API-KEY": apiKey, "Accept": "application/json" },
        signal: AbortSignal.timeout(12000),
      },
    );

    if (upstream.status === 429) {
      return json({ ok: false, error: "PROVIDER_RATE_LIMIT", message: "وصلنا إلى حد الطلبات المؤقت. حاول لاحقاً." }, 429);
    }

    let result: any;
    try {
      result = await upstream.json();
    } catch {
      return json({ ok: false, error: "INVALID_PROVIDER_RESPONSE" }, 502);
    }

    if (upstream.status === 404 || upstream.status === 400 || result?.status === false) {
      return json({ ok: false, error: "PLAYER_NOT_FOUND", message: "لم يتم العثور على حساب PUBG بهذا الـID. راجع الرقم وحاول مجدداً." }, 200);
    }

    if (!upstream.ok || result?.status !== true || !result?.data?.username) {
      console.error("Volsever PUBG checker returned an unsuccessful response", { status: upstream.status, code: result?.code });
      return json({ ok: false, error: "PROVIDER_UNAVAILABLE" }, 502);
    }

    return json({
      ok: true,
      player: {
        id: String(result.data.user_id ?? id),
        username: String(result.data.username),
        region: result.data.region == null ? null : String(result.data.region),
        level: result.data.level == null ? null : Number(result.data.level),
      },
    });
  } catch (error) {
    console.error("PUBG checker request failed", error instanceof Error ? error.message : "unknown error");
    return json({ ok: false, error: "PROVIDER_CONNECTION_FAILED" }, 502);
  }
});