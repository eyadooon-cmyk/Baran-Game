import { createClient } from "npm:@supabase/supabase-js@2";
const allowedOrigin = "https://baran-game.pages.dev";
const headers = { "Access-Control-Allow-Origin": allowedOrigin, "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin", "Content-Type": "application/json", "Cache-Control": "no-store" };
function readKeyObject(name: string): string | undefined { const raw = Deno.env.get(name); if (!raw) return undefined; try { return JSON.parse(raw).default; } catch { return undefined; } }
function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers }); }
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const origin = req.headers.get("Origin");
  if (origin && origin !== allowedOrigin) return json({ error: "Origin not allowed" }, 403);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? readKeyObject("SUPABASE_PUBLISHABLE_KEYS");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secretKey = readKeyObject("SUPABASE_SECRET_KEYS");
    if (!url || !anonKey || !serviceKey) return json({ error: "Server configuration is incomplete" }, 500);
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) return json({ error: "Authentication required" }, 401);
    const userClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Invalid session" }, 401);
    const admin = createClient(url, secretKey ?? serviceKey, { global: { headers: { Authorization: `Bearer ${serviceKey}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: isAdmin, error: adminError } = await admin.rpc("admin_is_user", { p_user_id: authData.user.id });
    if (adminError || isAdmin !== true) return json({ error: "Administrator access required" }, 403);
    const now = Date.now();
    const since = new Date(now - 30 * 86400000).toISOString();
    const [{ data: usageRows, error: usageError }, { data: legacyRows, error: legacyError }] = await Promise.all([
      admin.from("ai_usage_events").select("function_name,feature,usage_status,model,input_tokens,output_tokens,total_tokens,created_at").gte("created_at", since).order("created_at", { ascending: false }).limit(10000),
      admin.from("admin_audit_log").select("details,created_at").eq("action", "baran_ai_usage").gte("created_at", since).order("created_at", { ascending: false }).limit(5000)
    ]);
    if (usageError || legacyError) {
      console.error("baran-ai-usage-stats query failed", usageError?.message, legacyError?.message);
      return json({ error: "تعذر قراءة إحصائيات الاستخدام الموحدة." }, 500);
    }
    const rows = usageRows ?? [];
    const legacy = legacyRows ?? [];
    const openai = rows.length + legacy.filter((x: any) => x.details?.route === "openai").length;
    const offline = legacy.filter((x: any) => x.details?.route === "offline").length;
    const recentRows = rows.filter((x: any) => new Date(x.created_at).getTime() >= now - 86400000);
    const recentLegacy = legacy.filter((x: any) => new Date(x.created_at).getTime() >= now - 86400000);
    const openai24h = recentRows.length + recentLegacy.filter((x: any) => x.details?.route === "openai").length;
    const offline24h = recentLegacy.filter((x: any) => x.details?.route === "offline").length;
    const succeeded = rows.filter((x: any) => x.usage_status === "succeeded");
    const failed = rows.filter((x: any) => x.usage_status === "failed");
    const attempted = rows.filter((x: any) => x.usage_status === "attempted");
    const tokensInput = succeeded.reduce((sum: number, x: any) => sum + Number(x.input_tokens || 0), 0);
    const tokensOutput = succeeded.reduce((sum: number, x: any) => sum + Number(x.output_tokens || 0), 0);
    const tokensTotal = succeeded.reduce((sum: number, x: any) => sum + Number(x.total_tokens || 0), 0);
    const byFunction: Record<string, any> = {};
    for (const row of rows) {
      const key = String(row.function_name || "unknown");
      if (!byFunction[key]) byFunction[key] = { requests: 0, succeeded: 0, failed: 0, attempted: 0, input_tokens: 0, output_tokens: 0, total_tokens: 0 };
      const item = byFunction[key];
      item.requests++;
      if (row.usage_status === "succeeded") item.succeeded++;
      else if (row.usage_status === "failed") item.failed++;
      else item.attempted++;
      item.input_tokens += Number(row.input_tokens || 0);
      item.output_tokens += Number(row.output_tokens || 0);
      item.total_tokens += Number(row.total_tokens || 0);
    }
    const total = openai + offline;
    return json({
      period_days: 30,
      openai_attempts: openai,
      offline_reports: offline,
      openai_attempts_24h: openai24h,
      offline_reports_24h: offline24h,
      direct_route_percent: total ? Math.round(offline / total * 100) : 0,
      total_recorded: total,
      records_scanned: rows.length + legacy.length,
      openai_successful_with_token_data: succeeded.length,
      openai_failed: failed.length,
      openai_pending: attempted.length,
      openai_input_tokens: tokensInput,
      openai_output_tokens: tokensOutput,
      openai_total_tokens: tokensTotal,
      usage_by_function: byFunction,
      tracking_coverage: "unified_for_instrumented_functions",
      checked_at: new Date().toISOString(),
      note: "عداد موحد من سجلات قاعدة البيانات؛ لا يستدعي OpenAI ولا يسجل محتوى المحادثات. الرموز والتفصيل متاحان من وقت تفعيل التسجيل الموحد، والسجلات القديمة تظهر كعداد تاريخي فقط."
    });
  } catch (error) {
    console.error("baran-ai-usage-stats request failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "حدث خطأ داخلي أثناء تحميل الإحصائيات." }, 500);
  }
});