import { createClient } from "npm:@supabase/supabase-js@2";
import { parseHomsCardCheck, normalizeHomsCardCreate } from "../_shared/homscard-validation.mjs";
import { dispatchHomsCardOrder } from "../_shared/homscard-dispatch.mjs";
import { inspectRecentCompleteHomsCardSnapshot } from "../_shared/homscard-catalog-snapshot-policy.mjs";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

function detectTelecomNetwork(value: string): "syriatel" | "mtn" | null {
  const normalized = String(value ?? "").normalize("NFKC");
  if (/سيريتل|سيرياتيل|syriatel/i.test(normalized)) return "syriatel";
  if (/أم\s*تي\s*ان|ام\s*تي\s*ان|MTN/i.test(normalized)) return "mtn";
  return null;
}

function isSyrianMobileNumber(value: string): boolean {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("00963")) digits = digits.slice(5);
  else if (digits.startsWith("963")) digits = digits.slice(3);
  if (digits.startsWith("0")) digits = digits.slice(1);
  return /^9[3-9]\d{7}$/.test(digits);
}

// Read the latest common two-provider market batch directly. The legacy
// rate_decrease_pending state means retail FX was held, not that market evidence
// failed; accept it only while the underlying provider batch remains fresh/agreed.
async function readFreshHomscardBalance(admin: any) {
  const { data, error } = await admin.rpc("baran_homscard_admin_monitor_snapshot");
  if (error || data?.success !== true || !Array.isArray(data.snapshots) || !data.snapshots.length) return null;
  const latest = data.snapshots[0];
  const checkedAt = new Date(String(latest.checked_at ?? "")).getTime();
  const now = Date.now();
  const balance = Number(latest.balance);
  const currency = String(latest.currency ?? "").toUpperCase();
  const status = String(latest.status ?? "").toLowerCase();
  if (!Number.isFinite(checkedAt) || checkedAt > now + 5 * 60 * 1000 ||
      now - checkedAt > 10 * 60 * 1000 ||
      !Number.isFinite(balance) || balance < 0 ||
      !["USD", "SYP"].includes(currency) || !["ok", "low"].includes(status)) return null;
  return { balance, currency, checkedAt };
}

async function readFreshMarketFxEvidence(admin: any) {
  const [{ data: state, error: stateError }, { data: rows, error: rowsError }] = await Promise.all([
    admin.from("fx_rate_state").select("status,last_success_at").eq("id", "main").maybeSingle(),
    admin.from("fx_rate_snapshots")
      .select("id,provider,sell_old,sell_new,source_updated_at,fetched_at")
      .eq("city", "damascus").eq("currency", "USD")
      .in("provider", ["Liraty", "Jihat"])
      .order("fetched_at", { ascending: false }).limit(10),
  ]);
  if (stateError || rowsError || !state ||
      !["success", "rate_decrease_pending"].includes(String(state.status ?? "")) ||
      !Array.isArray(rows) || !rows.length) return null;

  const latestBatchAt = String(rows[0]?.fetched_at ?? "");
  const batch = rows.filter((row: any) => String(row.fetched_at ?? "") === latestBatchAt);
  if (batch.length !== 2 || new Set(batch.map((row: any) => String(row.provider))).size !== 2) return null;
  const liraty = batch.find((row: any) => row.provider === "Liraty");
  const jihat = batch.find((row: any) => row.provider === "Jihat");
  if (!liraty || !jihat) return null;

  const now = Date.now();
  const fetchedAt = new Date(latestBatchAt).getTime();
  const lastSuccessAt = new Date(String(state.last_success_at ?? "")).getTime();
  if (!Number.isFinite(fetchedAt) || fetchedAt > now + 5 * 60 * 1000 ||
      now - fetchedAt > 8 * 60 * 60 * 1000 ||
      !Number.isFinite(lastSuccessAt) || lastSuccessAt > now + 5 * 60 * 1000 ||
      now - lastSuccessAt > 8 * 60 * 60 * 1000 || lastSuccessAt < fetchedAt) return null;

  for (const quote of batch) {
    const sourceUpdatedAt = new Date(String(quote.source_updated_at ?? "")).getTime();
    if (!Number.isFinite(sourceUpdatedAt) || sourceUpdatedAt > now + 5 * 60 * 1000 ||
        now - sourceUpdatedAt > 24 * 60 * 60 * 1000 ||
        !Number.isFinite(Number(quote.sell_old)) || Number(quote.sell_old) <= 0 ||
        !Number.isFinite(Number(quote.sell_new)) || Number(quote.sell_new) <= 0) return null;
  }
  const sellOld = (Number(liraty.sell_old) + Number(jihat.sell_old)) / 2;
  const sellNew = (Number(liraty.sell_new) + Number(jihat.sell_new)) / 2;
  const divergence = Math.abs(Number(liraty.sell_new) - Number(jihat.sell_new)) / sellNew * 100;
  if (!Number.isFinite(sellOld) || sellOld <= 0 || !Number.isFinite(sellNew) || sellNew <= 0 ||
      !Number.isFinite(divergence) || divergence > 2) return null;
  return { sellOld, sellNew, fetchedAt: latestBatchAt };
}


function homscardConfirmedRejection(code: number) {
  return [100, 103, 109, 110, 112, 113, 114].includes(Number(code));
}

function readKeyObject(name: string): string | undefined {
  const raw = Deno.env.get(name);
  if (!raw) return undefined;
  try { return JSON.parse(raw).default; } catch { return undefined; }
}

function homscardHmacTimestamp(): string {
  const random = new Uint32Array(1);
  crypto.getRandomValues(random);
  return String(Math.floor(Date.now() / 1000) - (random[0] % 240));
}

async function homscardRequest(path: string, method: "GET" | "POST", data?: Record<string, unknown>) {
  const token = Deno.env.get("HOMSCARD_API_TOKEN");
  if (!token) throw new Error("HOMSCARD_API_TOKEN_MISSING");
  const body = data ? JSON.stringify(data) : "";
  const timestamp = homscardHmacTimestamp();
  const headers: Record<string,string> = { "api-token": token, "Accept": "application/json" };
  const secret = Deno.env.get("HOMSCARD_HMAC_SECRET") ?? "";
  if (secret) {
    const key = await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),
      {name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const signedPath = "/reseller" + path;
    const message = timestamp + "\n" + method + "\n" + signedPath + "\n" + body;
    const signature = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message))),
      b=>b.toString(16).padStart(2,"0")).join("");
    headers["X-Timestamp"] = timestamp;
    headers["X-Signature"] = signature;
  }
  if (method === "POST") headers["Content-Type"] = "application/json";
  const response = await fetch("https://homscard.com/reseller" + path, {
    method, headers, body: method === "POST" ? body : undefined,
    signal: AbortSignal.timeout(method === "POST" ? 60000 : 20000),
  });
  const raw = await response.text();
  let payload: any;
  let jsonParseOk = true;
  try { payload = raw ? JSON.parse(raw) : {}; } catch { jsonParseOk = false; payload = {}; }
  // Record bounded metadata only for invalid live catalog responses. Never log raw supplier
  // payloads, request headers, tokens, signatures, player IDs, or customer information.
  if (path === "/products.php" && method === "GET" &&
      (response.status !== 200 || payload?.status !== "OK" || !Array.isArray(payload?.data))) {
    const payloadKeys = payload && typeof payload === "object" && !Array.isArray(payload)
      ? Object.keys(payload).slice(0, 20) : [];
    console.error("HOMSCARD_PRODUCTS_RESPONSE_DIAGNOSTIC", {
      http_status: response.status,
      content_type: response.headers.get("content-type"),
      json_parse_ok: jsonParseOk,
      response_body_length: raw.length,
      payload_type: Array.isArray(payload) ? "array" : payload === null ? "null" : typeof payload,
      payload_keys: payloadKeys,
      supplier_status: payload?.status ?? null,
      supplier_error_code: payload?.error?.code == null ? null : String(payload.error.code).slice(0, 40),
      request_id: response.headers.get("x-request-id") ?? response.headers.get("x-correlation-id") ?? response.headers.get("cf-ray"),
    });
  }
  return { http_status: response.status, payload };
}

// Read the complete supplier catalog, including unavailable SKUs. Unavailable products
// remain visible as non-purchasable previews; all order paths recheck live availability.
// A short per-isolate cache avoids repeated full-catalog requests across storefront sections.
const HOMSCARD_FULL_CATALOG_TTL_MS = 20_000;
let homscardFullCatalogCache: {
  expiresAt: number;
  response: { http_status: number; payload: any };
} | null = null;
let homscardFullCatalogPending: Promise<{ http_status: number; payload: any }> | null = null;

async function getHomscardFullCatalog() {
  if (homscardFullCatalogCache && homscardFullCatalogCache.expiresAt > Date.now()) {
    return homscardFullCatalogCache.response;
  }
  if (homscardFullCatalogPending) return homscardFullCatalogPending;
  const pending = homscardRequest("/products.php", "GET").then(response => {
    if (response.http_status === 200 && response.payload?.status === "OK" &&
        Array.isArray(response.payload?.data)) {
      homscardFullCatalogCache = {
        expiresAt: Date.now() + HOMSCARD_FULL_CATALOG_TTL_MS,
        response,
      };
    }
    return response;
  }).finally(() => {
    if (homscardFullCatalogPending === pending) homscardFullCatalogPending = null;
  });
  homscardFullCatalogPending = pending;
  return pending;
}

// Display-only recovery: use a recent, complete, successfully committed sync snapshot
// when the live bulk catalog is unavailable. Checkout continues to call the selected-SKU
// endpoint directly and never consumes this fallback.
async function getRecentCompleteHomsCardCatalog(admin: any) {
  const { data: run, error: runError } = await admin.from("baran_homscard_catalog_sync_runs")
    .select("status,product_count,started_at,completed_at")
    .eq("status", "success").not("completed_at", "is", null)
    .order("completed_at", { ascending: false }).limit(1).maybeSingle();
  if (runError || !run) return null;
  const { data: rows, error: rowsError } = await admin.from("baran_homscard_catalog_cache")
    .select("product_id,product_data,last_seen_at,is_present")
    .eq("is_present", true)
    .gte("last_seen_at", run.started_at)
    .lte("last_seen_at", run.completed_at)
    .order("product_id", { ascending: true })
    .range(0, 9999);
  if (rowsError) return null;
  const inspected = inspectRecentCompleteHomsCardSnapshot({ run, rows: rows ?? [], now: Date.now() } as any);
  if (!inspected.valid) {
    console.info("HOMSCARD_RECENT_CATALOG_SNAPSHOT_REJECTED", {
      reason: inspected.reason,
      expected_count: inspected.expectedCount,
      actual_count: inspected.actualCount,
    });
    return null;
  }
  return {
    http_status: 200,
    payload: {
      status: "OK",
      data: (rows ?? []).map((row: any) => ({ ...row.product_data, id: String(row.product_id) })),
    },
    snapshot_age_ms: inspected.ageMs ?? 0,
  };
}




async function homscardSettleOrder(admin:any,orderId:string,supplierUuid:string,quantity:number,payload:any){
  const rows=Array.isArray(payload?.data)?payload.data:
    payload?.data&&typeof payload.data==="object"?[payload.data]:[];
  const parsed=parseHomsCardCheck({status:payload?.status,data:rows},supplierUuid);
  if(parsed.kind==="completed"){
    if(parsed.quantity!==quantity||parsed.delivery.length>2000){
      const {error}=await admin.rpc("baran_supplier_finalize_order",{p_order_id:orderId,p_result:"unknown",p_reason:"بيانات نجاح المورد لا تطابق UUID أو كمية الطلب أو حد بيانات التسليم."});
      if(error)throw error;
      return {status:"awaiting_supplier",message:"وصل رد غير مطابق للطلب؛ أبقيناه قيد التحقق دون تسوية مالية."};
    }
    const {error:deliveryError}=await admin.from("order_fulfillment")
      .update({supplier_delivery:parsed.delivery}).eq("order_id",orderId);
    if(deliveryError)throw deliveryError;
    const {error}=await admin.rpc("baran_supplier_finalize_order",{
      p_order_id:orderId,p_result:"succeeded",p_supplier_reference:parsed.supplierOrderId,
      p_supplier_unit_cost:parsed.totalCost/parsed.quantity,p_cost_currency:"USD",p_reason:null,
    });
    if(error)throw error;
    return {status:"completed",message:"تم تأكيد تنفيذ الطلب."};
  }
  if(parsed.kind==="failed"){
    const {error}=await admin.rpc("baran_supplier_finalize_order",{
      p_order_id:orderId,p_result:"failed",p_supplier_reference:parsed.supplierOrderId,
      p_reason:"تم تأكيد إلغاء الطلب؛ تم طلب استرداد المبلغ لمحفظة الزبون.",
    });
    if(error)throw error;
    return {status:"rejected",message:"أُلغي الطلب لدى المورد وتمت معالجة الاسترداد."};
  }
  const {error}=await admin.rpc("baran_supplier_finalize_order",{
    p_order_id:orderId,p_result:"unknown",
    p_reason:parsed.reason||"الطلب قيد التحقق أو لم تصل نتيجة مؤكدة بعد.",
  });
  if(error)throw error;
  return {status:"awaiting_supplier",message:"الطلب قيد التنفيذ أو التحقق؛ لن نكرر الإرسال أو الاسترداد قبل تأكيد النتيجة."};
}

