import { createClient } from "npm:@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) return json({ success: false, error: "Server configuration missing" }, 503);

    const authorization = req.headers.get("Authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return json({ success: false, error: "سجّل الدخول أولاً." }, 401);

    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await userClient.auth.getUser(token);
    if (authError || !auth.user) return json({ success: false, error: "انتهت الجلسة." }, 401);

    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: adminRow, error: adminError } = await admin.from("admin_users")
      .select("user_id").eq("user_id", auth.user.id).maybeSingle();
    if (adminError) return json({ success: false, error: "تعذر التحقق من صلاحية الإدارة." }, 500);
    if (!adminRow) return json({ success: false, error: "هذه العملية مخصصة للإدارة." }, 403);

    const raw = await req.text();
    if (raw.length > 4096) return json({ success: false, error: "حجم الطلب أكبر من المسموح." }, 413);
    let body: any;
    try { body = JSON.parse(raw); } catch { return json({ success: false, error: "بيانات غير صالحة." }, 400); }

    if (body?.action === "snapshot") {
      const { data, error } = await admin.rpc("baran_purchase_controls_snapshot");
      if (error) throw error;
      return json({ success: true, controls: data ?? [] });
    }

    if (body?.action === "prepare_homscard") {
      if (!Deno.env.get("HOMSCARD_API_TOKEN")) {
        return json({ success: false, error: "مفتاح HomsCard API غير موجود في أسرار الخادم." }, 503);
      }
      const { data, error } = await admin.rpc("baran_admin_prepare_homscard_integration", {
        p_actor_id: auth.user.id,
      });
      if (error) return json({ success: false, error: error.message }, 400);
      return json({ ...(data ?? {}), next_step: "افحص الملف الشخصي من لوحة HomsCard، ثم أدر مفاتيح كل فئة ومنتج بشكل مستقل من مركز التحكم." });
    }

    if (body?.action === "execution_snapshot") {
      const { data, error } = await admin.rpc("baran_admin_homscard_execution_snapshot");
      if (error) return json({ success: false, error: "تعذر قراءة حالة تنفيذ HomsCard." }, 500);
      return json(data ?? { success: false, available: false });
    }

    if (body?.action === "set_execution") {
      const enabled = body.enabled;
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (typeof enabled !== "boolean" || reason.length < 5 || reason.length > 500) {
        return json({ success: false, error: "حدد حالة التنفيذ واكتب سبباً واضحاً من 5 إلى 500 حرف." }, 400);
      }
      const { data, error } = await admin.rpc("baran_admin_set_homscard_execution", {
        p_enabled: enabled, p_reason: reason, p_actor_id: auth.user.id,
      });
      if (error) return json({ success: false, error: error.message }, 400);
      return json(data ?? { success: false });
    }

    if (body?.action === "set") {
      const scope = typeof body.scope === "string" ? body.scope : "";
      const scopeKey = typeof body.scope_key === "string" ? body.scope_key.trim().toLowerCase() : "";
      const enabled = body.enabled;
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (!["store", "supplier", "game", "product"].includes(scope) ||
          typeof enabled !== "boolean" || reason.length < 5 || reason.length > 500) {
        return json({ success: false, error: "بيانات مفتاح التحكم أو سبب التغيير غير صالحة." }, 400);
      }
      const { data, error } = await admin.rpc("baran_set_purchase_control", {
        p_scope: scope, p_scope_key: scopeKey, p_enabled: enabled,
        p_reason: reason, p_actor_id: auth.user.id,
      });
      if (error) return json({ success: false, error: error.message }, 400);
      return json(data ?? { success: false });
    }

    return json({ success: false, error: "الإجراء غير مدعوم." }, 400);
  } catch (error) {
    console.error("BARAN_PURCHASE_CONTROLS_FAILED", error instanceof Error ? error.message : String(error));
    return json({ success: false, error: "تعذر تنفيذ طلب التحكم حالياً." }, 500);
  }
});
