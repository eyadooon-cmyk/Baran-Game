import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set([
  "https://eyadooon-cmyk.github.io",
  "https://baran-game.pages.dev",
]);

function corsHeaders(origin = ""): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  if (ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function readKeyObject(name: string): string | undefined {
  const raw = Deno.env.get(name);
  if (!raw) return undefined;
  try { return JSON.parse(raw).default; } catch { return undefined; }
}

function normalize(value: unknown): string {
  return String(value ?? "").toLowerCase().normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[ـ]/g, " ").replace(/[^\p{L}\p{N}\s_-]/gu, " ")
    .replace(/\s+/g, " ").trim();
}

function json(body: unknown, status = 200, origin = "") {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders(origin) });
}

const allowedCategories = new Set(["game", "ai", "vpn", "gift_card", "app", "subscription", "wallet"]);

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") ?? "";
  const reply = (body: unknown, status = 200) => json(body, status, origin);

  if (req.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.has(origin)) return new Response("Forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders(origin) });
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origin not allowed" }, 403);
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? readKeyObject("SUPABASE_PUBLISHABLE_KEYS");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secretKey = readKeyObject("SUPABASE_SECRET_KEYS");
    if (!url || !anonKey || !serviceKey) return reply({ error: "Server configuration is incomplete" }, 500);

    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) return reply({ error: "Authentication required" }, 401);

    const userClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) return reply({ error: "Invalid session" }, 401);

    const admin = createClient(url, secretKey ?? serviceKey, {
      global: { headers: { Authorization: "Bearer " + serviceKey } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: isAdmin, error: adminError } = await admin.rpc("admin_is_user", { p_user_id: user.id });
    if (adminError) return reply({ error: "تعذر التحقق من صلاحية المدير." }, 500);
    if (isAdmin !== true) return reply({ error: "Administrator access required" }, 403);

    let body: { action?: string };
    try {
      const parsed: unknown = await req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return reply({ error: "Invalid JSON" }, 400);
      body = parsed as { action?: string };
    } catch { return reply({ error: "Invalid JSON" }, 400); }
    if (body.action !== "audit") return reply({ error: "Unsupported action. This endpoint is audit-only." }, 400);

    const { data: rows, error } = await admin.from("products")
      .select("product_code,name,category,description,price_usd,price_syp,is_active,sort_order,catalog_visible")
      .order("sort_order", { ascending: true })
      .limit(1000);
    if (error) return reply({ error: "تعذر قراءة كتالوج المنتجات." }, 502);

    const products = rows ?? [];
    const nameGroups = new Map<string, any[]>();
    const codeGroups = new Map<string, any[]>();
    const orderGroups = new Map<string, any[]>();
    const reviewItems: any[] = [];
    let invalidCodes = 0, invalidCategories = 0, emptyDescriptions = 0;
    let missingUsd = 0, missingSyp = 0, inactive = 0, notVisible = 0;

    for (const p of products) {
      const issues: string[] = [];
      const code = String(p.product_code ?? "").trim();
      const name = String(p.name ?? "").trim();
      const category = String(p.category ?? "").trim();
      const normalizedName = normalize(name);
      const normalizedCode = code.toUpperCase();
      const orderKey = String(p.sort_order ?? "");
      if (!/^[A-Z0-9][A-Z0-9_-]{1,59}$/.test(code)) { invalidCodes++; issues.push("رمز غير صالح"); }
      if (!name || name.length < 2) issues.push("اسم ناقص");
      if (!allowedCategories.has(category)) { invalidCategories++; issues.push("تصنيف غير معروف"); }
      if (!String(p.description ?? "").trim()) { emptyDescriptions++; issues.push("وصف فارغ"); }
      if (p.price_usd === null || p.price_usd === undefined || Number(p.price_usd) <= 0) { missingUsd++; issues.push("سعر USD فارغ أو صفري"); }
      if (p.price_syp === null || p.price_syp === undefined || Number(p.price_syp) <= 0) { missingSyp++; issues.push("سعر SYP فارغ أو صفري"); }
      if (!p.is_active) { inactive++; issues.push("غير نشط"); }
      if (!p.catalog_visible) { notVisible++; issues.push("غير ظاهر حسب catalog_visible"); }
      if (normalizedName) {
        const group = nameGroups.get(normalizedName) ?? [];
        group.push(p); nameGroups.set(normalizedName, group);
      }
      if (normalizedCode) {
        const group = codeGroups.get(normalizedCode) ?? [];
        group.push(p); codeGroups.set(normalizedCode, group);
      }
      const orderGroup = orderGroups.get(orderKey) ?? [];
      orderGroup.push(p); orderGroups.set(orderKey, orderGroup);
      if (issues.length) reviewItems.push({
        product_code: code || "(بدون رمز)",
        name: name || "(بدون اسم)",
        issues,
      });
    }

    const duplicateNames = [...nameGroups.values()].filter((group) => group.length > 1);
    const duplicateCodes = [...codeGroups.values()].filter((group) => group.length > 1);
    const duplicateOrders = [...orderGroups.values()].filter((group) => group.length > 1 && group[0].sort_order !== null);
    const findings: string[] = [];
    findings.push(duplicateCodes.length
      ? "توجد رموز منتجات مكررة: " + duplicateCodes.map((g) => g.map((p) => p.product_code).join(" / ")).join("؛ ")
      : "لا توجد رموز مكررة ضمن السجلات المقروءة؛ وقيد UNIQUE يمنع تكرار الرمز على مستوى قاعدة البيانات.");
    findings.push(duplicateNames.length
      ? "توجد أسماء متطابقة تحتاج مراجعة: " + duplicateNames.map((g) => g.map((p) => p.product_code + " — " + p.name).join(" / ")).join("؛ ")
      : "لا توجد أسماء متطابقة حرفياً بعد توحيد الحروف والمسافات.");
    if (missingUsd || missingSyp) findings.push("توجد أسعار فارغة أو صفرية؛ لا تعتبر هذه المنتجات جاهزة للبيع قبل مراجعة السعر المعتمد لكل منتج.");
    if (notVisible) findings.push("هناك منتجات catalog_visible=false؛ هذا قد يكون مقصوداً، لذلك تُعرض للمراجعة ولا يتم تغيير ظهورها تلقائياً.");
    if (emptyDescriptions) findings.push("الأوصاف الفارغة فرصة لتحسين وضوح المنتج، وليست سبباً لتعديل تلقائي.");
    if (duplicateOrders.length) findings.push("توجد قيم sort_order متكررة؛ قد تسبب ترتيباً غير حاسم لبعض المنتجات.");
    if (!findings.length) findings.push("لم تُكتشف ملاحظات ضمن قواعد الفحص الحالية.");

    return reply({
      checked_at: new Date().toISOString(),
      read_only: true,
      engine: "baran-product-audit-v1",
      summary: {
        total: products.length,
        active: products.length - inactive,
        inactive,
        visible: products.length - notVisible,
        not_visible: notVisible,
        duplicate_names: duplicateNames.length,
        duplicate_codes: duplicateCodes.length,
        invalid_codes: invalidCodes,
        invalid_categories: invalidCategories,
        empty_descriptions: emptyDescriptions,
        missing_usd_prices: missingUsd,
        missing_syp_prices: missingSyp,
        duplicate_sort_orders: duplicateOrders.length,
      },
      findings,
      review_items: reviewItems.slice(0, 100),
      product_count: products.length,
    });
  } catch (error) {
    console.error("baran-product-audit failed", error instanceof Error ? error.message : "unknown");
    return reply({ error: "حدث خطأ داخلي أثناء تدقيق كتالوج المنتجات." }, 500);
  }
});