async function homscardDispatchOrder(admin:any,created:any,orderId:string,supplierSku:string,supplierUuid:string,quantity:number,playerId:string){
  return dispatchHomsCardOrder({
    created,orderId,supplierSku,supplierUuid,quantity,playerId,
    requestSupplier:homscardRequest,
    settleOrder:(payload:any)=>homscardSettleOrder(admin,orderId,supplierUuid,quantity,payload),
    finalizeUnknown:async(reason:string)=>{
      const {error}=await admin.rpc("baran_supplier_finalize_order",{
        p_order_id:orderId,p_result:"unknown",p_reason:reason,
      });
      if(error)throw error;
    },
    finalizeRejected:async(code:number,reason:string)=>{
      const {error}=await admin.rpc("baran_supplier_finalize_order",{
        p_order_id:orderId,p_result:"failed",p_reason:"رفض مؤكد من جهة التنفيذ (code "+code+"): "+reason,
      });
      if(error)throw error;
    },
    normalizeCreate:normalizeHomsCardCreate,
    isConfirmedRejection:homscardConfirmedRejection,
    logger:(event:string,error:unknown)=>console.error(event,String(error)),
  });
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "طريقة الطلب غير مسموحة." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? readKeyObject("SUPABASE_PUBLISHABLE_KEYS");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? readKeyObject("SUPABASE_SECRET_KEYS");
    if (!url || !anonKey || !serviceKey) {
      console.error("BARAN_ORDER_GATEWAY_CONFIG_MISSING", {
        url: !!url, publishableKey: !!anonKey, serviceKey: !!serviceKey,
      });
      return json({ error: "إعدادات بوابة الطلبات غير مكتملة على الخادم.", code: "SERVER_CONFIG_MISSING" }, 503);
    }

    const rawBody = await req.text();
    if (rawBody.length > 8192) return json({ error: "حجم البيانات أكبر من المسموح." }, 413);
    let body: any;
    try { body = JSON.parse(rawBody); } catch { return json({ error: "بيانات الطلب غير صالحة." }, 400); }
    const requestPlayerId = typeof body.player_id === "string" ? body.player_id.trim() : "";
    const isPublicTelecomCatalog = body?.action === "homscard_telecom_catalog";
    const isPublicWalletCatalog = body?.action === "baran_wallet_catalog";
    const isPublicVariableCatalog = body?.action === "homscard_variable_catalog" || body?.action === "homscard_app_catalog";
    const isPublicStorefrontCategories = body?.action === "baran_storefront_categories";
    const isPublicStoreSearchCatalog = body?.action === "baran_store_search_catalog";
    let user: any = null;

    // Public visitors may read limited storefront catalogs only. Every order, quote, and account action
    // still requires a valid authenticated session.
    if (!isPublicTelecomCatalog && !isPublicWalletCatalog && !isPublicVariableCatalog && !isPublicStorefrontCategories && !isPublicStoreSearchCatalog) {
      const authHeader = req.headers.get("Authorization") ?? "";
      const accessToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
      if (!accessToken) return json({ error: "سجّل الدخول أولاً." }, 401);

      const userClient = createClient(url, anonKey, {
        global: { headers: { Authorization: "Bearer " + accessToken } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
      user = authData?.user ?? null;
      if (authError || !user) return json({ error: "انتهت الجلسة. سجّل الدخول مجدداً." }, 401);
    }

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    if (body?.action !== "catalog_report" && !isPublicTelecomCatalog && !isPublicWalletCatalog && !isPublicVariableCatalog && !isPublicStorefrontCategories && !isPublicStoreSearchCatalog) {
      const { data: control, error: controlError } = await admin.from("customer_account_controls")
        .select("status,banned_until").eq("user_id", user.id).maybeSingle();
      if (controlError) return json({ error: "تعذر التحقق من حالة حماية الحساب." }, 500);
      if (control?.status === "banned" &&
          (!control.banned_until || new Date(control.banned_until).getTime() > Date.now())) {
        return json({ error: "هذا الحساب موقوف حالياً. تواصل مع الإدارة." }, 403);
      }
    }

    if (body?.action === "baran_storefront_categories") {
      // This endpoint is intentionally public/read-only. Use the publishable client so
      // the public-read grants and RLS policies apply; service_role is not granted
      // SELECT on the manager-owned category and placement tables.
      const publicReader = createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const [{ data: categories, error: categoriesError }, { data: placements, error: placementsError }] = await Promise.all([
        publicReader.from("storefront_categories").select("id,name,parent_id,sort_order").eq("is_active", true).order("sort_order").order("name"),
        publicReader.from("product_storefront_placements").select("category_id,product_id").eq("is_visible", true)
      ]);
      if (categoriesError || placementsError) {
        console.error("BARAN_STOREFRONT_PUBLIC_READ_FAILED", {
          categories: categoriesError?.message ?? null,
          placements: placementsError?.message ?? null,
        });
        return json({ success: false, error: "تعذر تحميل أقسام المتجر حالياً." }, 503);
      }
      const productIds = [...new Set((placements ?? []).map((p: any) => p.product_id).filter(Boolean))];
      const { data: products, error: productsError } = productIds.length
        ? await publicReader.from("products").select("id,is_active,catalog_visible").in("id", productIds)
        : { data: [], error: null };
      if (productsError) {
        console.error("BARAN_STOREFRONT_PUBLIC_PRODUCTS_READ_FAILED", productsError.message);
        return json({ success: false, error: "تعذر التحقق من المنتجات المعروضة." }, 503);
      }
      const visibleIds = new Set((products ?? []).filter((p: any) => p.is_active === true && p.catalog_visible === true).map((p: any) => String(p.id)));
      const counts = new Map<string, number>();
      for (const placement of placements ?? []) {
        if (visibleIds.has(String(placement.product_id))) counts.set(String(placement.category_id), (counts.get(String(placement.category_id)) ?? 0) + 1);
      }
      const activeCategories = (categories ?? []).filter((c: any) =>
        (counts.get(String(c.id)) ?? 0) > 0 || (categories ?? []).some((child: any) =>
          String(child.parent_id ?? "") === String(c.id) && (counts.get(String(child.id)) ?? 0) > 0));
      const withCounts = activeCategories.map((c: any) => ({
        ...c,
        product_count: (categories ?? []).filter((child: any) => String(child.parent_id ?? "") === String(c.id))
          .reduce((sum: number, child: any) => sum + (counts.get(String(child.id)) ?? 0), counts.get(String(c.id)) ?? 0),
        direct_product_count: counts.get(String(c.id)) ?? 0
      }));
      return json({ success: true, categories: withCounts, fetched_at: new Date().toISOString(),
        can_purchase: false, can_create_order: false, charged: false, order_created: false });
    }

    if (body?.action === "baran_store_search_catalog") {
      // Public, read-only search catalog. Local visibility is the manager's allowlist;
      // HomsCard-linked products additionally require a fresh, present, available SKU
      // whose current supplier cost is valid; sale-floor checks remain on checkout paths.
      const { data: products, error: productsError } = await admin.from("products")
        .select("id,product_code,name,description,category,catalog_group,price_usd,price_syp,is_active,sort_order")
        .eq("is_active", true).eq("catalog_visible", true).order("sort_order", { ascending: true });
      if (productsError) return json({ success: false, error: "تعذر تحميل المنتجات المعتمدة للبحث." }, 503);

      const { data: supplier, error: supplierError } = await admin.from("suppliers")
        .select("id,is_active").ilike("name", "HomsCard").maybeSingle();
      if (supplierError) return json({ success: false, error: "تعذر التحقق من جاهزية كتالوج المنتجات." }, 503);

      const productIds = (products ?? []).map((product: any) => product.id).filter(Boolean);
      let mappings: any[] = [];
      if (productIds.length) {
        const { data, error } = await admin.from("supplier_products")
          .select("product_id,supplier_id,supplier_sku,is_preferred,unit_cost,currency")
          .in("product_id", productIds);
        if (error) return json({ success: false, error: "تعذر التحقق من ربط المنتجات المعتمدة." }, 503);
        mappings = data ?? [];
      }

      const mappingsByProduct = new Map<string, any[]>();
      for (const mapping of mappings) {
        const key = String(mapping.product_id);
        if (!mappingsByProduct.has(key)) mappingsByProduct.set(key, []);
        mappingsByProduct.get(key)!.push(mapping);
      }
      const skus = [...new Set(mappings.map((mapping: any) => String(mapping.supplier_sku ?? "").trim())
        .filter((sku: string) => /^\d{1,10}$/.test(sku)))];
      let cacheRows: any[] = [];
      if (skus.length) {
        const { data, error } = await admin.from("baran_homscard_catalog_cache")
          .select("product_id,product_data,last_seen_at,is_present")
          .in("product_id", skus).eq("is_present", true);
        if (error) return json({ success: false, error: "تعذر التحقق من توفر منتجات المورد." }, 503);
        cacheRows = data ?? [];
      }
      const cacheBySku = new Map(cacheRows.map((row: any) => [String(row.product_id), row]));
      const now = Date.now();
      const approvedProducts = (products ?? []).filter((product: any) => {
        const linked = mappingsByProduct.get(String(product.id)) ?? [];
        // Products without a HomsCard mapping remain eligible as explicitly approved local/manual items.
        if (!linked.length) return true;
        // Fail closed for every supplier mapping except the currently verified HomsCard adapter.
        // Unknown suppliers stay hidden until they implement the same freshness/availability/cost contract.
        if (linked.length !== 1 || !supplier?.id || String(linked[0].supplier_id) !== String(supplier.id) ||
            supplier.is_active !== true) return false;
        const mapping = linked[0];
        const sku = String(mapping.supplier_sku ?? "").trim();
        const cached: any = cacheBySku.get(sku);
        const seenAt = Date.parse(String(cached?.last_seen_at ?? ""));
        const age = now - seenAt;
        const cost = Number(cached?.product_data?.price);
        return mapping.is_preferred === true && String(mapping.currency ?? "").toUpperCase() === "USD" &&
          /^\d{1,10}$/.test(sku) && cached?.is_present === true && cached?.product_data?.available === true &&
          Number.isFinite(seenAt) && age >= 0 && age <= 60 * 60 * 1000 &&
          Number.isFinite(cost) && cost > 0 && Number.isFinite(Number(mapping.unit_cost)) && Number(mapping.unit_cost) > 0;
      });
      return json({ success: true, products: approvedProducts, fetched_at: new Date().toISOString(),
        can_purchase: false, can_create_order: false, charged: false, order_created: false });
    }

    if (body?.action === "catalog_report") {
      const { data: adminRecord, error: adminCheckError } = await admin
        .from("admin_users")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (adminCheckError) {
        console.error("BARAN_CATALOG_REPORT_ADMIN_CHECK_FAILED", adminCheckError.message);
        return json({ error: "تعذر التحقق من صلاحية الإدارة." }, 500);
      }
      if (!adminRecord) return json({ error: "هذا التقرير مخصص لحسابات الإدارة فقط." }, 403);

      const { data: report, error: reportError } = await admin.rpc("baran_admin_catalog_readiness");
      if (reportError) {
        console.error("BARAN_CATALOG_REPORT_RPC_FAILED", reportError.message);
        return json({ error: "تعذر إنشاء تقرير جاهزية المنتجات." }, 500);
      }
      return json({ success: true, report });
    }


    // Live, read-only HomsCard telecom catalog. Prices come from /products.php
    // after the reseller account discount; never use the stored page-audit price.
    // Public, read-only wallet catalog. Only the three BARAN-approved wallet SKUs are exposed.
    // Supplier credentials and raw catalog data remain server-side; this action never creates orders.
    if (isPublicWalletCatalog) {
      const approved = new Map([
        ["HOMSCARD_WALLET_USDT_BEP20", "usdt"],
        ["HOMSCARD_WALLET_WHISH_MONEY", "whish"],
        ["HOMSCARD_WALLET_SHAM_CASH", "sham"],
      ]);
      let liveResponse: { http_status: number; payload: any };
      try {
        liveResponse = await homscardRequest("/products.php?available=1", "GET");
      } catch (error) {
        console.error("BARAN_WALLET_LIVE_CATALOG_FAILED", error instanceof Error ? error.message : String(error));
        return json({ success: false, error: "تعذر تحديث بيانات المحافظ مباشرة الآن." }, 503);
      }
      if (liveResponse.http_status !== 200 || liveResponse.payload?.status !== "OK" ||
          !Array.isArray(liveResponse.payload?.data)) {
        console.error("BARAN_WALLET_LIVE_CATALOG_BAD_RESPONSE", {
          http_status: liveResponse.http_status,
          response_status: liveResponse.payload?.status ?? null,
        });
        return json({ success: false, error: "لم تصل بيانات مباشرة صالحة للمحافظ." }, 503);
      }

      const { data: productRows, error: productsError } = await admin.from("products")
        .select("id,product_code,name,markup_percent,price_syp")
        .eq("is_active", true).in("product_code", [...approved.keys()]);
      if (productsError) return json({ success: false, error: "تعذر تحميل إعدادات المحافظ." }, 503);
      const { data: settings, error: settingsError } = await admin.from("store_settings")
        .select("product_markup_percent").eq("id", "main").maybeSingle();
      if (settingsError || !settings) return json({ success: false, error: "تعذر تحميل إعدادات التسعير." }, 503);
      const defaultMarkup = Number(settings.product_markup_percent);
      const marketFxEvidence = await readFreshMarketFxEvidence(admin);
      const marketRateNew = Number(marketFxEvidence?.sellNew);
      if (!Number.isFinite(defaultMarkup) || defaultMarkup < 0 ||
          !marketFxEvidence || !Number.isFinite(marketRateNew) || marketRateNew <= 0) {
        return json({ success: false, error: "إعدادات التسعير أو سعر السوق غير متاحة." }, 503);
      }
      const { data: walletSupplier, error: supplierError } = await admin.from("suppliers")
        .select("id").ilike("name", "HomsCard").eq("is_active", true).maybeSingle();
      if (supplierError || !walletSupplier) return json({ success: false, error: "تعذر التحقق من ربط المحافظ." }, 503);
      const productIds = (productRows ?? []).map((row: any) => row.id);
      const { data: mappings, error: mappingsError } = await admin.from("supplier_products")
        .select("product_id,supplier_sku,is_preferred")
        .eq("supplier_id", walletSupplier.id).eq("is_preferred", true).in("product_id", productIds);
      if (mappingsError) return json({ success: false, error: "تعذر التحقق من ربط المحافظ." }, 503);
      const mappingByProduct = new Map((mappings ?? []).map((row: any) => [String(row.product_id), row]));
      const liveById = new Map<string, any>((liveResponse.payload.data ?? [])
        .map((item: any) => [String(item?.id ?? "").trim(), item]));

      const products = [];
      for (const product of productRows ?? []) {
        const walletKey = approved.get(String(product.product_code));
        const mapping: any = mappingByProduct.get(String(product.id));
        if (!walletKey || !mapping) continue;
        const sku = String(mapping.supplier_sku ?? "").trim();
        if (!["1217", "1218", "1219"].includes(sku)) continue;
        const live = liveById.get(sku);
        if (!live || live.available !== true ||
            String(live.category ?? "").trim() !== "محافظ" ||
            String(live.product_type ?? "").toLowerCase() !== "quantity") continue;
        const cost = Number(live.price);
        const limits = live.qty_values && typeof live.qty_values === "object" && !Array.isArray(live.qty_values)
          ? live.qty_values : {};
        const min = Number(limits.min), max = Number(limits.max);
        const markup = Number(product.markup_percent ?? defaultMarkup);
        if (!Number.isFinite(cost) || cost <= 0 ||
            !Number.isSafeInteger(min) || !Number.isSafeInteger(max) ||
            min < 1 || max < min || !Number.isFinite(markup) || markup < 0) continue;
        const params = Array.isArray(live.params)
          ? live.params.filter((value: unknown) => typeof value === "string" && value.trim()).slice(0, 4)
          : [];
        const targetLabel = params.length ? String(params[0]).trim().slice(0, 120) : "بيانات الحساب";
        const saleUnitUsd = Number((cost * (1 + markup / 100)).toFixed(8));
        const saleUnitSyp = Number(product.price_syp);
        if (!Number.isFinite(saleUnitSyp) || saleUnitSyp <= 0) continue;
        products.push({
          wallet_key: walletKey,
          name: String(product.name ?? "").trim().slice(0, 100),
          min_quantity: min,
          max_quantity: max,
          target_label: targetLabel,
          sale_unit_usd: saleUnitUsd,
          sale_unit_syp: saleUnitSyp,
          market_rate_new: marketRateNew,
          available: true,
        });
      }
      return json({
        success: true,
        mode: "live_read_only_wallet_catalog",
        fetched_at: new Date().toISOString(),
        products,
        can_purchase: false,
        can_create_order: false,
        charged: false,
        order_created: false,
      });
    }

    if (body?.action === "homscard_telecom_catalog") {
      let supplierResponse: { http_status: number; payload: any };
      try {
        supplierResponse = await homscardRequest("/products.php?available=1", "GET");
      } catch (error) {
        console.error("HOMSCARD_TELECOM_LIVE_CATALOG_FAILED", error instanceof Error ? error.message : String(error));
        return json({ success: false, error: "تعذر الاتصال بالكتالوج المباشر. لم نعرض أسعاراً قديمة." }, 503);
      }
      const payload = supplierResponse.payload;
      if (supplierResponse.http_status !== 200 || payload?.status !== "OK" || !Array.isArray(payload?.data)) {
        console.error("HOMSCARD_TELECOM_LIVE_CATALOG_BAD_RESPONSE", {
          http_status: supplierResponse.http_status,
          supplier_status: payload?.status ?? null,
          supplier_error_code: payload?.error?.code ?? null,
        });
        return json({ success: false, error: "لم يصل رد صالح من الكتالوج المباشر. لم نعرض بيانات مخزنة." }, 503);
      }

      const { data: telecomSupplier, error: telecomSupplierError } = await admin.from("suppliers")
        .select("id").ilike("name", "HomsCard").eq("is_active", true).maybeSingle();
      if (telecomSupplierError) return json({ success: false, error: "تعذر قراءة ربط منتجات الاتصالات." }, 503);
      const { data: localTelecomProducts, error: localTelecomError } = await admin.from("products")
        .select("id,product_code,name,category,price_usd,price_syp,markup_percent,is_active,catalog_visible")
        .eq("category", "telecom").eq("is_active", true).eq("catalog_visible", true);
      if (localTelecomError) return json({ success: false, error: "تعذر قراءة المنتجات المعتمدة للاتصالات." }, 503);
      const localIds = (localTelecomProducts ?? []).map((p: any) => p.id);
      const { data: telecomMappings, error: telecomMappingError } = localIds.length && telecomSupplier
        ? await admin.from("supplier_products").select("product_id,supplier_sku,is_preferred,unit_cost,currency,input_schema")
            .eq("supplier_id", telecomSupplier.id).eq("is_preferred", true).in("product_id", localIds)
        : { data: [], error: null };
      if (telecomMappingError) return json({ success: false, error: "تعذر قراءة ربط SKU الاتصالات." }, 503);
      const localBySku = new Map<string, any>();
      for (const mapping of telecomMappings ?? []) {
        const product = (localTelecomProducts ?? []).find((p: any) => String(p.id) === String(mapping.product_id));
        if (product && mapping.is_preferred === true) localBySku.set(String(mapping.supplier_sku), { product, mapping });
      }

      const products = [];
      let excludedUnavailable = 0;
      let excludedUnmatched = 0;
      for (const item of payload.data) {
        const id = String(item?.id ?? "").trim();
        const name = String(item?.name ?? "").trim().slice(0, 120);
        const category = String(item?.category ?? "").trim();
        const networkText = category + " " + name;
        const network = /سيريتل|سيرياتيل|syriatel/i.test(networkText) ? "سيريتل"
          : /(?:أم\s*تي\s*ان|ام\s*تي\s*ان|MTN)/i.test(networkText) ? "MTN" : "";
        if (!network) {
          if (/اتصالات|telecom|mobile\s*credit/i.test(category)) excludedUnmatched++;
          continue;
        }
        if (item?.product_type !== "package") continue;
        const cost = Number(item?.price);
        if (item?.available !== true || !Number.isFinite(cost) || cost <= 0) {
          excludedUnavailable++;
          continue;
        }
        if (!/^\d{1,10}$/.test(id) || !name) {
          excludedUnmatched++;
          continue;
        }
        const selectedLink = localBySku.get(id);
        const selectedProduct = selectedLink?.product;
        const selectedMapping = selectedLink?.mapping;
        const params = Array.isArray(item?.params)
          ? item.params.filter((value: unknown) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 100)
              .slice(0, 8).map((value: string) => value.trim())
          : [];
        const inputSchema = Array.isArray(selectedMapping?.input_schema) ? selectedMapping.input_schema : [];
        const selectedForCheckout = Boolean(selectedProduct && selectedMapping) &&
          selectedProduct.category === "telecom" && selectedMapping.currency === "USD" &&
          Number(selectedProduct.markup_percent) === 2 &&
          Number(selectedProduct.price_usd) + 0.000001 >= Number((cost * 1.02).toFixed(8)) &&
          Number(selectedProduct.price_syp) + 0.001 >= Math.ceil(cost * 1.02 * 150 - 0.000000001) &&
          params.length === 1 && /player\s*id|معرف اللاعب|ايدي اللاعب|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل/i.test(params[0]) &&
          inputSchema.length === 1 && inputSchema[0]?.required === true &&
          /player\s*id|معرف اللاعب|ايدي اللاعب|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل/i.test(String(inputSchema[0]?.label ?? "") + " " + String(inputSchema[0]?.name ?? ""));
        // Only manager-approved local SYP retail prices are customer-visible.
        // Unlinked live supplier rows remain excluded; never invent a retail price from USD cost.
        if (!selectedForCheckout) {
          excludedUnmatched++;
          continue;
        }
        const salePriceSyp = Number(selectedProduct.price_syp);
        if (!Number.isFinite(salePriceSyp) || salePriceSyp <= 0) {
          excludedUnmatched++;
          continue;
        }
        const image = typeof item?.image === "string" && item.image.length <= 1200 && /^https:\/\//i.test(item.image.trim())
          ? item.image.trim() : null;
        const qtyValues = item?.qty_values && typeof item.qty_values === "object" && !Array.isArray(item.qty_values)
          ? {
              min: Number.isFinite(Number(item.qty_values.min)) && Number(item.qty_values.min) > 0 ? Number(item.qty_values.min) : null,
              max: Number.isFinite(Number(item.qty_values.max)) && Number(item.qty_values.max) > 0 ? Number(item.qty_values.max) : null,
            }
          : null;
        products.push({
          product_id: id,
          product_code: selectedForCheckout ? selectedProduct.product_code : null,
          selected_for_checkout: selectedForCheckout,
          name,
          network,
          sale_price_syp: salePriceSyp,
          available: true,
          product_type: "package",
          params,
          qty_values: qtyValues,
          image,
        });
      }

      products.sort((a: any, b: any) =>
        a.network.localeCompare(b.network, "ar") ||
        Number(a.sale_price_syp) - Number(b.sale_price_syp) ||
        a.name.localeCompare(b.name, "ar")
      );
      return json({
        success: true,
        provider: "BARAN GAME",
        source: "BARAN GAME live reseller catalog",
        mode: "live_read_only_supplier_cost_catalog",
        fetched_at: new Date().toISOString(),
        can_purchase: false,
        can_create_order: false,
        charged: false,
        order_created: false,
        pricing: "saved_syp_retail_price_only",
        currency: "SYP_NEW",
        excluded_unavailable_count: excludedUnavailable,
        excluded_unmatched_count: excludedUnmatched,
        products,
      });
    }

    if ((body?.action === "homscard_app_catalog" || body?.action === "homscard_variable_catalog")) {
      const catalogSection = String(body?.catalog_section ?? "all").trim().toLowerCase();
      const allowedCatalogSections = new Set(["all", "games", "pubg", "freefire", "jawaker", "apps", "wallets"]);
      const isCustomSection = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(catalogSection);
      if (!allowedCatalogSections.has(catalogSection) && !isCustomSection) {
        return json({ success: false, error: "قسم الكتالوج المطلوب غير معروف." }, 400);
      }
      // Live HomsCard remains the primary source. Only game storefront sections may
      // fall back to a fully validated successful sync snapshot no older than 35 minutes.
      // This is display enrichment only; selected-product checkout still performs a live SKU read.
      const allowRecentGameSnapshot = body?.action === "homscard_variable_catalog" &&
        ["games", "pubg", "freefire", "jawaker"].includes(catalogSection);
      let liveResponse: { http_status: number; payload: any; snapshot_age_ms?: number };
      let catalogSource = "live_supplier";
      let liveCatalogUnavailable = false;
      const loadRecentSnapshot = async (failureReason: string) => {
        if (!allowRecentGameSnapshot) return null;
        const snapshot = await getRecentCompleteHomsCardCatalog(admin);
        if (!snapshot) return null;
        console.info("HOMSCARD_RECENT_CATALOG_SNAPSHOT_USED", {
          reason: failureReason,
          age_ms: snapshot.snapshot_age_ms,
          product_count: snapshot.payload.data.length,
        });
        return snapshot;
      };
      try {
        liveResponse = await getHomscardFullCatalog();
      } catch (error) {
        const reason = error instanceof Error ? error.message.slice(0, 120) : "network_error";
        console.error("HOMSCARD_VARIABLE_LIVE_CATALOG_FAILED", reason);
        const snapshot = await loadRecentSnapshot("live_request_failed");
        if (!snapshot) {
          if (catalogSection !== "freefire") return json({ success: false, error: "تعذر الاتصال بالكتالوج المباشر ولا توجد مزامنة كاملة حديثة صالحة." }, 503);
          liveResponse = { http_status: 200, payload: { status: "OK", data: [] } };
          catalogSource = "live_unavailable_local_freefire_products_only";
          liveCatalogUnavailable = true;
        } else {
          liveResponse = snapshot;
          catalogSource = "recent_complete_sync_snapshot";
        }
      }
      if (!liveCatalogUnavailable && (liveResponse.http_status !== 200 || liveResponse.payload?.status !== "OK" ||
          !Array.isArray(liveResponse.payload?.data) || liveResponse.payload.data.length < 1)) {
        console.error("HOMSCARD_VARIABLE_LIVE_CATALOG_BAD_RESPONSE", {
          http_status: liveResponse.http_status,
          supplier_status: liveResponse.payload?.status ?? null,
          supplier_error_code: liveResponse.payload?.error?.code == null ? null : String(liveResponse.payload.error.code).slice(0, 40),
        });
        const snapshot = await loadRecentSnapshot("live_response_invalid");
        if (!snapshot) {
          if (catalogSection !== "freefire") return json({ success: false, error: "لم يصل رد صالح من الكتالوج المباشر ولا توجد مزامنة كاملة حديثة صالحة." }, 503);
          liveResponse = { http_status: 200, payload: { status: "OK", data: [] } };
          catalogSource = "live_unavailable_local_freefire_products_only";
          liveCatalogUnavailable = true;
        } else {
          liveResponse = snapshot;
          catalogSource = "recent_complete_sync_snapshot";
        }
      }
      const liveById = new Map<string, any>((liveResponse.payload.data ?? [])
        .map((item: any) => [String(item?.id ?? "").trim(), item]));

      // HomsCard's bulk reseller endpoint can return HTTP 200 / status OK with a
      // partial data array. For Free Fire, do not silently render only memberships:
      // enrich only missing required gem SKUs from the recent complete successful
      // sync snapshot. Existing live rows always win. This is display-only; checkout
      // still verifies the selected SKU and price directly with HomsCard.
      if (body?.action === "homscard_variable_catalog" && catalogSection === "freefire") {
        const requiredFreeFireGemSkus = ["1621", "1622", "1623", "1624", "1625"];
        const missingLiveGemSkus = requiredFreeFireGemSkus.filter(sku => !liveById.has(sku));
        if (missingLiveGemSkus.length) {
          const snapshot = await loadRecentSnapshot("live_catalog_missing_required_freefire_gems");
          if (snapshot) {
            const snapshotById = new Map<string, any>((snapshot.payload.data ?? [])
              .map((item: any) => [String(item?.id ?? "").trim(), item]));
            const recovered: string[] = [];
            for (const sku of missingLiveGemSkus) {
              const item = snapshotById.get(sku);
              const params = Array.isArray(item?.params)
                ? item.params.filter((value: unknown) => typeof value === "string" && value.trim()) : [];
              if (item && item.available === true &&
                  String(item.product_type ?? "").toLowerCase() === "package" &&
                  Number(item.price) > 0 && params.length === 1 &&
                  /player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(params[0])) {
                liveById.set(sku, item);
                recovered.push(sku);
              }
            }
            if (recovered.length) {
              catalogSource = "live_supplier_with_recent_complete_sync_enrichment";
              console.info("HOMSCARD_FREEFIRE_GEMS_RECOVERED_FROM_COMPLETE_SNAPSHOT", {
                missing_live_skus: missingLiveGemSkus,
                recovered_skus: recovered,
                snapshot_age_ms: snapshot.snapshot_age_ms ?? null,
              });
            }
          }
        }
      }

      const { data: settings, error: settingsError } = await admin.from("store_settings")
        .select("product_markup_percent").eq("id", "main").maybeSingle();
      const marketFxEvidence = await readFreshMarketFxEvidence(admin);
      const marketRate = Number(marketFxEvidence?.sellOld);
      const markup = Number(settings?.product_markup_percent);
      if (settingsError || !settings || !Number.isFinite(markup) || markup < 0)
        return json({ success: false, error: "إعدادات اقتراح المنتجات غير متاحة." }, 503);
      // A stale FX batch must not hide manager-selected game packages. Their saved
      // retail prices remain visible as review-only previews; quote and checkout paths
      // independently require fresh FX and recheck the live supplier cost.
      const { data: variableSupplier, error: variableSupplierError } = await admin.from("suppliers")
        .select("id").ilike("name", "HomsCard").eq("is_active", true).maybeSingle();
      if (variableSupplierError || !variableSupplier) return json({ success: false, error: "الربط المباشر غير متاح حالياً." }, 503);
      const supplierBalanceEvidence = await readFreshHomscardBalance(admin);
      let customCategoryName = "";
      let customPlacedSkus = new Set<string>();
      if (isCustomSection) {
        // Category and placement tables intentionally expose a restricted public-read
        // policy. Read them with the publishable client (same path as the category
        // landing page), then keep supplier mappings and pricing on the service client.
        const publicReader = createClient(url, anonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: categoryRow, error: categoryError } = await publicReader.from("storefront_categories")
          .select("id,name,is_active").eq("id", catalogSection).eq("is_active", true).maybeSingle();
        if (categoryError) {
          console.error("BARAN_CUSTOM_STOREFRONT_CATEGORY_READ_FAILED", categoryError.message);
          return json({ success: false, error: "تعذر قراءة القسم المحدد حالياً." }, 503);
        }
        if (!categoryRow) return json({ success: false, error: "قسم المتجر غير موجود أو متوقف." }, 404);
        customCategoryName = String(categoryRow.name || "");
        const { data: placements, error: placementError } = await publicReader.from("product_storefront_placements")
          .select("product_id").eq("category_id", catalogSection).eq("is_visible", true);
        if (placementError) {
          console.error("BARAN_CUSTOM_STOREFRONT_PLACEMENTS_READ_FAILED", placementError.message);
          return json({ success: false, error: "تعذر قراءة منتجات هذا القسم." }, 503);
        }
        const placedIds = [...new Set((placements ?? []).map((p: any) => p.product_id).filter(Boolean))];
        if (placedIds.length) {
          const { data: skuRows, error: skuError } = await admin.from("supplier_products")
            .select("supplier_sku").eq("supplier_id", variableSupplier.id).eq("is_preferred", true).in("product_id", placedIds);
          if (skuError) return json({ success: false, error: "تعذر قراءة ربط منتجات القسم." }, 503);
          customPlacedSkus = new Set((skuRows ?? []).map((row: any) => String(row.supplier_sku || "").trim()).filter(Boolean));
        }
      }
      const { data: variableMappings, error: variableMappingsError } = await admin.from("supplier_products")
        .select("supplier_sku,currency,unit_cost,input_schema,products(markup_percent,price_usd,price_syp,product_code,category,is_active,catalog_visible,catalog_group)")
        .eq("supplier_id", variableSupplier.id).eq("is_preferred", true);
      if (variableMappingsError) return json({ success: false, error: "تعذر تحميل إعدادات تسعير المنتجات." }, 503);
      // Read audit rows only for locally selected variable game products. This
      // replaces the old SKU-865-only exception and avoids scanning the full audit table.
      const selectedVariableSkus = [...new Set((variableMappings ?? [])
        .filter((m: any) => m.currency === "USD" &&
          m.products?.is_active === true && m.products?.catalog_visible === true &&
          m.products?.catalog_group === "homscard_variable" && m.products?.category === "game")
        .map((m: any) => String(m.supplier_sku ?? "").trim())
        .filter((sku: string) => /^\d{1,10}$/.test(sku)))];
      let auditRows: any[] = [];
      if (selectedVariableSkus.length) {
        const { data, error } = await admin.from("baran_homscard_audit_items")
          .select("product_id,product_name,product_data,page_data,page_status,updated_at")
          .in("product_id", selectedVariableSkus).eq("page_status", "success")
          .order("updated_at", { ascending: false }).limit(1000);
        if (error) return json({ success: false, error: "تعذر تحميل تدقيق المنتجات المتغيرة المختارة." }, 503);
        auditRows = data ?? [];
      }
      const marginBySku = new Map((variableMappings ?? []).map((m: any) =>
        [String(m.supplier_sku), {
          markup: Number(m.products?.markup_percent ?? markup),
          salePriceFloorUsd: Number(m.products?.price_usd ?? 0),
          salePriceFloorSyp: Number(m.products?.price_syp ?? 0),
          productCode: String(m.products?.product_code ?? ""),
          productCategory: String(m.products?.category ?? ""),
          productActive: m.products?.is_active === true,
          catalogVisible: m.products?.catalog_visible === true,
          catalogGroup: String(m.products?.catalog_group ?? ""),
          supplierCurrency: String(m.currency ?? ""),
          supplierUnitCost: Number(m.unit_cost ?? 0),
          supplierInputSchema: Array.isArray(m.input_schema) ? m.input_schema : [],
        }]));
      const latestAudit = new Map<string, any>();
      for (const row of auditRows ?? []) if (!latestAudit.has(String(row.product_id))) latestAudit.set(String(row.product_id), row);

      const publicText = (value: unknown, limit: number) => String(value ?? "")
        .replace(/Homs\s*Card|حمص\s*كارد/gi, "BARAN GAME")
        .replace(/homscard/gi, "BARAN GAME")
        .trim().slice(0, limit);
      const result: Array<Record<string, any>> = [];
      const appProducts: Array<Record<string, any>> = [];
      const customProducts: Array<Record<string, any>> = [];
      let excludedUnavailable = 0, excludedMissingLimits = 0, excludedAppProducts = 0;
      for (const item of liveResponse.payload.data) {
        const id = String(item?.id ?? "").trim();
        const rawCategory = String(item?.category ?? "").trim();
        const category = rawCategory.replace(/^ال/, "");
        const categoryKey = rawCategory.toLocaleLowerCase("en").trim();
        const gameCategories = new Set(["pubg", "pubg mobile", "ببجي", "ببجي موبايل", "ببجي تركية", "ببجي عرض 🔥", "free fire", "freefire", "فري فاير", "فريفاير", "mobile legends", "mobile legends bang bang", "النجاة في السقيع", "انتقام السلاطين", "بلياردو", "billiards", "pool", "ديلتا delta force", "delta force", "روبلكس", "roblox", "لودو كلوب", "يلا لودو", "جواكر", "games", "game", "العاب"]);
        const appCategories = new Set(["تطبيقات", "ddlive", "imo", "iptv", "livu", "look", "meyo", "mixu", "sugo tr", "tumile", "watch", "yalla live", "netflix", "شاهد vip", "نجوم تيلجرام", "tango", "top top", "toptop"]);
        const productName = String(item?.name ?? "");
        const excludedGameIdentity = /بيع\s*حسابات|accounts?|gift\s*cards?|بطاقات\s*هدايا|أكواد|اكواد|\bcodes?\b|voucher|\bpin\b|serial|domains?|دومينات|manual|manuel|يدوي|تشريج\s*مباشر/i.test(rawCategory + " " + productName);
        const namedGameCategory = [
          { name: "PUBG Mobile", pattern: /pubg|ببجي|ببجى/i },
          { name: "Free Fire", pattern: /free\s*fire|freefire|فري\s*فاير|فريفاير/i },
          { name: "Jawaker", pattern: /jawaker|جواكر/i },
          { name: "Clash of Clans", pattern: /clash\s*of\s*clans/i },
          { name: "Clash Royale", pattern: /clash\s*royale/i },
          { name: "Brawl Stars", pattern: /brawl\s*stars/i },
          { name: "Call of Duty", pattern: /call\s*of\s*duty/i },
          { name: "FC Points", pattern: /\bfc\s*points?\b/i },
          { name: "Mobile Legends", pattern: /mobile\s*legends/i },
          { name: "Whiteout Survival", pattern: /whiteout\s*survival/i },
          { name: "Delta Force", pattern: /delta\s*force|ديلتا/i },
          { name: "Roblox", pattern: /roblox|روبلكس/i },
          { name: "Ludo Club", pattern: /ludo\s*club/i },
          { name: "Yalla Ludo", pattern: /yalla\s*ludo|يلا\s*لودو/i },
        ].find(game => game.pattern.test(productName));
        const namedGame = !excludedGameIdentity && (
          /pubg|ببجي|ببجى|free\s*fire|freefire|فري\s*فاير|فريفاير|jawaker|جواكر/i.test(rawCategory + " " + productName) ||
          !!namedGameCategory
        );
        const genericGameCategory = /^(games?|gaming|ألعاب|العاب)$/i.test(categoryKey);
        const storefrontGameCategory = !excludedGameIdentity && (genericGameCategory || !rawCategory)
          ? (namedGameCategory?.name || rawCategory || "ألعاب")
          : rawCategory;
        const isSupportedCategory = !excludedGameIdentity && (
          ["ألعاب", "العاب", "جواكر", "تطبيقات", "محافظ"].some(value => category.startsWith(value)) ||
          /\b(game|games|gaming)\b/i.test(categoryKey) || gameCategories.has(categoryKey) || appCategories.has(categoryKey) || namedGame
        );
        const productType = String(item?.product_type ?? "").toLowerCase();
        if (isCustomSection) {
          if (!customPlacedSkus.has(id)) continue;
          const selected = marginBySku.get(id);
          const cost = Number(item?.price);
          const params = Array.isArray(item?.params)
            ? item.params.filter((value: unknown) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 100).slice(0, 8).map((value: string) => value.trim())
            : [];
          const localCategory = String(selected?.productCategory ?? "");
          const localGroup = String(selected?.catalogGroup ?? "");
          const markup = Number(selected?.markup);
          const supplierCost = Number(selected?.supplierUnitCost);
          const targetPattern = localCategory === "telecom"
            ? /player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال/i
            : /player\s*id|معرف اللاعب|ايدي اللاعب/i;
          const limits = item?.qty_values && typeof item.qty_values === "object" && !Array.isArray(item.qty_values) ? item.qty_values : {};
          const min = productType === "quantity" ? Number(limits.min) : 1;
          const max = productType === "quantity" ? Number(limits.max) : 1;
          const typeMatches = (productType === "package" && localGroup === "homscard_fixed") ||
            (productType === "quantity" && localGroup === "homscard_variable" && Number.isSafeInteger(min) && Number.isSafeInteger(max) && min >= 1 && max >= min);
          const supplierInputSchema = Array.isArray(selected?.supplierInputSchema) ? selected.supplierInputSchema : [];
          const inputSchemaReady = supplierInputSchema.length === 1 &&
            supplierInputSchema[0]?.required === true &&
            targetPattern.test(String(supplierInputSchema[0]?.label ?? "") + " " + String(supplierInputSchema[0]?.name ?? ""));
          const selectedReady = !!selected?.productCode && selected.productActive === true && selected.catalogVisible === true &&
            inputSchemaReady && ["homscard_fixed","homscard_variable"].includes(localGroup) && selected.supplierCurrency === "USD" &&
            Number.isFinite(cost) && cost > 0 && Number.isFinite(supplierCost) && supplierCost > 0 &&
            item?.available === true && typeMatches && params.length === 1 && targetPattern.test(params[0]) && Number.isFinite(markup) && markup >= 0;
          const image = typeof item?.image === "string" && item.image.length <= 1200 && /^https:\/\//i.test(item.image.trim()) ? item.image.trim() : null;
          if (productType !== "package" && productType !== "quantity") continue;
          const pushPreviewProduct = (reason: string) => {
            const previewLimits = item?.qty_values && typeof item.qty_values === "object" && !Array.isArray(item.qty_values) ? item.qty_values : {};
            const previewMin = productType === "quantity" ? Number(previewLimits.min) : 1;
            const previewMax = productType === "quantity" ? Number(previewLimits.max) : 1;
            const previewParams = Array.isArray(item?.params)
              ? item.params.filter((value: unknown) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 100).slice(0, 8).map((value: string) => value.trim())
              : [];
            customProducts.push({
              product_id: id, product_code: String(selected?.productCode || ""), name: publicText(item?.name || selected?.productCode || "منتج ألعاب", 120),
              description: publicText(item?.description || "", 1200), category: localCategory || "game", source_category: publicText(rawCategory, 80),
              product_type: productType, catalog_group: localGroup || "homscard_variable", selected_homscard_product: false,
              min_quantity: Number.isSafeInteger(previewMin) && previewMin >= 1 ? previewMin : null,
              max_quantity: Number.isSafeInteger(previewMax) && previewMax >= 1 ? previewMax : null,
              target_label: publicText(previewParams[0] || "Player ID", 80), requires_target: previewParams.length > 0,
              image,
              // Preview-only products are deliberately non-purchasable even when HomsCard
              // reports them available; stale FX or incomplete approval must not expose checkout.
              available: false, availability_state: item?.available === true ? "price_review_required" : "unavailable",
              preview_only: true, price_review_required: true, review_reason: reason
            });
          };
          if (!selectedReady) {
            // Eligibility diagnostics are informational: these are non-purchasable previews,
            // not runtime exceptions. Keep only bounded SKU/product and numeric/boolean metadata.
            if (localGroup === "homscard_fixed" && /^FREEFIRE_/i.test(String(selected?.productCode ?? ""))) {
              console.info("BARAN_FREEFIRE_CUSTOM_SECTION_REVIEW", {
                supplier_sku: id,
                product_code: String(selected?.productCode ?? ""),
                product_type: productType,
                live_available: item?.available === true,
                local_product_active: selected?.productActive === true,
                local_catalog_visible: selected?.catalogVisible === true,
                local_group: localGroup,
                supplier_currency: String(selected?.supplierCurrency ?? ""),
                live_cost: Number.isFinite(cost) ? cost : null,
                mapped_cost: Number.isFinite(supplierCost) ? supplierCost : null,
                cost_delta: Number.isFinite(cost) && Number.isFinite(supplierCost) ? Number((cost - supplierCost).toFixed(8)) : null,
                input_schema_ready: inputSchemaReady,
                live_params_count: params.length,
                live_target_matches: params.length === 1 && targetPattern.test(params[0]),
                type_matches: typeMatches,
                markup: Number.isFinite(markup) ? markup : null,
              });
            }
            // Keep every manager-placed game visible for review, including Free Fire
            // memberships, while withholding checkout until all price and supplier checks pass.
            pushPreviewProduct("المنتج ظاهر ضمن القسم لكنه لا يجتاز حالياً جميع شروط اعتماد الشراء الآمن.");
            continue;
          }
          const name = publicText(item?.name || selected.productCode, 120);
          const savedSaleUsd = Number(selected.salePriceFloorUsd);
          const savedSaleSyp = Number(selected.salePriceFloorSyp);
          const costAtMarketSyp = Number((cost * marketRate / 100).toFixed(2));
          if (!Number.isFinite(savedSaleUsd) || savedSaleUsd <= 0 ||
              !Number.isFinite(savedSaleSyp) || savedSaleSyp <= 0 ||
              !Number.isFinite(costAtMarketSyp) || costAtMarketSyp <= 0 ||
              savedSaleSyp + 0.001 < costAtMarketSyp) {
            pushPreviewProduct("سعر البيع المحفوظ يحتاج مراجعة مقابل تكلفة المورد بسعر السوق الحالي.");
            continue;
          }
          if (productType === "package") {
            customProducts.push({ product_id: id, product_code: selected.productCode, name,
              description: publicText(item?.description || "", 1200), category: localCategory, source_category: publicText(rawCategory, 80),
              product_type: "package", catalog_group: localGroup, selected_homscard_product: true,
              price_usd: savedSaleUsd, price_syp: savedSaleSyp, markup_percent: markup, min_quantity: 1, max_quantity: 1,
              target_label: publicText(params[0], 80), requires_target: true, image, available: true, preview_only: false });
          } else {
            customProducts.push({ product_id: id, product_code: selected.productCode, name,
              description: publicText(item?.description || "", 1200), category: localCategory, source_category: publicText(rawCategory, 80),
              product_type: "quantity", catalog_group: localGroup, selected_homscard_product: true,
              sale_unit_usd: savedSaleUsd, sale_unit_syp: savedSaleSyp, markup_percent: markup, min_quantity: min, max_quantity: max,
              target_label: publicText(params[0], 80), requires_target: true, image, available: true, preview_only: false });
          }
          continue;
        }
        if (!isSupportedCategory || (productType !== "quantity" && productType !== "package")) continue;

        // Applications are emitted in their own live-only array. They never share
        // the approved game/Jawaker product list and never use old local product rows.
        const appIdentity = rawCategory + " " + productName;
        const isWalletCategory = /محافظ|wallet/i.test(appIdentity);
        const isTelecomCategory = /اتصالات|telecom|سيريتل|سيرياتيل|syriatel|\bMTN\b/i.test(appIdentity);
        const isAppCategory = !isWalletCategory && !isTelecomCategory && !namedGame &&
          (/^تطبيقات/.test(category) || appCategories.has(categoryKey) || /^(apps?|applications?)$/i.test(categoryKey));
        if (!isCustomSection && (catalogSection === "apps" ? !isAppCategory : isAppCategory)) continue;
        if (!isCustomSection && catalogSection !== "all" && !["games","pubg","freefire","jawaker","apps"].includes(catalogSection)) continue;
        if (isCustomSection && !customPlacedSkus.has(id)) continue;
        if (isAppCategory) {
          const appCost = Number(item?.price);
          if (item?.available !== true || !Number.isFinite(appCost) || appCost <= 0 ||
              !/^\d{1,10}$/.test(id) || !String(item?.name ?? "").trim()) {
            excludedAppProducts++;
            continue;
          }
          const limits = item?.qty_values && typeof item.qty_values === "object" && !Array.isArray(item.qty_values)
            ? item.qty_values : {};
          const appMin = Number(limits.min), appMax = Number(limits.max);
          const hasAppLimits = productType === "quantity" && Number.isSafeInteger(appMin) &&
            Number.isSafeInteger(appMax) && appMin >= 1 && appMax >= appMin;
          if (productType === "quantity" && !hasAppLimits) excludedMissingLimits++;
          const appParams = Array.isArray(item?.params)
            ? item.params.filter((value: unknown) => typeof value === "string" && value.trim().length > 0).slice(0, 8)
            : [];
          const appPricing = marginBySku.get(id);
          const appMarkup = Number(appPricing?.markup ?? markup);
          if (!Number.isFinite(appMarkup) || appMarkup < 0) {
            excludedAppProducts++;
            continue;
          }
          const saleUnitUsd = Number((appCost * (1 + appMarkup / 100)).toFixed(8));
          const saleUnitSyp = Number((saleUnitUsd * marketRate / 100).toFixed(8));
          appProducts.push({
            product_id: id,
            name: publicText(item?.name, 120),
            category: publicText(rawCategory, 80),
            source_category: publicText(rawCategory, 80),
            product_type: productType,
            min_quantity: hasAppLimits ? appMin : null,
            max_quantity: hasAppLimits ? appMax : null,
            image: typeof item?.image === "string" && /^https:\/\//i.test(item.image.trim()) ? item.image.trim() : null,
            description: publicText(item?.description || "", 1200),
            requires_target: appParams.length > 0,
            target_label: publicText(appParams[0] || "بيانات الحساب (إن لزمت)", 80),
            ...(productType === "package" ? { price_syp: Number(saleUnitSyp.toFixed(2)) } : { sale_unit_syp: saleUnitSyp }),
            price_review_required: productType === "quantity" && !hasAppLimits,
            review_reason: productType === "quantity" && !hasAppLimits ? "حدود الكمية غير مكتملة من API" : null,
            available: true,
            preview_only: true,
            source: "homscard_live_api",
          });
          continue;
        }

        const isGameCatalogItem = !isWalletCategory && !isTelecomCategory && !isAppCategory &&
          (gameCategories.has(categoryKey) || category.startsWith("ألعاب") || category.startsWith("العاب") || category.startsWith("جواكر") ||
            /\b(game|games|gaming)\b/i.test(categoryKey) || namedGame);
        if (!isGameCatalogItem || !/^\d{1,10}$/.test(id)) continue;

        const pricing = marginBySku.get(id);
        const selectedLocalVariable = !!pricing && !!pricing.productCode &&
          pricing.productActive === true && pricing.catalogVisible === true &&
          pricing.catalogGroup === "homscard_variable" && pricing.productCategory === "game" &&
          pricing.supplierCurrency === "USD" && Number(pricing.supplierUnitCost) > 0;
        const cost = Number(item?.price);
        const previewLimits = item?.qty_values && typeof item.qty_values === "object" && !Array.isArray(item.qty_values)
          ? item.qty_values : {};
        const previewMin = productType === "quantity" ? Number(previewLimits.min) : 1;
        const previewMax = productType === "quantity" ? Number(previewLimits.max) : 1;
        const previewHasLimits = productType === "package" ||
          (Number.isSafeInteger(previewMin) && Number.isSafeInteger(previewMax) && previewMin >= 1 && previewMax >= previewMin);
        const previewParams = Array.isArray(item?.params)
          ? item.params.filter((v: unknown) => typeof v === "string" && v.trim().length > 0).slice(0, 8)
          : [];
        const previewTarget = previewParams.length ? publicText(previewParams[0], 80) : "Player ID";
        const previewProduct = {
          product_id: id,
          name: publicText(item?.name || "منتج ألعاب", 120),
          category: category === "جواكر" ? "ألعاب" : publicText(rawCategory, 80),
          source_category: publicText(storefrontGameCategory, 80),
          product_type: productType,
          min_quantity: previewHasLimits ? previewMin : null,
          max_quantity: previewHasLimits ? previewMax : null,
          image: typeof item?.image === "string" && /^https:\/\//i.test(item.image.trim()) ? item.image.trim() : null,
          description: publicText(item?.description || "", 1200),
          requires_target: previewParams.length > 0,
          target_label: previewTarget,
          price_review_required: true,
          review_reason: item?.available === true ? "بانتظار تفعيل المنتج واعتماده من الإدارة" : "المنتج غير متاح لدى المورد حالياً",
          available: item?.available === true,
          preview_only: true,
          source: "homscard_live_api",
        };
        if (productType === "package") {
          result.push(previewProduct);
          continue;
        }
        if (productType !== "quantity") continue;
        // Only locally selected variable game products enter the game storefront as checkout candidates; all others remain preview-only.
        if (!selectedLocalVariable || item?.available !== true) {
          if (item?.available !== true) excludedUnavailable++;
          result.push(previewProduct);
          continue;
        }

        const audit = latestAudit.get(id);
        const page = audit?.page_data ?? {};
        const pageText = typeof page.text === "string" ? page.text : "";
        const apiLimits = item?.qty_values && typeof item.qty_values === "object" && !Array.isArray(item.qty_values)
          ? item.qty_values : {};
        const fallbackLimits = pageText.match(/الكمية[\s\S]{0,100}?من\s*([0-9,]+)\s*إلى\s*([0-9,]+)/);
        const min = Number(apiLimits.min ?? fallbackLimits?.[1]?.replace(/,/g, ""));
        const max = Number(apiLimits.max ?? fallbackLimits?.[2]?.replace(/,/g, ""));
        const hasQuantityLimits = productType === "quantity" &&
          Number.isSafeInteger(min) && Number.isSafeInteger(max) && min >= 1 && max >= min;
        const hasSupplierCost = Number.isFinite(cost) && cost > 0;
        if (productType === "quantity" && !hasQuantityLimits) excludedMissingLimits++;

        const params = Array.isArray(item?.params)
          ? item.params.filter((v: unknown) => typeof v === "string" && v.trim().length > 0).slice(0, 8)
          : [];
        const fieldRules = [
          { pattern: /player\s*id|معرّف اللاعب|ايدي اللاعب/i, label: "Player ID" },
          { pattern: /رقم الهاتف|رقم الموبايل|phone|mobile/i, label: "رقم الهاتف" },
          { pattern: /رقم المحفظة|wallet/i, label: "رقم المحفظة" },
          { pattern: /عنوان|address/i, label: "عنوان المحفظة" },
          { pattern: /معرّف الحساب|رقم الحساب|account\s*id|user\s*id|\buid\b/i, label: "معرّف الحساب" },
        ];
        const targetField = params.length ? { label: String(params[0]).slice(0, 80) } : fieldRules.find(rule => rule.pattern.test(pageText));
        const apiImage = typeof item?.image === "string" && /^https:\/\//i.test(item.image.trim()) ? item.image.trim() : "";
        const image = apiImage;
        const itemMarkup = Number(pricing?.markup ?? markup);
        const salePriceFloorUsd = Number(pricing?.salePriceFloorUsd ?? 0);
        const description = publicText(item?.description || "", 1200);
        const selectedLocalProduct = selectedLocalVariable &&
          hasSupplierCost && hasQuantityLimits &&
          params.length === 1 && /player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(params[0]) &&
          Number(pricing?.salePriceFloorUsd) > 0 && Number(pricing?.salePriceFloorSyp) > 0;
        result.push({
          product_id: id,
          name: publicText(item?.name || audit?.product_name || "منتج", 120),
          category: category === "جواكر" ? "ألعاب" : publicText(rawCategory, 80),
          source_category: publicText(audit?.product_data?.category || storefrontGameCategory, 80),
          product_type: productType,
          min_quantity: hasQuantityLimits ? min : null,
          max_quantity: hasQuantityLimits ? max : null,
          image,
          description,
          requires_target: !!targetField,
          target_label: publicText(targetField?.label ?? "بيانات الحساب (إن لزمت)", 80),
          price_review_required: !hasSupplierCost || (productType === "quantity" && !hasQuantityLimits),
          review_reason: !hasSupplierCost ? "سعر المورد غير متاح" : (productType === "quantity" && !hasQuantityLimits ? "حدود الكمية غير مكتملة" : null),
          ...(selectedLocalProduct && hasSupplierCost && hasQuantityLimits ? (() => {
            // The approved SYP retail price is authoritative. Live FX is used only
            // by the checkout cost-coverage guard, never to rewrite the displayed price.
            return { markup_percent: itemMarkup, sale_unit_usd: Number(pricing.salePriceFloorUsd),
              sale_unit_syp: Number(pricing.salePriceFloorSyp) };
          })() : {}),
          available: true,
          preview_only: !selectedLocalProduct,
          ...(selectedLocalProduct ? {
            product_code: pricing.productCode,
            selected_homscard_product: true,
            catalog_group: pricing.catalogGroup,
            price_usd: Number(pricing.salePriceFloorUsd),
            price_syp: Number(pricing.salePriceFloorSyp),
          } : {}),
        });
      }

      // Fixed PUBG and Free Fire packages: verify stored sale prices against live supplier cost.
      let fixedRows: any[] = [];
      if (catalogSection !== "apps" && catalogSection !== "wallets" || isCustomSection) {
        const fixedRowsQuery = admin.from("products")
          .select("id,product_code,name,description,category,price_usd,price_syp,markup_percent,catalog_group,catalog_visible,sort_order")
          .eq("is_active", true).eq("catalog_visible", true)
          .eq("catalog_group", "homscard_fixed").eq("category", "game").or("price_usd.gt.0,price_syp.gt.0")
          .order("sort_order", { ascending: true }).limit(250);
        const { data, error } = await fixedRowsQuery;
        if (error) return json({ success: false, error: "تعذر تحميل أسعار باقات الألعاب." }, 503);
        fixedRows = data ?? [];
      }
      const fixedIds = (fixedRows ?? []).map((p: any) => p.id);
      const fixedMappingResult = fixedIds.length
        ? await admin.from("supplier_products")
            .select("product_id,supplier_sku,currency,is_preferred,input_schema")
            .eq("supplier_id", variableSupplier.id).eq("is_preferred", true).in("product_id", fixedIds)
        : { data: [], error: null };
      if (fixedMappingResult.error) return json({ success: false, error: "تعذر التحقق من ربط باقات الألعاب." }, 503);
      const fixedMappingByProduct = new Map((fixedMappingResult.data ?? []).map((m: any) => [String(m.product_id), m]));
      const fixedProducts = [];
      for (const product of fixedRows ?? []) {
        const code = String(product.product_code ?? "").toUpperCase();
        // A visible local product with a preferred HomsCard mapping is the approval.
        // Supplier SKU is read from that mapping; no historical SKU/code allowlist exists.
        const selectedLocal = product.catalog_group === "homscard_fixed" &&
          product.catalog_visible === true && product.category === "game";
        const mapping: any = fixedMappingByProduct.get(String(product.id));
        if (!selectedLocal || !mapping || mapping.currency !== "USD") continue;
        const sku = String(mapping.supplier_sku ?? "").trim();
        if (!/^\d{1,10}$/.test(sku)) continue;
        let live = liveById.get(sku);
        // Recover every locally selected Free Fire package omitted by the bulk catalog.
        // This read-only lookup still requires current supplier availability and price.
        const localFreeFireProduct =
          /free\s*fire|freefire|فري\s*فاير|فريفاير/i.test(String(product.name ?? "") + " " + code) ||
          ["HOMSCARD_483", "HOMSCARD_484"].includes(code);
        const localPubgProduct = /pubg|ببجي|ببجى/i.test(String(product.name ?? "") + " " + code);
        if (!live && catalogSection === "freefire" && localFreeFireProduct) {
          try {
            const individual = await homscardRequest("/products.php?products_id=" + encodeURIComponent(sku), "GET");
            const rows = Array.isArray(individual.payload?.data) ? individual.payload.data :
              individual.payload?.data && typeof individual.payload.data === "object" ? [individual.payload.data] : [];
            const candidate = rows.find((item: any) => String(item?.id ?? "").trim() === sku);
            const identity = String(candidate?.category ?? "") + " " + String(candidate?.name ?? "");
            const supplierIdentifiesFreeFire = /(free\s*fire|freefire|فري\s*فاير|فريفاير)/i.test(identity);
            if (individual.http_status === 200 && individual.payload?.status === "OK" &&
                candidate?.available === true && (supplierIdentifiesFreeFire || localFreeFireProduct)) {
              live = candidate;
            }
          } catch (error) {
            console.warn("HOMSCARD_FREEFIRE_SKU_LOOKUP_FAILED", sku,
              error instanceof Error ? error.message.slice(0, 100) : "lookup_failed");
          }
        }
        const liveCost = Number(live?.price);
        const params = Array.isArray(live?.params)
          ? live.params.filter((v: unknown) => typeof v === "string" && v.trim()) : [];
        const liveIdentity = String(live?.category ?? "") + " " + String(live?.name ?? "");
        // Selected local products carry the authoritative storefront game identity.
        // Some supplier package names omit the game name (e.g. the 2420-diamond SKU),
        // so validate the section against both identities while retaining the live SKU checks.
        const sectionIdentity = liveIdentity + " " + String(product.product_code ?? "") + " " + String(product.name ?? "");
        const gameScope = /(pubg|ببجي)/i.test(sectionIdentity) ? "pubg"
          : (localFreeFireProduct || /(free\s*fire|freefire|فري\s*فاير|فريفاير)/i.test(sectionIdentity)) ? "freefire"
          : /(jawaker|جواكر)/i.test(sectionIdentity) ? "jawaker" : "other";
        const sectionMatches = catalogSection === "all" || catalogSection === "games" || isCustomSection || catalogSection === gameScope;
        const pushFixedGamePending = (availabilityState: string) => {
          if ((!localFreeFireProduct && !localPubgProduct) || !sectionMatches ||
              !["freefire", "pubg"].includes(gameScope)) return;
          fixedProducts.push({
            product_id: product.id, supplier_sku: sku, product_code: code,
            name: publicText(product.name || code, 120),
            description: publicText(product.description || "", 1200),
            category: "game", source_category: publicText(live?.category ?? (gameScope === "pubg" ? "PUBG" : "فري فاير"), 80),
            product_type: "package", game_scope: gameScope,
            selected_homscard_product: true, catalog_group: "homscard_fixed",
            // The saved SYP retail price is display-only until live supplier validation passes.
            price_usd: Number(product.price_usd) > 0 ? Number(product.price_usd) : 0,
            price_syp: Number(product.price_syp) > 0 ? Number(product.price_syp) : 0,
            price_display_only: true,
            markup_percent: Number(product.markup_percent ?? markup) || 0,
            sort_order: Number(product.sort_order) || 0,
            target_label: "Player ID", requires_target: true,
            image: typeof live?.image === "string" && /^https:\/\//i.test(live.image) ? live.image : null,
            available: false, availability_state: availabilityState,
            price_verified_live: false, price_review_required: true,
            review_reason: "supplier_unavailable_or_unverified",
          });
        };
        if (!live || live.available !== true || String(live.product_type ?? "").toLowerCase() !== "package" ||
            !Number.isFinite(liveCost) || liveCost <= 0 ||
            params.length !== 1 || !/player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(params[0]) ||
            (!sectionMatches)) {
          if (sectionMatches) pushFixedGamePending(!live ? "unverified" : live.available === false ? "unavailable" : "review");
          continue;
        }
        const productMarkup = Number(product.markup_percent ?? markup);
        const savedSaleSyp = Number(product.price_syp);
        const liveCostAtMarketSyp = Number((liveCost * marketRate / 100).toFixed(2));
        const minimumSaleSyp = Number((liveCostAtMarketSyp * (1 + productMarkup / 100)).toFixed(2));
        // SYP is the authoritative customer sale price. USD fields are internal
        // cost/reference values and must not veto a valid SYP margin.
        if (!Number.isFinite(productMarkup) || productMarkup < 0 ||
            !Number.isFinite(savedSaleSyp) || savedSaleSyp <= 0 ||
            !Number.isFinite(liveCostAtMarketSyp) || liveCostAtMarketSyp <= 0 ||
            !Number.isFinite(minimumSaleSyp) || minimumSaleSyp <= 0 ||
            savedSaleSyp + 0.001 < minimumSaleSyp) {
          pushFixedGamePending("review");
          continue;
        }
        // Keep the manager-approved SYP retail price unchanged when market FX moves.
        const saleSyp = savedSaleSyp;
        const supplierBalanceCost = supplierBalanceEvidence?.currency === "USD"
          ? liveCost
          : supplierBalanceEvidence?.currency === "SYP"
            ? liveCost * Number(marketFxEvidence?.sellNew)
            : Number.NaN;
        const supplierBalanceSufficient = !!supplierBalanceEvidence &&
          Number.isFinite(supplierBalanceCost) && supplierBalanceCost > 0 &&
          supplierBalanceEvidence.balance >= supplierBalanceCost;
        const supplierAvailabilityState = !supplierBalanceEvidence
          ? "unverified"
          : supplierBalanceSufficient ? "available" : "unavailable";
        fixedProducts.push({
          product_id: product.id,
          supplier_sku: sku,
          product_code: code,
          name: publicText(product.name || code, 120),
          description: publicText(product.description || live.description || "", 1200),
          category: "game",
          source_category: publicText(live?.category ?? "", 80),
          product_type: "package", game_scope: gameScope,
          selected_homscard_product: true, catalog_group: "homscard_fixed",
          price_usd: Number(product.price_usd),
          price_syp: saleSyp,
          markup_percent: productMarkup,
          sort_order: Number(product.sort_order) || 0,
          target_label: publicText(params[0], 80),
          requires_target: true,
          image: typeof live.image === "string" && /^https:\/\//i.test(live.image) ? live.image : null,
          available: supplierBalanceSufficient,
          availability_state: supplierAvailabilityState,
          availability_reason: supplierAvailabilityState === "unavailable"
            ? "supplier_balance_insufficient"
            : supplierAvailabilityState === "unverified" ? "supplier_balance_stale" : null,
          price_verified_live: true,
        });
      }

      // A fixed package that passed the live supplier checks above is no longer
      // pending price review in the unified catalog response. Keep its verified
      // sale price attached to the same product row consumed by admin/catalog UI.
      const verifiedFixedBySku = new Map(fixedProducts.map((item: any) => [String(item.supplier_sku), item]));
      for (const item of result) {
        const verified: any = verifiedFixedBySku.get(String(item.product_id ?? ""));
        if (!verified) continue;
        item.price_review_required = false;
        item.review_reason = null;
        item.price_usd = verified.price_usd;
        item.price_syp = verified.price_syp;
        item.markup_percent = verified.markup_percent;
        item.price_verified_live = true;
      }

      // Wallet products are mapped from this same live API response.
      const approvedWallets = new Map([
        ["HOMSCARD_WALLET_USDT_BEP20", "usdt"],
        ["HOMSCARD_WALLET_WHISH_MONEY", "whish"],
        ["HOMSCARD_WALLET_SHAM_CASH", "sham"],
      ]);
      let walletRows: any[] = [];
      let walletMappingByProduct = new Map<string, any>();
      if (catalogSection === "all" || catalogSection === "wallets" || isCustomSection) {
        const { data, error } = await admin.from("products")
          .select("id,product_code,name,markup_percent,price_syp")
          .eq("is_active", true).in("product_code", [...approvedWallets.keys()]);
        if (error) return json({ success: false, error: "تعذر تحميل إعدادات المحافظ." }, 503);
        walletRows = data ?? [];
        const walletIds = walletRows.map((row: any) => row.id);
        const walletMappingResult = walletIds.length
          ? await admin.from("supplier_products").select("product_id,supplier_sku,is_preferred")
              .eq("supplier_id", variableSupplier.id).eq("is_preferred", true).in("product_id", walletIds)
          : { data: [], error: null };
        if (walletMappingResult.error) return json({ success: false, error: "تعذر التحقق من ربط المحافظ." }, 503);
        walletMappingByProduct = new Map((walletMappingResult.data ?? []).map((row: any) => [String(row.product_id), row]));
      }
      const walletLiveById = new Map<string, any>((liveResponse.payload.data ?? []).map((item: any) => [String(item?.id ?? "").trim(), item]));
      const walletProducts = [];
      for (const product of walletRows) {
        const walletKey = approvedWallets.get(String(product.product_code));
        const mapping: any = walletMappingByProduct.get(String(product.id));
        if (!walletKey || !mapping) continue;
        const sku = String(mapping.supplier_sku ?? "").trim();
        if (!["1217", "1218", "1219"].includes(sku)) continue;
        const live = walletLiveById.get(sku);
        if (!live || live.available !== true || String(live.category ?? "").trim() !== "محافظ" ||
            String(live.product_type ?? "").toLowerCase() !== "quantity") continue;
        const cost = Number(live.price);
        const limits = live.qty_values && typeof live.qty_values === "object" && !Array.isArray(live.qty_values) ? live.qty_values : {};
        const min = Number(limits.min), max = Number(limits.max);
        const walletMarkup = Number(product.markup_percent ?? markup);
        if (!Number.isFinite(cost) || cost <= 0 || !Number.isSafeInteger(min) || !Number.isSafeInteger(max) ||
            min < 1 || max < min || !Number.isFinite(walletMarkup) || walletMarkup < 0) continue;
        const params = Array.isArray(live.params) ? live.params.filter((value: unknown) => typeof value === "string" && value.trim()).slice(0, 4) : [];
        const targetLabel = params.length ? String(params[0]).trim().slice(0, 120) : "بيانات الحساب";
        const saleUnitUsd = Number((cost * (1 + walletMarkup / 100)).toFixed(8));
        const saleUnitSyp = Number(product.price_syp);
        if (!Number.isFinite(saleUnitSyp) || saleUnitSyp <= 0) continue;
        walletProducts.push({
          supplier_sku: sku, wallet_key: walletKey, name: String(product.name ?? "").trim().slice(0, 100),
          min_quantity: min, max_quantity: max, target_label: targetLabel,
          sale_unit_usd: saleUnitUsd, sale_unit_syp: saleUnitSyp,
          market_rate_new: Number(marketFxEvidence?.sellNew),
          available: true,
        });
      }
      // Return only the requested storefront section. The legacy "all" response
      // remains available for existing internal callers during the migration.
      const gameIdentityMatches = (item: any) => {
        const identity = String(item.source_category || "") + " " + String(item.name || "");
        return catalogSection === "all" || catalogSection === "games"
          ? true
          : catalogSection === "pubg" ? /(pubg|ببجي)/i.test(identity)
          : catalogSection === "freefire" ? /(free\s*fire|freefire|فري\s*فاير|فريفاير)/i.test(identity)
          : catalogSection === "jawaker" ? /(jawaker|جواكر)/i.test(identity) : false;
      };
      const scopedProducts = isCustomSection
        ? customProducts
        : ["all", "games", "pubg", "freefire", "jawaker"].includes(catalogSection) ? result.filter(gameIdentityMatches) : [];
      const scopedApps = !isCustomSection && (catalogSection === "all" || catalogSection === "apps") ? appProducts : [];
      const scopedWallets = !isCustomSection && (catalogSection === "all" || catalogSection === "wallets") ? walletProducts : [];
      const scopedFixed = !isCustomSection && ["all", "games", "pubg", "freefire", "jawaker"].includes(catalogSection)
        ? fixedProducts.filter((item: any) => catalogSection === "all" || catalogSection === "games" || item.game_scope === catalogSection) : [];
      return json({
        success: true,
        products: scopedProducts,
        app_products: scopedApps,
        wallet_products: scopedWallets,
        fixed_products: scopedFixed,
        fetched_at: new Date().toISOString(),
        mode: "live_read_only_unified_catalog",
        catalog_source: catalogSource,
        catalog_snapshot_age_ms: liveResponse.snapshot_age_ms ?? null,
        scope: catalogSection,
        category_name: isCustomSection ? customCategoryName : null,
        can_purchase: false,
        can_create_order: false,
        charged: false,
        order_created: false,
        excluded_unavailable_count: excludedUnavailable,
        excluded_missing_limits_count: excludedMissingLimits,
        excluded_app_products_count: excludedAppProducts,
        included_app_products_count: scopedApps.length,
        included_fixed_package_count: scopedFixed.length,
        price_review_required_count: scopedProducts.filter((item: any) => item.price_review_required).length,
      });
    }

    if (body?.action === "homscard_app_quote") {
      const productId = typeof body.product_id === "string" ? body.product_id.trim() : "";
      const quantity = Number(body.quantity);
      const playerId = typeof body.player_id === "string" ? body.player_id.trim() : "";
      if (!/^\\d{1,10}$/.test(productId) || !Number.isSafeInteger(quantity) || quantity < 1 ||
          playerId.length > 100) {
        return json({ success: false, error: "بيانات التطبيق أو الكمية غير صالحة." }, 400);
      }
      let liveResponse: { http_status: number; payload: any };
      try {
        liveResponse = await homscardRequest("/products.php?products_id=" + encodeURIComponent(productId), "GET");
      } catch (error) {
        console.error("HOMSCARD_APP_LIVE_QUOTE_FAILED", error instanceof Error ? error.message : String(error));
        return json({ success: false, error: "تعذر تحديث سعر التطبيق من الكتالوج الحي." }, 503);
      }
      const liveRows = Array.isArray(liveResponse.payload?.data) ? liveResponse.payload.data : [];
      const live = liveRows.find((item: any) => String(item?.id ?? "").trim() === productId);
      const liveName = String(live?.name ?? "");
      const liveCategory = String(live?.category ?? "");
      const identity = liveCategory + " " + liveName;
      const categoryKey = liveCategory.toLocaleLowerCase("en").trim();
      const isApp = !/محافظ|wallet|اتصالات|telecom|سيريتل|سيرياتيل|syriatel|\\bMTN\\b|pubg|ببجي|free\s*fire|freefire|فري\s*فاير|جواكر|jawaker/i.test(identity) &&
        (/^تطبيقات/.test(liveCategory.replace(/^ال/, "")) ||
         /^(apps?|applications?|ddlive|imo|iptv|livu|look|meyo|mixu|sugo tr|tumile|watch|yalla live|netflix|tango|top\s*top|toptop)$/i.test(categoryKey));
      const productType = String(live?.product_type ?? "").toLowerCase();
      const unitCost = Number(live?.price);
      const limits = live?.qty_values && typeof live.qty_values === "object" ? live.qty_values : {};
      const minQuantity = productType === "quantity" ? Number(limits.min) : 1;
      const maxQuantity = productType === "quantity" ? Number(limits.max) : 1;
      if (liveResponse.http_status !== 200 || liveResponse.payload?.status !== "OK" || !live ||
          live.available !== true || !isApp || (productType !== "quantity" && productType !== "package") ||
          !Number.isFinite(unitCost) || unitCost <= 0 ||
          !Number.isSafeInteger(minQuantity) || !Number.isSafeInteger(maxQuantity) ||
          minQuantity < 1 || maxQuantity < minQuantity || quantity < minQuantity || quantity > maxQuantity) {
        return json({ success: false, error: "بيانات التطبيق أو توفره أو حدود الكمية لا تطابق الكتالوج الحي." }, 409);
      }
      if (productType === "package" && quantity !== 1)
        return json({ success: false, error: "هذه باقة ثابتة؛ الكمية الصحيحة هي 1." }, 400);
      const { data: settings, error: settingsError } = await admin.from("store_settings")
        .select("product_markup_percent").eq("id", "main").maybeSingle();
      if (settingsError || !settings) return json({ success: false, error: "إعدادات اقتراح التطبيقات غير متاحة." }, 503);
      const marketFxEvidence = await readFreshMarketFxEvidence(admin);
      const marketRateNew = Number(marketFxEvidence?.sellNew);
      if (!marketFxEvidence || !Number.isFinite(marketRateNew) || marketRateNew <= 0)
        return json({ success: false, error: "سعر السوق غير متاح أو قديم؛ لا يمكن حساب معاينة موثوقة." }, 503);
      const { data: appSupplier, error: appSupplierError } = await admin.from("suppliers")
        .select("id").ilike("name", "HomsCard").eq("is_active", true).maybeSingle();
      if (appSupplierError || !appSupplier) return json({ success: false, error: "الربط المباشر غير متاح حالياً." }, 503);
      const { data: appMapping, error: appMappingError } = await admin.from("supplier_products")
        .select("products(markup_percent)").eq("supplier_id", appSupplier.id)
        .eq("supplier_sku", productId).eq("is_preferred", true).maybeSingle();
      if (appMappingError) return json({ success: false, error: "تعذر قراءة إعداد هامش التطبيق." }, 503);
      const mappedApp: any = Array.isArray(appMapping?.products) ? appMapping.products[0] : appMapping?.products;
      const markupPercent = Number(mappedApp?.markup_percent ?? settings.product_markup_percent);
      if (!Number.isFinite(markupPercent) || markupPercent < 0)
        return json({ success: false, error: "هامش ربح التطبيق غير صالح." }, 503);
      const totalCost = unitCost * quantity;
      const saleUsd = Number((totalCost * (1 + markupPercent / 100)).toFixed(4));
      const saleSyp = Number((saleUsd * marketRateNew).toFixed(2));
      const quote = {
        product_id: productId, product_name: liveName, quantity, min_quantity: minQuantity,
        max_quantity: maxQuantity, sale_syp: saleSyp,
        currency: "SYP_NEW", markup_percent: markupPercent, source: "live_supplier_api",
        price_is_estimate: true, price_review_required: true, retail_price_saved: false,
      };
      return json({ success: true, mode: "live_read_only_quote", can_create_order: false,
        can_purchase: false, charged: false, order_created: false, quote,
        message: "تم حساب السعر من بيانات التطبيق الحية فقط. لم يتم إنشاء طلب أو تنفيذ شحن أو خصم رصيد." });
    }

    // Retire duplicate legacy create-order endpoints. One selected-product path
    // now handles every explicitly linked HomsCard product.
    if (body?.action === "homscard_fixed_create_order" || body?.action === "homscard_variable_create_order") {
      return json({success:false,code:"LEGACY_CHECKOUT_RETIRED",can_create_order:false,
        can_purchase:false,charged:false,order_created:false,
        error:"مسار الطلب القديم متوقف. استخدم مسار المنتج المحدد بعد التحقق من كتالوج المورد."},409);
    }

    if (body?.action === "homscard_selected_quote" || body?.action === "homscard_selected_create_order") {
      const isCreate = body.action === "homscard_selected_create_order";
      const productCode = typeof body.product_code === "string" ? body.product_code.trim().toUpperCase() : "";
      const quantity = Number(body.quantity ?? 1);
      const currency = typeof body.payment_currency === "string" ? body.payment_currency.toUpperCase() : "SYP";
      const playerId = typeof body.player_id === "string" ? body.player_id.trim() : "";
      const requestId = typeof body.request_id === "string" ? body.request_id.trim() : "";
      if (currency !== "SYP") {
        return json({success:false,code:"SYP_ONLY",error:"الدفع متاح بالليرة السورية فقط."},400);
      }
      if (!/^[A-Z0-9_]{3,100}$/.test(productCode) || !Number.isSafeInteger(quantity) || quantity < 1 ||
          quantity > 100000000 || playerId.length < 2 || playerId.length > 100 ||
          (isCreate && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))) {
        return json({success:false,error:"بيانات المنتج أو الكمية أو Player ID غير صالحة."},400);
      }
      const {data:product,error:productError}=await admin.from("products")
        .select("id,product_code,name,description,category,price_usd,price_syp,markup_percent,is_active,catalog_visible,catalog_group")
        .eq("product_code",productCode).maybeSingle();
      if(productError||!product||product.is_active!==true||product.catalog_visible!==true||
         !["game","app","ai","vpn","gift_card","subscription","wallet","telecom"].includes(String(product.category))||
         !["homscard_fixed","homscard_variable"].includes(String(product.catalog_group))||
         Number(product.price_usd)<=0||Number(product.price_syp)<=0)
        return json({success:false,error:"هذا المنتج لم يُعتمد للبيع أو لا يملك سعراً صالحاً."},404);
      const {data:supplier,error:supplierError}=await admin.from("suppliers")
        .select("id").ilike("name","HomsCard").eq("is_active",true).maybeSingle();
      if(supplierError||!supplier)return json({success:false,error:"مورد الشحن غير متاح حالياً."},503);
      const {data:mapping,error:mappingError}=await admin.from("supplier_products")
        .select("supplier_sku,unit_cost,currency,is_preferred,input_schema")
        .eq("supplier_id",supplier.id).eq("product_id",product.id).eq("is_preferred",true).maybeSingle();
      if(mappingError||!mapping||mapping.currency!=="USD"||!/^\d{1,10}$/.test(String(mapping.supplier_sku))||
         Number(mapping.unit_cost)<=0)
        return json({success:false,error:"ربط المنتج بالمورد غير مكتمل."},409);
      const sku=String(mapping.supplier_sku);
      let liveResponse:{http_status:number;payload:any};
      try{liveResponse=await homscardRequest("/products.php?products_id="+encodeURIComponent(sku),"GET");}
      catch(error){console.error("HOMSCARD_SELECTED_PRODUCT_PREFLIGHT_FAILED",String(error));return json({success:false,error:"تعذر التحقق المباشر من المنتج؛ لم ننشئ طلباً أو نخصم رصيداً."},503);}
      const liveRows=Array.isArray(liveResponse.payload?.data)?liveResponse.payload.data:
        liveResponse.payload?.data&&typeof liveResponse.payload.data==="object"?[liveResponse.payload.data]:[];
      const live=liveRows.find((item:any)=>String(item?.id??"").trim()===sku);
      const type=String(live?.product_type??"").toLowerCase();
      const cost=Number(live?.price);
      const params=Array.isArray(live?.params)?live.params.filter((v:unknown)=>typeof v==="string"&&v.trim()):[];
      const deliveryIdentity=[live?.category,live?.name,product.name,product.description].map((v:unknown)=>String(v??"")).join(" ").toLowerCase().normalize("NFKC");
      const supplierTelecomNetwork = detectTelecomNetwork(String(live?.category ?? "") + " " + String(live?.name ?? ""));
      const localTelecomNetwork = detectTelecomNetwork(String(product.name ?? "") + " " + String(product.description ?? ""));
      if ((supplierTelecomNetwork && product.category !== "telecom") ||
          (product.category === "telecom" && (!supplierTelecomNetwork || (localTelecomNetwork && localTelecomNetwork !== supplierTelecomNetwork)))) {
        return json({success:false,code:"HOMSCARD_TELECOM_CLASSIFICATION_MISMATCH",
          error:"هوية شبكة الاتصالات لا تطابق تصنيف المنتج المحلي؛ أوقفنا الطلب قبل الخصم أو الإرسال."},409);
      }
      const codeOrDeliveryProduct=product.category==="gift_card" || /(بيع حسابات|حسابات ألعاب|\baccounts?\b|domains?|دومينات|اكواد|أكواد|كود|\bcodes?\b|\bpin\b|\bserial\b|\bkey\b|voucher|gift\s*cards?|gift.?cards?|بطاقات هدايا|بطاقات فيزا|بطاقات شحن|\bpsn\b|\bitunes\b|ايتونز|\bsteam\b|\bxbox\b|nintendo|razer gold)/i.test(deliveryIdentity);
      if(codeOrDeliveryProduct) return json({success:false,code:"HOMSCARD_DELIVERY_PRODUCT_EXCLUDED",error:"هذا المنتج يعتمد على أكواد أو تسليم بطاقة/حساب، وهو مستبعد من الشحن المباشر."},409);
      const min=type==="quantity"?Number(live?.qty_values?.min):1;
      const max=type==="quantity"?Number(live?.qty_values?.max):1;
      if(liveResponse.http_status!==200||liveResponse.payload?.status!=="OK"||!live||live.available!==true||
         !["package","quantity"].includes(type)||!Number.isFinite(cost)||cost<=0||
         !Number.isSafeInteger(min)||!Number.isSafeInteger(max)||min<1||max<min||quantity<min||quantity>max||
         (type==="package"&&(quantity!==1||product.catalog_group!=="homscard_fixed"))||
         (type==="quantity"&&product.catalog_group!=="homscard_variable")||
         params.length!==1||!(product.category==="telecom"?/player\s*id|معرّف اللاعب|ايدي اللاعب|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال/i:/player\s*id|معرّف اللاعب|ايدي اللاعب/i).test(params[0]))
        return json({success:false,error:"نوع المنتج أو توفره أو حدوده أو حقل Player ID لا يطابق بيانات المورد الحالية."},409);
      // The live HomsCard API quote is authoritative for this checkout. The database
      // revalidates this exact value and the sale margin inside the wallet transaction.
      // Do not compare it with the periodically synchronized supplier mapping here.
      const {data:audit,error:auditError}=await admin.from("baran_homscard_audit_items")
        .select("product_data,page_data,updated_at").eq("product_id",sku).eq("page_status","success")
        .order("updated_at",{ascending:false}).limit(1).maybeSingle();
      if(auditError||!audit||
         audit.product_data?.available!==true||String(audit.product_data?.product_type??"").toLowerCase()!==type||
         
         !(product.category==="telecom"?/player\s*id|معرّف اللاعب|ايدي اللاعب|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال/i:/player\s*id|معرّف اللاعب|ايدي اللاعب/i).test(String(audit.page_data?.text??"")))
        return json({success:false,error:"فحص صفحة المنتج قديم أو لا يطابق بيانات المورد الحالية."},409);
      const auditPageText=String(audit.page_data?.text??"");
      if (/(كود جاهز|رمز شحن جاهز|قسيمة تسليم|تنفيذ يدوي|معالجة يدوية|manual\s+(?:delivery|fulfillment)|redeem(?:able)?\s+code)/i.test(auditPageText))
        return json({success:false,code:"HOMSCARD_MANUAL_OR_CODE_DELIVERY_EXCLUDED",error:"صفحة المورد تصف كوداً جاهزاً أو تنفيذاً يدوياً؛ هذا المنتج مستبعد من الشحن المباشر."},409);
      const auditParams=Array.isArray(audit.product_data?.params)?audit.product_data.params.filter((v:unknown)=>typeof v==="string"&&v.trim()):[];
      const inputSchema=Array.isArray(mapping.input_schema)?mapping.input_schema:[];
      const acceptedInput=product.category==="telecom"?/player\s*id|معرّف اللاعب|ايدي اللاعب|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال|معرف الهاتف/i:/player\s*id|معرّف اللاعب|ايدي اللاعب|معرف اللاعب/i;
      if(auditParams.length!==1||!acceptedInput.test(auditParams[0])||
         inputSchema.length!==1||!acceptedInput.test(String(inputSchema[0]?.label??"")+" "+String(inputSchema[0]?.name??""))||
         inputSchema[0]?.required!==true)
        return json({success:false,error:"حقول الطلب غير متطابقة؛ هذا المنتج يحتاج مراجعة قبل الشراء."},409);
      if (product.category === "telecom") {
        const markup = Number(product.markup_percent);
        const expectedSaleUsd = Number((cost * 1.02).toFixed(8));
        if (!isSyrianMobileNumber(playerId))
          return json({success:false,code:"INVALID_SYRIAN_MOBILE_NUMBER",
            error:"أدخل رقم موبايل سوري صحيحاً بصيغة 09xxxxxxxx أو +9639xxxxxxxx."},400);
        if (!Number.isFinite(markup) || Math.abs(markup - 2) > 0.000001 ||
            Number(product.price_usd) + 0.000001 < expectedSaleUsd)
          return json({success:false,code:"TELECOM_PRICE_REVIEW_REQUIRED",
            error:"سعر باقة الاتصالات يحتاج مراجعة مقابل تكلفة المورد؛ أوقفنا الطلب قبل الخصم."},409);
      }
      if(type==="quantity"&&(Number(audit.product_data?.qty_values?.min)!==min||Number(audit.product_data?.qty_values?.max)!==max))
        return json({success:false,error:"حدود الكمية لا تطابق آخر تدقيق."},409);
      const {data:purchaseAllowed,error:purchaseError}=await admin.rpc("baran_homscard_selected_purchase_allows",{p_product_sku:sku});
      const purchaseReady=!purchaseError&&purchaseAllowed===true;
      const marketFxEvidence = await readFreshMarketFxEvidence(admin);
      const marketRateNew = Number(marketFxEvidence?.sellNew);
      if (!marketFxEvidence || !Number.isFinite(marketRateNew) || marketRateNew <= 0)
        return json({success:false,error:"سعر السوق غير متاح أو قديم؛ لم ننشئ طلباً أو نخصم رصيداً."},503);
      const costAtMarketSyp=Number((cost*marketRateNew).toFixed(2));
      const savedRetailUnitSyp=Number(product.price_syp);
      const saleUsd=Number(product.price_usd)*quantity;
      const saleSyp=Number((savedRetailUnitSyp*quantity).toFixed(2));
      const marginReady=product.category==="telecom"
        ? Number.isFinite(savedRetailUnitSyp)&&savedRetailUnitSyp>0
        : Number.isFinite(costAtMarketSyp)&&costAtMarketSyp>0&&
          Number.isFinite(savedRetailUnitSyp)&&savedRetailUnitSyp+0.001>=costAtMarketSyp;
      if(!Number.isFinite(saleUsd)||saleUsd<=0||!Number.isFinite(saleSyp)||saleSyp<=0)
        return json({success:false,error:"تعذر قراءة سعر البيع المحفوظ."},503);
      if(!marginReady)return json({success:false,code:"HOMSCARD_LIVE_COST_MARGIN_BLOCKED",can_create_order:false,
        can_purchase:false,charged:false,order_created:false,error:"سعر البيع المحفوظ لا يغطي تكلفة المورد بسعر السوق الحالي؛ لم ننشئ طلباً ولم نخصم رصيداً."},409);
      if(!isCreate){
        return json({success:true,mode:"selected_product_quote",can_create_order:purchaseReady,can_purchase:purchaseReady,
          charged:false,order_created:false,quote:{product_code:product.product_code,product_id:sku,
            product_name:product.name,category:product.category,product_type:type,target_label:String(params[0]).trim(),quantity,
            min_quantity:min,max_quantity:max,sale_usd:Number(saleUsd.toFixed(4)),
            sale_syp:Number(saleSyp.toFixed(2)),currency:"SYP_NEW",
            player_id_masked:playerId.length>4?"••••"+playerId.slice(-4):"••••"},
          message:purchaseReady?"اجتاز المنتج الفحص ومفاتيح الشراء مفتوحة.":"المنتج مفحوص، لكن أحد مفاتيح الشراء ما زال مغلقاً. لم يُنشأ طلب ولم يُخصم رصيد."});
      }
      if(!purchaseReady)return json({success:false,code:"PURCHASE_CONTROL_BLOCKED",can_create_order:false,
        can_purchase:false,charged:false,order_created:false,error:"الشراء متوقف من مركز التحكم؛ لم ننشئ طلباً ولم نخصم رصيداً."},409);
      const {data:created,error:createError}=await admin.rpc("baran_create_homscard_selected_order",{
        p_user_id:user.id,p_product_code:productCode,p_quantity:quantity,
        p_payment_currency:currency,p_player_id:playerId,p_request_id:requestId,
        p_verified_supplier_unit_cost:cost,
      });
      if(createError){console.error("HOMSCARD_SELECTED_ORDER_CREATE_FAILED",createError.message);
        return json({success:false,error:createError.message||"تعذر إنشاء الطلب؛ لم نرسل طلباً للمورد."},400);}
      const orderId=String(created?.order_id||""),supplierUuid=String(created?.supplier_order_uuid||"");
      const supplierSku=String(created?.supplier_sku||"");
      if(!orderId||!supplierUuid||supplierSku!==sku)
        return json({success:false,error:"بيانات الطلب أو محاولة المورد غير مكتملة؛ أوقفنا الإرسال للمراجعة.",order_id:orderId||null},503);
      const result=await homscardDispatchOrder(admin,created,orderId,supplierSku,supplierUuid,quantity,playerId);
      return json({success:true,order_id:orderId,...result});
    }

    if (body?.action === "homscard_variable_check_order" || body?.action === "homscard_fixed_check_order") {
      return json({success:false,code:"LEGACY_STATUS_ROUTE_RETIRED",can_purchase:false,charged:false,order_created:false,
        error:"مسار متابعة الطلب القديم متوقف؛ لا توجد طلبات قديمة معلّقة على هذا المسار."},409);
    }

    if (body?.action === "homscard_selected_check_order") {
      const orderId=typeof body.order_id==="string"?body.order_id.trim():"";
      if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({success:false,error:"معرّف الطلب غير صالح."},400);
      const isFixedCheck=body.action==="homscard_fixed_check_order"||body.action==="homscard_selected_check_order";
      const {data:order,error:orderError}=await admin.from("orders")
        .select("id,user_id,product_code,quantity,status")
        .eq("id",orderId).eq("user_id",user.id).maybeSingle();
      if(orderError||!order)return json({success:false,error:"الطلب غير موجود أو لا تملك صلاحية الاطلاع عليه."},404);
      if(isFixedCheck){
        const {data:product,error:productError}=await admin.from("products")
          .select("catalog_group").eq("product_code",order.product_code).maybeSingle();
        const allowedGroups=body.action==="homscard_selected_check_order"?["homscard_fixed","homscard_variable"]:["homscard_fixed"];
        if(productError||!allowedGroups.includes(String(product?.catalog_group||"")))
          return json({success:false,error:"هذا الطلب ليس من المنتجات المعتمدة لهذا المسار."},403);
        if(body.action==="homscard_fixed_check_order"&&Number(order.quantity)!==1)
          return json({success:false,error:"كمية الطلب لا تطابق نظام المنتجات الثابتة."},409);
      }
      const {data:fulfillment,error:fulfillmentError}=await admin.from("order_fulfillment")
        .select("supplier_order_uuid,supplier_id,supplier_delivery,dispatch_state")
        .eq("order_id",orderId).maybeSingle();
      if(fulfillmentError||!fulfillment?.supplier_order_uuid||!fulfillment.supplier_id)
        return json({success:false,error:"لا توجد بيانات متابعة لهذا الطلب."},404);
      const {data:orderSupplier,error:supplierError}=await admin.from("suppliers")
        .select("name").eq("id",fulfillment.supplier_id).maybeSingle();
      if(supplierError||String(orderSupplier?.name||"").toLowerCase()!=="homscard")
        return json({success:false,error:"بيانات المورد لهذا الطلب غير مطابقة؛ أوقفنا الاستعلام."},403);
      if(["succeeded","refunded","failed"].includes(String(fulfillment.dispatch_state))){
        return json({success:true,order_id:orderId,status:order.status,dispatch_state:fulfillment.dispatch_state,delivery:fulfillment.supplier_delivery});
      }
      const uuid=String(fulfillment.supplier_order_uuid);
      try{
        const checked=await homscardRequest("/check.php?uuid=1&orders="+encodeURIComponent(uuid),"GET");
        const parsed=parseHomsCardCheck(checked.payload,uuid);
        if(parsed.kind==="completed"){
          if(parsed.quantity!==Number(order.quantity)||parsed.delivery.length>2000)
            return json({success:true,order_id:orderId,status:"awaiting_supplier",message:"رد المورد لا يطابق كمية الطلب أو بيانات التسليم؛ بقي قيد المراجعة."});
          const {error:deliveryError}=await admin.from("order_fulfillment")
            .update({supplier_delivery:parsed.delivery}).eq("order_id",orderId);
          if(deliveryError)throw deliveryError;
          const {error}=await admin.rpc("baran_supplier_finalize_order",{
            p_order_id:orderId,p_result:"succeeded",p_supplier_reference:parsed.supplierOrderId,
            p_supplier_unit_cost:parsed.totalCost/parsed.quantity,p_cost_currency:"USD",p_reason:null,
          });
          if(error)throw error;
          return json({success:true,order_id:orderId,status:"completed",delivery:parsed.delivery});
        }
        if(parsed.kind==="failed"){
          const {error}=await admin.rpc("baran_supplier_finalize_order",{
            p_order_id:orderId,p_result:"failed",p_supplier_reference:parsed.supplierOrderId,
            p_reason:"تم تأكيد إلغاء الطلب.",
          });
          if(error)throw error;
          return json({success:true,order_id:orderId,status:"rejected",refunded:true});
        }
        const {error:unknownError}=await admin.rpc("baran_supplier_finalize_order",{
          p_order_id:orderId,p_result:"unknown",p_reason:parsed.reason||"ما زال الطلب قيد التحقق.",
        });
        if(unknownError)throw unknownError;
        return json({success:true,order_id:orderId,status:"awaiting_supplier",message:"الطلب ما زال قيد التحقق؛ لم نكرر الإرسال أو الاسترداد."});
      }catch(error){
        console.error("HOMSCARD_ORDER_POLL_FAILED",String(error));
        return json({success:false,order_id:orderId,status:"awaiting_supplier",error:"تعذر التحقق حالياً؛ لم نكرر الإرسال أو الاسترداد."},503);
      }
    }

    if (body?.action === "jawaker_quote") {
      return json({success:false,code:"LEGACY_QUOTE_RETIRED",can_purchase:false,charged:false,order_created:false,
        error:"مسار التسعير القديم متوقف. استخدم كتالوج المنتجات المحددة من حمص كارد."},409);
    }

    if (body?.action !== "preflight") {
      return json({ error: "هذه البوابة تدعم فحص المنتج أو تقرير الإدارة فقط؛ لا تنشئ طلباً ولا تخصم رصيداً.", code: "READ_ONLY_GATEWAY" }, 409);
    }

    const productCode = typeof body.product_code === "string" ? body.product_code.trim().toUpperCase() : "";
    const quantity = Number(body.quantity ?? 1);
    const currency = typeof body.payment_currency === "string" ? body.payment_currency.toUpperCase() : "";
    const playerId = typeof body.player_id === "string" ? body.player_id.trim() : "";

    if (!/^[A-Z0-9][A-Z0-9_-]{1,59}$/.test(productCode)) return json({ error: "رمز المنتج غير صالح." }, 400);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) return json({ error: "الكمية يجب أن تكون بين 1 و100." }, 400);
    if (!["USD", "SYP"].includes(currency)) return json({ error: "عملة الدفع غير مدعومة." }, 400);

    const { data: preflight, error: preflightError } = await admin.rpc("baran_order_preflight", {
      p_user_id: user.id,
      p_product_code: productCode,
      p_quantity: quantity,
      p_payment_currency: currency,
      p_player_id: playerId || null,
    });
    if (preflightError) {
      console.error("BARAN_ORDER_PREFLIGHT_RPC_FAILED", preflightError.message);
      return json({ error: "تعذر إكمال فحص الجاهزية. لم يتم إنشاء طلب ولم يُخصم أي رصيد." }, 500);
    }
    return json(preflight ?? {
      success: false,
      can_create_order: false,
      can_purchase: false,
      charged: false,
      order_created: false,
      error: "لم تصل نتيجة فحص صالحة.",
    });
  } catch (error) {
    console.error("BARAN_ORDER_GATEWAY_FAILED", error instanceof Error ? error.message : String(error));
    return json({ error: "تعذر فحص جاهزية الطلب حالياً. لم يتم إنشاء طلب ولم يُخصم أي رصيد." }, 500);
  }
});