import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set([
  "https://eyadooon-cmyk.github.io",
  "https://baran-game.pages.dev",
]);
function isAllowedOrigin(origin: string): boolean {
  return ALLOWED_ORIGINS.has(origin) ||
    /^https:\/\/[a-z0-9-]+\.baran-game\.pages\.dev$/.test(origin);
}
function corsHeaders(origin = ""): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Content-Type": "application/json",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };
  if (isAllowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function json(body: unknown, status = 200, origin = "") {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders(origin) });
}
function readKeyObject(name: string): string | undefined {
  const raw = Deno.env.get(name);
  if (!raw) return undefined;
  try { return JSON.parse(raw).default; } catch { return undefined; }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") ?? "";
  const respond = (body: unknown, status = 200) => json(body, status, origin);
  if (req.method === "OPTIONS") {
    if (origin && !isAllowedOrigin(origin)) return new Response("Forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders(origin) });
  }
  if (origin && !isAllowedOrigin(origin)) return respond({ error: "Origin not allowed" }, 403);
  if (req.method !== "GET" && req.method !== "POST") return respond({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? readKeyObject("SUPABASE_PUBLISHABLE_KEYS");
    const legacyServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secretKey = readKeyObject("SUPABASE_SECRET_KEYS");
    if (!url || !anonKey || !legacyServiceKey) {
      console.error("baran-club-public configuration missing");
      return respond({ error: "Server configuration is incomplete" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) return respond({ error: "Authentication required" }, 401);

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData?.user) return respond({ error: "Invalid session" }, 401);

    const admin = createClient(url, secretKey ?? legacyServiceKey, {
      global: { headers: { Authorization: `Bearer ${legacyServiceKey}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await admin.from("baran_club_controls")
      .select("club_enabled,points_enabled").eq("id", 1).maybeSingle();
    if (error) {
      console.error("baran-club-public controls read failed", error.message);
      return respond({ error: "تعذر التحقق من حالة BARAN CLUB." }, 500);
    }
    if (!data) return respond({ error: "حالة BARAN CLUB غير مهيأة." }, 503);

    let membership: { active: true; tier_code: string; purchase_total_syp: number; next_tier_code: string | null; next_threshold_syp: number | null; remaining_to_next_tier_syp: number; progress_percent: number; window_start: string; as_of: string } | null = null;
    if (data.club_enabled === true) {
      const { data: membershipData, error: membershipError } =
        await userClient.rpc("baran_club_my_membership");
      const allowedTiers = new Set(["bronze", "silver", "gold", "platinum", "diamond_vip"]);
      if (membershipError || !membershipData || membershipData.active !== true ||
          typeof membershipData.tier_code !== "string" ||
          !allowedTiers.has(membershipData.tier_code)) {
        console.error("baran-club-public membership read failed", membershipError?.message ?? "invalid membership payload");
        return respond({ error: "تعذر تحميل مستوى عضويتك الموثّق." }, 503);
      }
      const numericFields = ["purchase_total_syp", "remaining_to_next_tier_syp", "progress_percent"];
      if (numericFields.some((key) => !Number.isFinite(Number(membershipData[key]))) ||
          typeof membershipData.window_start !== "string" ||
          typeof membershipData.as_of !== "string" ||
          (membershipData.next_tier_code !== null && typeof membershipData.next_tier_code !== "string") ||
          (membershipData.next_threshold_syp !== null && !Number.isFinite(Number(membershipData.next_threshold_syp)))) {
        console.error("baran-club-public membership progress payload invalid");
        return respond({ error: "بيانات تقدم العضوية غير مكتملة." }, 503);
      }
      membership = {
        active: true,
        tier_code: membershipData.tier_code,
        purchase_total_syp: Number(membershipData.purchase_total_syp),
        next_tier_code: membershipData.next_tier_code,
        next_threshold_syp: membershipData.next_threshold_syp === null ? null : Number(membershipData.next_threshold_syp),
        remaining_to_next_tier_syp: Number(membershipData.remaining_to_next_tier_syp),
        progress_percent: Number(membershipData.progress_percent),
        window_start: membershipData.window_start,
        as_of: membershipData.as_of,
      };
    }

    return respond({
      club_enabled: data.club_enabled === true,
      points_enabled: false,
      membership,
    });
  } catch (error) {
    console.error("baran-club-public unexpected error", error instanceof Error ? error.message : "unknown");
    return respond({ error: "تعذر التحقق من حالة BARAN CLUB." }, 500);
  }
});
