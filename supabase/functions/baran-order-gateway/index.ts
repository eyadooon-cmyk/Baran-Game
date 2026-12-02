import { createClient } from "npm:@supabase/supabase-js@2";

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

function isNonFinalDeliveryMessage(value: string): boolean {
  const normalized = value.toLowerCase().replace(/[\s.!؟?،,:;_-]+/g, " ").trim();
  const nonFinalMessages = new Set([
    "processing", "processing order", "pending", "pending order", "in progress",
    "order in progress", "order is processing", "order is being processed",
    "your order is being processed", "please wait",
    "قيد المعالجة", "قيد التنفيذ", "قيد التحقق", "جاري المعالجة",
    "جاري التنفيذ", "الطلب قيد المعالجة", "الطلب قيد التنفيذ",
    "الطلب قيد التحقق", "يرجى الانتظار",
  ]);
  return nonFinalMessages.has(normalized);
}

function parseHomsCardCheck(payload: any, expectedUuid: string) {
  if (!payload || payload.status !== "OK" || !Array.isArray(payload.data))
    return { kind: "unknown" as const, reason: "Malformed or unsuccessful supplier response" };
  const row = payload.data.find((item: any) =>
    item && String(item.order_uuid ?? "").toLowerCase() === expectedUuid.toLowerCase()
  );
  if (!row) return { kind: "unknown" as const, reason: "Supplier response did not contain the exact order UUID" };
  const status = String(row.status ?? "").toLowerCase();
  const supplierOrderId = typeof row.order_id === "string" ? row.order_id.trim() : "";
  if (status === "pending") return { kind: "pending" as const, supplierOrderId: supplierOrderId || null };
  if (status === "cancelled") return { kind: "failed" as const, supplierOrderId: supplierOrderId || null, reason: "تم تأكيد إلغاء الطلب من جهة التنفيذ" };
  if (status === "completed") {
    const totalCost = Number(row.price);
    const quantity = Number(row.quantity);
    const delivery = typeof row.delivery === "string" ? row.delivery.trim() : "";
    if (!supplierOrderId || !/^HC-[A-Za-z0-9-]{1,140}$/i.test(supplierOrderId) ||
        !Number.isFinite(totalCost) || totalCost <= 0 ||
        !Number.isSafeInteger(quantity) || quantity < 1 || !delivery || delivery.length > 4000)
      return { kind: "unknown" as const, reason: "Completed response is missing a valid HomsCard reference, positive cost, quantity, or delivery confirmation" };
    if (isNonFinalDeliveryMessage(delivery))
      return { kind: "unknown" as const, reason: "Supplier status says completed but delivery text still describes processing; keep the order under verification" };
    return { kind: "completed" as const, supplierOrderId, totalCost, quantity, delivery };
  }
  return { kind: "unknown" as const, reason: "Unrecognized supplier order status" };
}

function safeSupplierText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= max ? text : null;
}

// Keep the deployed Edge Function self-contained; sibling function folders are not deployment dependencies.
function normalizeHomsCardCreate(payload: any, expectedUuid: string, expectedQuantity: number) {
  if (!payload || payload.status !== "OK" || !payload.data ||
      typeof payload.data !== "object" || Array.isArray(payload.data)) return null;
  const row = payload.data;
  const status = String(row.status ?? "").toLowerCase();
  const supplierOrderId = safeSupplierText(row.order_id, 160);
  if (status === "pending" || status === "cancelled") {
    return { status: "OK", data: [{ order_uuid: expectedUuid, order_id: supplierOrderId, status }] };
  }
  if (status !== "completed") return null;
  const quantity = Number(row.quantity);
  const price = Number(row.price);
  const delivery = typeof row.delivery === "string" ? row.delivery.trim() : "";
  if (!supplierOrderId || !Number.isSafeInteger(quantity) || quantity !== expectedQuantity ||
      !Number.isFinite(price) || price < 0 || !delivery || delivery.length > 4000) return null;
  return { status: "OK", data: [{ order_uuid: expectedUuid, order_id: supplierOrderId,
    status: "completed", price, quantity, delivery }] };
}

function homscardConfirmedRejection(code: number) {
  return [100, 103, 109, 110, 112, 113, 114].includes(Number(code));
}

function readKeyObject(name: string): string | undefined {
  const raw = Deno.env.get(name);
  if (!raw) return undefined;
  try { return JSON.parse(raw).default; } catch { return undefined; }
}

async function homscardRequest(path: string, method: "GET" | "POST", data?: Record<string, unknown>) {
  const token = Deno.env.get("HOMSCARD_API_TOKEN");
  if (!token) throw new Error("HOMSCARD_API_TOKEN_MISSING");
  const body = data ? JSON.stringify(data) : "";
  const timestamp = Math.floor(Date.now() / 1000).toString();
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
  try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = {}; }
  return { http_status: response.status, payload };
}

// Short per-isolate cache prevents repeated full-catalog supplier calls when users
// open several storefront sections in quick succession. It never serves stale data
// after expiry or falls back to stale data when the supplier request fails.
const HOMSCARD_AVAILABLE_CATALOG_TTL_MS = 20_000;
let homscardAvailableCatalogCache: {
  expiresAt: number;
  response: { http_status: number; payload: any };
} | null = null;
let homscardAvailableCatalogPending: Promise<{ http_status: number; payload: any }> | null = null;

async function getHomscardAvailableCatalog() {
  if (homscardAvailableCatalogCache && homscardAvailableCatalogCache.expiresAt > Date.now()) {
    return homscardAvailableCatalogCache.response;
  }
  if (homscardAvailableCatalogPending) return homscardAvailableCatalogPending;
  const pending = homscardRequest("/products.php?available=1", "GET").then(response => {
    if (response.http_status === 200 && response.payload?.status === "OK" &&
        Array.isArray(response.payload?.data)) {
      homscardAvailableCatalogCache = {
        expiresAt: Date.now() + HOMSCARD_AVAILABLE_CATALOG_TTL_MS,
        response,
      };
    }
    return response;
  }).finally(() => {
    if (homscardAvailableCatalogPending === pending) homscardAvailableCatalogPending = null;
  });
  homscardAvailableCatalogPending = pending;
  return pending;
}


const HOMSCARD_CUSTOMER_CHECKOUT_ENABLED = false;
const HOMSCARD_APPROVED_VARIABLE_GAME_SKUS = new Set(["865"]);
const HOMSCARD_APPROVED_FREEFIRE_FIXED_SKUS = new Set(["95", "96", "92", "93", "94", "483", "484"]);
const HOMSCARD_APPROVED_FIXED_SKUS_BY_CODE = new Map([
  ["FREEFIRE_ROBOT_110", "95"], ["FREEFIRE_ROBOT_210", "96"],
  ["FREEFIRE_ROBOT_583", "92"], ["FREEFIRE_ROBOT_1188", "93"],
  ["FREEFIRE_ROBOT_2420", "94"],
  ["HOMSCARD_483", "483"], ["HOMSCARD_484", "484"],
  ["PUBG_MOBILE_60_UC", "78"], ["PUBG_MOBILE_325_UC", "79"],
  ["PUBG_MOBILE_660_UC", "80"], ["PUBG_MOBILE_1800_UC", "81"],
  ["PUBG_MOBILE_3850_UC", "82"], ["PUBG_MOBILE_8100_UC", "83"],
  ["JAWAKER_BOOSTER_RED", "89"], ["JAWAKER_BOOSTER_BLUE", "90"],
  ["JAWAKER_BOOSTER_BLACK", "91"], ["JAWAKER_BOOSTER_GOLD", "649"],
  ["JAWAKER_PREMIUM_SILVER", "1289"], ["JAWAKER_PREMIUM_PLUS", "1290"],
]);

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
  const checkPath="/check.php?uuid=1&orders="+encodeURIComponent(supplierUuid);
  const checkExisting=async()=>{
    const checked=await homscardRequest(checkPath,"GET");
    if(checked.http_status!==200||checked.payload?.status!=="OK")return null;
    const rows=Array.isArray(checked.payload?.data)?checked.payload.data:
      checked.payload?.data&&typeof checked.payload.data==="object"?[checked.payload.data]:[];
    return rows.length?await homscardSettleOrder(admin,orderId,supplierUuid,quantity,checked.payload):null;
  };
  if(created?.duplicate===true){
    try{
      const result=await checkExisting();
      if(result)return {duplicate:true,...result};
    }catch(error){console.error("HOMSCARD_DUPLICATE_CHECK_FAILED",String(error));}
    return {duplicate:true,status:"awaiting_supplier",message:"الطلب مسجل مسبقاً. نتحقق من نفس UUID لمنع أي خصم أو شحن مكرر."};
  }
  try{
    const sent=await homscardRequest("/order.php","POST",{
      product_id:Number(supplierSku),order_uuid:supplierUuid,qty:quantity,...(playerId?{player_id:playerId}:{})
    });
    if(sent.payload?.status==="OK"&&sent.payload?.data){
      const normalized=normalizeHomsCardCreate(sent.payload,supplierUuid,quantity);
      if(normalized){
        const result=await homscardSettleOrder(admin,orderId,supplierUuid,quantity,normalized);
        return result;
      }
      const {error}=await admin.rpc("baran_supplier_finalize_order",{p_order_id:orderId,p_result:"unknown",
        p_reason:"رد order.php لا يطابق صيغة النجاح/الحالة الموثقة أو ينقصه تحقق السعر/الكمية/التسليم."});
      if(error)throw error;
      return {status:"awaiting_supplier",message:"وصل رد إنشاء غير مكتمل أو غير مطابق؛ أبقينا الطلب قيد التحقق دون استرداد أو إعادة إرسال."};
    }
    const code=Number(sent.payload?.error?.code);
    if(homscardConfirmedRejection(code)){
      const reasons:Record<number,string>={
        100:"تعذر تنفيذ الطلب بسبب عدم كفاية رصيد التنفيذ.",
        103:"بيانات اللاعب المطلوبة غير مكتملة؛ رفض المورد الطلب.",
        109:"المنتج غير متاح حالياً.",
        110:"المنتج غير متاح حالياً.",
        112:"الكمية أقل من الحد الأدنى لدى المورد.",
        113:"الكمية أكبر من الحد الأعلى لدى المورد.",
        114:"تم رفض الطلب؛ تتم معالجة الحالة المالية وفق سجل العملية.",
      };
      const {error}=await admin.rpc("baran_supplier_finalize_order",{
        p_order_id:orderId,p_result:"failed",p_reason:"رفض مؤكد من جهة التنفيذ (code "+code+"): "+reasons[code],
      });
      if(error)throw error;
      return {status:"rejected",refunded:true,supplier_error_code:code,message:"رفض المورد الطلب وتمت معالجة استرداد رصيد الزبون في باران."};
    }
    if(sent.http_status>=500||code===500||code===102){
      const checked=await checkExisting();
      if(checked)return checked;
      const {error}=await admin.rpc("baran_supplier_finalize_order",{p_order_id:orderId,p_result:"unknown",
        p_reason:"انقطع أو تعذر حسم رد إنشاء الطلب؛ تم فحص UUID ولم تظهر نتيجة مؤكدة."});
      if(error)throw error;
      return {status:"awaiting_supplier",message:"الطلب قيد التحقق لدى المورد؛ لم نعد إرساله ولم نسترد المبلغ."};
    }
    const {error}=await admin.rpc("baran_supplier_finalize_order",{
      p_order_id:orderId,p_result:"unknown",
      p_reason:String(sent.payload?.error?.message||"لم يصل رد نجاح مؤكد؛ لا يمكن إثبات أن الطلب لم يُنشأ.").slice(0,500),
    });
    if(error)throw error;
    return {status:"awaiting_supplier",message:"لم يصل تأكيد نهائي من المورد. أبقينا الطلب قيد التحقق دون إعادة إرسال أو استرداد."};
  }catch(error){
    console.error("HOMSCARD_ORDER_DISPATCH_UNCERTAIN",String(error));
    try{
      const checked=await checkExisting();
      if(checked)return checked;
    }catch(checkError){console.error("HOMSCARD_ORDER_STATUS_CHECK_FAILED",String(checkError));}
    const {error:finalizeError}=await admin.rpc("baran_supplier_finalize_order",{
      p_order_id:orderId,p_result:"unknown",p_reason:"انقطع الاتصال أثناء الإرسال وتعذر التحقق؛ الطلب معلّق لمنع التكرار.",
    });
    if(finalizeError)throw finalizeError;
    return {status:"awaiting_supplier",message:"انقطع الاتصال أثناء الإرسال. حفظنا UUID ونعلّق الطلب للتحقق؛ لا يوجد إعادة إرسال أو استرداد تلقائي."};
  }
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
    let user: any = null;

    // Public visitors may read limited storefront catalogs only. Every order, quote, and account action
    // still requires a valid authenticated session.
    if (!isPublicTelecomCatalog && !isPublicWalletCatalog && !isPublicVariableCatalog) {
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
    if (body?.action !== "catalog_report" && !isPublicTelecomCatalog && !isPublicWalletCatalog && !isPublicVariableCatalog) {
      const { data: control, error: controlError } = await admin.from("customer_account_controls")
        .select("status,banned_until").eq("user_id", user.id).maybeSingle();
      if (controlError) return json({ error: "تعذر التحقق من حالة حماية الحساب." }, 500);
      if (control?.status === "banned" &&
          (!control.banned_until || new Date(control.banned_until).getTime() > Date.now())) {
        return json({ error: "هذا الحساب موقوف حالياً. تواصل مع الإدارة." }, 403);
      }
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
        .select("id,product_code,name,markup_percent")
        .eq("is_active", true).in("product_code", [...approved.keys()]);
      if (productsError) return json({ success: false, error: "تعذر تحميل إعدادات المحافظ." }, 503);
      const { data: settings, error: settingsError } = await admin.from("store_settings")
        .select("market_exchange_rate,fx_buffer_percent,product_markup_percent")
        .eq("id", "main").maybeSingle();
      if (settingsError || !settings) return json({ success: false, error: "تعذر تحميل إعدادات التسعير." }, 503);
      const marketRate = Number(settings.market_exchange_rate);
      const buffer = Number(settings.fx_buffer_percent);
      const defaultMarkup = Number(settings.product_markup_percent);
      if (![marketRate, buffer, defaultMarkup].every(Number.isFinite) ||
          marketRate <= 0 || buffer < 0 || defaultMarkup < 0) {
        return json({ success: false, error: "إعدادات تسعير المحافظ غير صالحة." }, 503);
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
        const saleUnitSyp = Number((saleUnitUsd * marketRate * (1 + buffer / 100) / 100).toFixed(8));
        products.push({
          wallet_key: walletKey,
          name: String(product.name ?? "").trim().slice(0, 100),
          min_quantity: min,
          max_quantity: max,
          target_label: targetLabel,
          sale_unit_usd: saleUnitUsd,
          sale_unit_syp: saleUnitSyp,
          market_rate_new: marketRate / 100,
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

      const { data: pricingSettings, error: pricingSettingsError } = await admin.from("store_settings")
        .select("market_exchange_rate,fx_buffer_percent").eq("id", "main").maybeSingle();
      if (pricingSettingsError || !pricingSettings) return json({ success: false, error: "إعدادات تسعير الاتصالات غير متاحة." }, 503);
      const marketRate = Number(pricingSettings.market_exchange_rate);
      const fxBuffer = Number(pricingSettings.fx_buffer_percent);
      if (!Number.isFinite(marketRate) || marketRate <= 0 || !Number.isFinite(fxBuffer) || fxBuffer < 0)
        return json({ success: false, error: "إعدادات سعر الصرف غير صالحة." }, 503);

      const { data: telecomSupplier, error: telecomSupplierError } = await admin.from("suppliers")
        .select("id").ilike("name", "HomsCard").eq("is_active", true).maybeSingle();
      if (telecomSupplierError) return json({ success: false, error: "تعذر قراءة ربط منتجات الاتصالات." }, 503);
      const { data: localTelecomProducts, error: localTelecomError } = await admin.from("products")
        .select("id,product_code,name,price_syp,is_active,catalog_visible")
        .eq("category", "telecom").eq("is_active", true).eq("catalog_visible", true);
      if (localTelecomError) return json({ success: false, error: "تعذر قراءة المنتجات المعتمدة للاتصالات." }, 503);
      const localIds = (localTelecomProducts ?? []).map((p: any) => p.id);
      const { data: telecomMappings, error: telecomMappingError } = localIds.length && telecomSupplier
        ? await admin.from("supplier_products").select("product_id,supplier_sku,is_preferred")
            .eq("supplier_id", telecomSupplier.id).eq("is_preferred", true).in("product_id", localIds)
        : { data: [], error: null };
      if (telecomMappingError) return json({ success: false, error: "تعذر قراءة ربط SKU الاتصالات." }, 503);
      const localBySku = new Map<string, any>();
      for (const mapping of telecomMappings ?? []) {
        const product = (localTelecomProducts ?? []).find((p: any) => String(p.id) === String(mapping.product_id));
        if (product && mapping.is_preferred === true) localBySku.set(String(mapping.supplier_sku), product);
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
        const selectedProduct = localBySku.get(id);
        const params = Array.isArray(item?.params)
          ? item.params.filter((value: unknown) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 100)
              .slice(0, 8).map((value: string) => value.trim())
          : [];
        const selectedForCheckout = Boolean(selectedProduct) && params.length === 1 &&
          /player\\s*id|معرف اللاعب|ايدي اللاعب/i.test(params[0]);
        const salePriceSyp = selectedForCheckout
          ? Number(selectedProduct.price_syp)
          : Number((cost * 1.01 * marketRate * (1 + fxBuffer / 100) / 100).toFixed(2));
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
        pricing: "store_market_rate_plus_fx_buffer_no_markup",
        currency: "SYP_NEW",
        excluded_unavailable_count: excludedUnavailable,
        excluded_unmatched_count: excludedUnmatched,
        products,
      });
    }

    // Fixed HomsCard products use a dedicated, allowlisted Free Fire checkout contract.
    if (body?.action === "homscard_fixed_catalog" || body?.action === "homscard_fixed_quote") {
      const isQuote = body.action === "homscard_fixed_quote";
      const productCode = typeof body.product_code === "string" ? body.product_code.trim().toUpperCase() : "";
      const requestedGame = productCode.startsWith("PUBG_") ? "pubg" :
        productCode.startsWith("JAWAKER_") ? "jawaker" :
        (productCode.startsWith("FREEFIRE_") || ["HOMSCARD_483", "HOMSCARD_484"].includes(productCode)) ? "freefire" : null;
      // Quotes are read-only: let PUBG/Jawaker reach live validation and show their price.
      // Actual order creation remains protected by baran_purchase_control_allows for each game/SKU.
      const currency = typeof body.payment_currency === "string" ? body.payment_currency.toUpperCase() : "SYP";
      if (isQuote && (!/^[A-Z0-9_]{3,80}$/.test(productCode) || !/^[0-9]{5,24}$/.test(requestPlayerId)))
        return json({success:false,error:"اختر منتجاً ثابتاً وأدخل Player ID صالحاً."},400);
      if (!["USD","SYP"].includes(currency))
        return json({success:false,error:"عملة الدفع غير مدعومة."},400);

      const {data: settings,error:settingsError}=await admin.from("store_settings")
        .select("market_exchange_rate,fx_buffer_percent,product_markup_percent").eq("id","main").maybeSingle();
      if(settingsError||!settings)return json({success:false,error:"إعدادات التسعير غير متاحة."},503);
      const marketRate=Number(settings.market_exchange_rate),buffer=Number(settings.fx_buffer_percent),markup=Number(settings.product_markup_percent);
      if(![marketRate,buffer,markup].every(Number.isFinite)||marketRate<=0||buffer<0||markup<0)
        return json({success:false,error:"إعدادات التسعير غير صالحة."},503);

      // Reject insufficient customer funds before slow supplier profile/catalog requests.
      // This is a read-only check: it never creates an order or reserves/debits a wallet.
      if(isQuote){
        const [{data:wallet,error:walletError},{data:walletProduct,error:walletProductError}]=await Promise.all([
          admin.from("wallets").select("balance_syp,balance_usd").eq("user_id",user.id).maybeSingle(),
          admin.from("products").select("product_code,price_usd,is_active,catalog_group")
            .eq("product_code",productCode).maybeSingle(),
        ]);
        if(walletError||walletProductError){
          console.error("HOMSCARD_FIXED_QUOTE_WALLET_PREFLIGHT_FAILED",walletError?.message??walletProductError?.message);
          return json({success:false,code:"WALLET_PREFLIGHT_UNAVAILABLE",error:"تعذر التحقق من رصيد محفظتك حالياً. لم يتم إنشاء طلب أو خصم أي رصيد."},503);
        }
        if(!walletProduct||walletProduct.is_active!==true||walletProduct.catalog_group!=="homscard_fixed"){
          return json({success:false,code:"FIXED_PRODUCT_UNAVAILABLE",error:"الباقة الثابتة غير متاحة حالياً."},404);
        }
        const preflightSaleUsd=Number(Number(walletProduct.price_usd).toFixed(2));
        const preflightSaleSyp=Number((preflightSaleUsd*marketRate*(1+buffer/100)/100).toFixed(2));
        const due=currency==="USD"?preflightSaleUsd:preflightSaleSyp;
        const balance=Number(currency==="USD"?(wallet?.balance_usd??0):(wallet?.balance_syp??0));
        if(!Number.isFinite(due)||due<=0||!Number.isFinite(balance)){
          return json({success:false,code:"WALLET_PREFLIGHT_INVALID",error:"تعذر قراءة سعر الباقة أو رصيد المحفظة بشكل صحيح. لم يتم إنشاء طلب أو خصم أي رصيد."},503);
        }
        if(balance+0.000001<due){
          return json({success:false,code:"INSUFFICIENT_WALLET",can_create_order:false,can_purchase:false,
            charged:false,order_created:false,currency,amount_due:due,balance,
            error:"رصيد محفظتك غير كافٍ لشراء هذه الباقة. اشحن رصيدك ثم أعد المحاولة."},402);
        }
      }

      const {data:supplier,error:supplierError}=await admin.from("suppliers")
        .select("id").ilike("name","HomsCard").eq("is_active",true).maybeSingle();
      if(supplierError||!supplier)return json({success:false,error:"الربط المباشر غير متاح حالياً."},503);
      if(isQuote){
        let profileResponse:{http_status:number;payload:any};
        try{profileResponse=await homscardRequest("/profile.php","GET");}
        catch{return json({success:false,error:"تعذر تحديث فحص رصيد المورد المباشر. لم نفتح الشراء."},503);}
        const profile=profileResponse.payload?.data??{},supplierBalance=Number(profile.balance);
        if(profileResponse.http_status!==200||profileResponse.payload?.status!=="OK"||!Number.isFinite(supplierBalance)||supplierBalance<0)
          return json({success:false,error:"لم يصل فحص رصيد حديث وموثوق من المورد. لم نفتح الشراء."},503);
        const [{error:healthError},{error:balanceError}]=await Promise.all([
          admin.rpc("baran_supplier_record_health_check",{p_supplier_id:supplier.id,p_is_healthy:true,p_http_status:profileResponse.http_status,p_error_message:null}),
          admin.rpc("baran_supplier_record_balance",{p_supplier_id:supplier.id,p_balance:supplierBalance,p_currency:"USD",p_details:{source:"homscard_fixed_quote_profile",discount:profile.discount??null}}),
        ]);
        if(healthError||balanceError){console.error("HOMSCARD_FIXED_QUOTE_SNAPSHOT_FAILED",healthError?.message??balanceError?.message);return json({success:false,error:"تعذر حفظ فحص المورد الحديث؛ أوقفنا الشراء."},503);}
      }
      let liveResponse: { http_status: number; payload: any };
      try {
        liveResponse = await homscardRequest("/products.php?available=1", "GET");
      } catch (error) {
        console.error("HOMSCARD_FIXED_LIVE_CATALOG_FAILED", error instanceof Error ? error.message : String(error));
        return json({success:false,error:"تعذر تحديث كتالوج الألعاب مباشرة. لم نعرض أسعاراً قديمة."},503);
      }
      if(liveResponse.http_status!==200||liveResponse.payload?.status!=="OK"||!Array.isArray(liveResponse.payload?.data))
        return json({success:false,error:"لم يصل رد صالح من الكتالوج المباشر. لم نعرض بيانات مخزنة."},503);
      const liveById=new Map<string,any>((liveResponse.payload.data??[]).map((item:any)=>[String(item?.id??""),item]));

      const {data:productRows,error:productsError}=await admin.from("products")
        .select("id,product_code,name,description,category,price_usd,price_syp,markup_percent,catalog_group,sort_order")
        .eq("is_active",true).gt("price_usd",0).or("catalog_group.is.null,catalog_group.eq.homscard_fixed")
        .order("sort_order",{ascending:true}).limit(250);
      if(productsError)return json({success:false,error:"تعذر تحميل كتالوج المنتجات الثابتة."},503);
      const ids=(productRows??[]).map((p:any)=>p.id);
      if(!ids.length)return json({success:true,products:[],mode:"read_only_fixed_catalog",can_purchase:false,can_create_order:false,charged:false,order_created:false});
      const {data:mappings,error:mappingError}=await admin.from("supplier_products")
        .select("product_id,supplier_sku,unit_cost,currency,is_preferred,input_schema")
        .eq("supplier_id",supplier.id).eq("is_preferred",true).in("product_id",ids);
      if(mappingError)return json({success:false,error:"تعذر قراءة إعدادات المنتجات."},503);
      const mappingByProduct=new Map((mappings??[]).map((m:any)=>[String(m.product_id),m]));
      const ready=[];
      for(const p of productRows??[]){
        const m:any=mappingByProduct.get(String(p.id));
        if(!m||m.currency!=="USD")continue;
        const code=String(p.product_code??"").toUpperCase();
        const approvedSku=HOMSCARD_APPROVED_FIXED_SKUS_BY_CODE.get(code);
        if(!approvedSku||String(m.supplier_sku)!==approvedSku)continue;
        const live=liveById.get(String(m.supplier_sku));
        const liveCost=Number(live?.price);
        const params=Array.isArray(live?.params)?live.params.filter((v:unknown)=>typeof v==="string"&&v.trim()):[];
        if(!live||live.available!==true||live.product_type!=="package"||!Number.isFinite(liveCost)||liveCost<=0||
           !params.some((v:string)=>/player\s*id/i.test(v)))continue;
        const productMarkup=Number(p.markup_percent ?? markup);
        const minimumSaleUsd=Number((liveCost*(1+productMarkup/100)).toFixed(2));
        const saleUsd=Number(Number(p.price_usd).toFixed(2));
        if(!(saleUsd>0)||!Number.isFinite(productMarkup)||productMarkup<0||saleUsd+0.000001<minimumSaleUsd)continue;
        const saleSyp=Number((saleUsd*marketRate*(1+buffer/100)/100).toFixed(2));
        ready.push({product_id:p.id,product_code:p.product_code,name:p.name,description:p.description||live.description||"",
          category:p.category,supplier_sku:String(m.supplier_sku),target_label:String(params[0]).slice(0,80),
          image:typeof live.image==="string"&&/^https:\/\//i.test(live.image)?live.image:null,
          supplier_cost_usd:liveCost,source:"baran_live_catalog",sale_usd:saleUsd,sale_syp:saleSyp,
          markup_percent:productMarkup,currency,can_purchase:false});
      }
      for(const live of liveResponse.payload.data??[]){
        const sku=String(live?.id??"").trim();
        if(!HOMSCARD_APPROVED_FREEFIRE_FIXED_SKUS.has(sku))continue;
        const liveName=String(live?.name??"").trim();
        const categoryText=String(live?.category??"").trim();
        if((!/free\s*fire|freefire|فري\s*فاير|فريفاير/i.test(categoryText+" "+liveName)&&!["483","484"].includes(sku))||
           live?.available!==true||String(live?.product_type??"").toLowerCase()!=="package")continue;
        const liveCost=Number(live?.price);
        const params=Array.isArray(live?.params)?live.params.filter((v:unknown)=>typeof v==="string"&&v.trim()):[];
        if(!Number.isFinite(liveCost)||liveCost<=0||
           !params.some((v:string)=>/player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(v)))continue;
        const saleUsd=Number((liveCost*(1+markup/100)).toFixed(2));
        const saleSyp=Number((saleUsd*marketRate*(1+buffer/100)/100).toFixed(2));
        ready.push({
          product_id:"homscard-live-"+sku,product_code:"FREEFIRE_LIVE_"+sku,
          name:String(liveName||("Free Fire "+sku)).slice(0,120),
          description:String(live.description||"").slice(0,1200),category:"game",
          supplier_sku:sku,target_label:String(params[0]).slice(0,80),
          image:typeof live.image==="string"&&/^https:\/\//i.test(live.image)?live.image:null,
          supplier_cost_usd:liveCost,source:"baran_live_catalog",sale_usd:saleUsd,sale_syp:saleSyp,
          markup_percent:markup,currency,can_purchase:false,
        });
      }
      if(!isQuote)return json({success:true,mode:"live_read_only_fixed_catalog",source:"BARAN GAME live catalog",can_purchase:false,can_create_order:false,charged:false,order_created:false,products:ready});
      const selected=ready.find((p:any)=>p.product_code===productCode);
      if(!selected)return json({success:false,error:"المنتج الثابت غير معتمد حالياً أو يحتاج تحديث تدقيق المورد."},404);
      const selectedSku=HOMSCARD_APPROVED_FIXED_SKUS_BY_CODE.get(productCode);
      const gameScope=productCode.startsWith("PUBG_")?"pubg":
        productCode.startsWith("JAWAKER_")?"jawaker":
        (productCode.startsWith("FREEFIRE_")||["HOMSCARD_483","HOMSCARD_484"].includes(productCode))?"freefire":null;
      if(!selectedSku||!gameScope)
        return json({success:false,can_create_order:false,can_purchase:false,charged:false,order_created:false,error:"الباقة خارج قائمة الألعاب الثابتة المعتمدة."},409);
      const {data:purchaseAllowed,error:purchaseControlError}=await admin.rpc("baran_purchase_control_allows",{
        p_game:gameScope,p_supplier:"homscard",p_product_sku:selectedSku,
      });
      if(purchaseControlError)
        return json({success:false,code:"PURCHASE_CONTROL_CHECK_FAILED",can_create_order:false,can_purchase:false,
          charged:false,order_created:false,error:"تعذر التحقق من مفاتيح الشراء؛ لم ننشئ طلباً ولم نخصم رصيداً."},503);
      const purchaseReady=purchaseAllowed===true;
      const quote={product_code:selected.product_code,product_name:selected.name,player_id_masked:requestPlayerId.length>4?requestPlayerId.slice(0,2)+"•••"+requestPlayerId.slice(-2):"••••",
        sale_usd:selected.sale_usd,sale_syp:selected.sale_syp,currency,markup_percent:selected.markup_percent,
        commercial_rate:Number((marketRate*(1+buffer/100)/100).toFixed(4))};
      return json({success:true,mode:"fixed_quote_ready",can_create_order:purchaseReady,can_purchase:purchaseReady,
        charged:false,order_created:false,quote,
        message:purchaseReady?"اكتمل فحص المنتج والسعر والمورد والتحكم. لم يُنشأ طلب ولم يُخصم أي رصيد بعد.":"السعر والمنتج متحققان، لكن الشراء ما زال مغلقاً. لم يُنشأ طلب ولم يُخصم أي رصيد."});
    }

    if ((body?.action === "homscard_app_catalog" || body?.action === "homscard_variable_catalog")) {
      const catalogSection = String(body?.catalog_section ?? "all").trim().toLowerCase();
      const allowedCatalogSections = new Set(["all", "pubg", "freefire", "jawaker", "apps", "wallets"]);
      if (!allowedCatalogSections.has(catalogSection)) {
        return json({ success: false, error: "قسم الكتالوج المطلوب غير معروف." }, 400);
      }
      // Games (variable quantity), apps, and wallets read the live reseller catalog.
      // Saved page audits are only fallbacks for fields absent from the live API.
      let liveResponse: { http_status: number; payload: any };
      try {
        liveResponse = await getHomscardAvailableCatalog();
      } catch (error) {
        console.error("HOMSCARD_VARIABLE_LIVE_CATALOG_FAILED", error instanceof Error ? error.message : String(error));
        return json({ success: false, error: "تعذر الاتصال بالكتالوج المباشر الآن. لم نعرض بيانات قديمة." }, 503);
      }
      if (liveResponse.http_status !== 200 || liveResponse.payload?.status !== "OK" || !Array.isArray(liveResponse.payload?.data)) {
        console.error("HOMSCARD_VARIABLE_LIVE_CATALOG_BAD_RESPONSE", {
          http_status: liveResponse.http_status,
          supplier_status: liveResponse.payload?.status ?? null,
          supplier_error_code: liveResponse.payload?.error?.code ?? null,
        });
        return json({ success: false, error: "لم يصل رد صالح من الكتالوج المباشر. لم نعرض بيانات مخزنة." }, 503);
      }
      const liveById = new Map<string, any>((liveResponse.payload.data ?? [])
        .map((item: any) => [String(item?.id ?? "").trim(), item]));

      let auditRows: any[] = [];
      // Only Jawaker's variable SKU consumes page-audit fallback data. Avoid
      // reading the entire audit history for apps, wallets, or fixed-game sections.
      if (catalogSection === "all" || catalogSection === "jawaker") {
        const { data, error } = await admin.from("baran_homscard_audit_items")
          .select("product_id,product_name,product_data,page_data,page_status,updated_at")
          .eq("product_id", "865").eq("page_status", "success")
          .order("updated_at", { ascending: false }).limit(1);
        if (error) return json({ success: false, error: "تعذر تحميل بيانات التحقق الإضافية للمنتج." }, 503);
        auditRows = data ?? [];
      }
      const { data: settings, error: settingsError } = await admin.from("store_settings")
        .select("market_exchange_rate,fx_buffer_percent,product_markup_percent").eq("id", "main").maybeSingle();
      if (settingsError || !settings) return json({ success: false, error: "إعدادات التسعير غير متاحة." }, 503);
      const marketRate = Number(settings.market_exchange_rate), buffer = Number(settings.fx_buffer_percent), markup = Number(settings.product_markup_percent);
      if (![marketRate,buffer,markup].every(Number.isFinite) || marketRate <= 0 || buffer < 0 || markup < 0)
        return json({ success: false, error: "إعدادات التسعير غير صالحة." }, 503);
      const { data: variableSupplier, error: variableSupplierError } = await admin.from("suppliers")
        .select("id").ilike("name", "HomsCard").eq("is_active", true).maybeSingle();
      if (variableSupplierError || !variableSupplier) return json({ success: false, error: "الربط المباشر غير متاح حالياً." }, 503);
      const { data: variableMappings, error: variableMappingsError } = await admin.from("supplier_products")
        .select("supplier_sku,products(markup_percent,price_usd,price_syp,product_code,category,is_active,catalog_visible,catalog_group)")
        .eq("supplier_id", variableSupplier.id).eq("is_preferred", true);
      if (variableMappingsError) return json({ success: false, error: "تعذر تحميل إعدادات تسعير المنتجات." }, 503);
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
        }]));
      const latestAudit = new Map<string, any>();
      for (const row of auditRows ?? []) if (!latestAudit.has(String(row.product_id))) latestAudit.set(String(row.product_id), row);

      const publicText = (value: unknown, limit: number) => String(value ?? "")
        .replace(/Homs\s*Card|حمص\s*كارد/gi, "BARAN GAME")
        .replace(/homscard/gi, "BARAN GAME")
        .trim().slice(0, limit);
      const result: Array<Record<string, any>> = [];
      const appProducts: Array<Record<string, any>> = [];
      let excludedUnavailable = 0, excludedMissingLimits = 0, excludedAppProducts = 0;
      for (const item of liveResponse.payload.data) {
        const id = String(item?.id ?? "").trim();
        const rawCategory = String(item?.category ?? "").trim();
        const category = rawCategory.replace(/^ال/, "");
        const categoryKey = rawCategory.toLocaleLowerCase("en").trim();
        const gameCategories = new Set(["pubg", "pubg mobile", "ببجي", "ببجي موبايل", "ببجي تركية", "ببجي عرض 🔥", "free fire", "freefire", "فري فاير", "فريفاير", "mobile legends", "النجاة في السقيع", "انتقام السلاطين", "بلياردو", "ديلتا delta force", "روبلكس", "لودو كلوب", "يلا لودو", "جواكر"]);
        const appCategories = new Set(["تطبيقات", "ddlive", "imo", "iptv", "livu", "look", "meyo", "mixu", "sugo tr", "tumile", "watch", "yalla live", "netflix", "شاهد vip", "نجوم تيلجرام", "tango", "top top", "toptop"]);
        const productName = String(item?.name ?? "");
        const namedGame = /pubg|ببجي|ببجى|free\s*fire|freefire|فري\s*فاير|فريفاير/i.test(rawCategory + " " + productName);
        const isSupportedCategory = ["ألعاب", "جواكر", "تطبيقات", "محافظ"].some(value => category.startsWith(value)) ||
          gameCategories.has(categoryKey) || appCategories.has(categoryKey) || namedGame;
        const productType = String(item?.product_type ?? "").toLowerCase();
        if (!isSupportedCategory || (productType !== "quantity" && productType !== "package")) continue;

        // Applications are emitted in their own live-only array. They never share
        // the approved game/Jawaker product list and never use old local product rows.
        const appIdentity = rawCategory + " " + productName;
        const isWalletCategory = /محافظ|wallet/i.test(appIdentity);
        const isTelecomCategory = /اتصالات|telecom|سيريتل|سيرياتيل|syriatel|\bMTN\b/i.test(appIdentity);
        const isAppCategory = !isWalletCategory && !isTelecomCategory && !namedGame &&
          (/^تطبيقات/.test(category) || appCategories.has(categoryKey) || /^(apps?|applications?)$/i.test(categoryKey));
        if (catalogSection === "apps" ? !isAppCategory : isAppCategory) continue;
        if (catalogSection !== "all" && catalogSection !== "jawaker" && catalogSection !== "apps") continue;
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
          const saleUnitSyp = Number((saleUnitUsd * marketRate * (1 + buffer / 100) / 100).toFixed(8));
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

        const isJawakerToken = id === "865" && /jawaker|جواكر/i.test(rawCategory + " " + productName);
        // Only the approved Jawaker variable-quantity SKU is emitted here; fixed game packages use fixed_products.
        if (!isJawakerToken || productType !== "quantity") continue;
        const cost = Number(item?.price);
        if (item?.available !== true) {
          excludedUnavailable++;
          continue;
        }
        if (!/^\d{1,10}$/.test(id)) continue;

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
        const pricing = marginBySku.get(id);
        const itemMarkup = Number(pricing?.markup ?? markup);
        const salePriceFloorUsd = Number(pricing?.salePriceFloorUsd ?? 0);
        const description = publicText(item?.description || "", 1200);
        const selectedLocalProduct = pricing?.productCode === "JAWAKER_TOKENS" &&
          pricing.productActive === true && pricing.catalogVisible === true &&
          pricing.catalogGroup === "homscard_variable" && pricing.productCategory === "game" &&
          params.length === 1 && /player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(params[0]) &&
          Number(pricing.salePriceFloorUsd) > 0 && Number(pricing.salePriceFloorSyp) > 0;
        result.push({
          product_id: id,
          name: publicText(item?.name || audit?.product_name || "منتج", 120),
          category: category === "جواكر" ? "ألعاب" : publicText(rawCategory, 80),
          source_category: publicText(rawCategory, 80),
          product_type: productType,
          min_quantity: hasQuantityLimits ? min : null,
          max_quantity: hasQuantityLimits ? max : null,
          image,
          description,
          requires_target: !!targetField,
          target_label: publicText(targetField?.label ?? "بيانات الحساب (إن لزمت)", 80),
          price_review_required: !hasSupplierCost || (productType === "quantity" && !hasQuantityLimits),
          review_reason: !hasSupplierCost ? "سعر المورد غير متاح" : (productType === "quantity" && !hasQuantityLimits ? "حدود الكمية غير مكتملة" : null),
          ...(hasSupplierCost && hasQuantityLimits ? (() => {
            const saleUnitUsd = Number((cost * (1 + itemMarkup / 100)).toFixed(8));
            const saleUnitSyp = Number((saleUnitUsd * marketRate * (1 + buffer / 100) / 100).toFixed(8));
            return { markup_percent: itemMarkup, sale_unit_usd: saleUnitUsd, sale_unit_syp: saleUnitSyp };
          })() : {}),
          available: true,
          ...(selectedLocalProduct ? {
            product_code: pricing.productCode,
            selected_homscard_product: true,
            catalog_group: pricing.catalogGroup,
            price_usd: Number(pricing.salePriceFloorUsd),
            price_syp: Number((Number(pricing.salePriceFloorUsd) * marketRate * (1 + buffer / 100) / 100).toFixed(8)),
          } : {}),
        });
      }

      // Fixed PUBG and Free Fire packages: verify stored sale prices against live supplier cost.
      let fixedRows: any[] = [];
      if (catalogSection !== "apps" && catalogSection !== "wallets") {
        let fixedRowsQuery = admin.from("products")
          .select("id,product_code,name,description,category,price_usd,price_syp,markup_percent,catalog_group,catalog_visible,sort_order")
          .eq("is_active", true).gt("price_usd", 0)
          .order("sort_order", { ascending: true }).limit(250);
        if (catalogSection === "pubg") fixedRowsQuery = fixedRowsQuery.or(
          "and(catalog_group.is.null,product_code.like.PUBG_%),and(catalog_group.eq.homscard_fixed,product_code.like.PUBG_%),and(catalog_group.is.null,product_code.like.HOMSCARD_%),and(catalog_group.eq.homscard_fixed,product_code.like.HOMSCARD_%)");
        else if (catalogSection === "freefire") fixedRowsQuery = fixedRowsQuery.or(
          "and(catalog_group.is.null,product_code.like.FREEFIRE_%),and(catalog_group.eq.homscard_fixed,product_code.like.FREEFIRE_%),and(catalog_group.is.null,product_code.like.HOMSCARD_%),and(catalog_group.eq.homscard_fixed,product_code.like.HOMSCARD_%)");
        else if (catalogSection === "jawaker") fixedRowsQuery = fixedRowsQuery.or(
          "and(catalog_group.is.null,product_code.like.JAWAKER_%),and(catalog_group.eq.homscard_fixed,product_code.like.JAWAKER_%),and(catalog_group.is.null,product_code.like.HOMSCARD_%),and(catalog_group.eq.homscard_fixed,product_code.like.HOMSCARD_%)");
        else fixedRowsQuery = fixedRowsQuery.or("catalog_group.is.null,catalog_group.eq.homscard_fixed");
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
        const selectedLocal = /^HOMSCARD_\d{1,10}$/.test(code);
        const skuFromLocalCode = selectedLocal ? code.slice("HOMSCARD_".length) : "";
        const approvedSku = HOMSCARD_APPROVED_FIXED_SKUS_BY_CODE.get(code) ?? (selectedLocal ? skuFromLocalCode : null);
        if (!approvedSku) continue;
        if (selectedLocal && (product.catalog_visible !== true || product.category !== "game")) continue;
        const mapping: any = fixedMappingByProduct.get(String(product.id));
        if (!mapping || mapping.currency !== "USD") continue;
        const sku = String(mapping.supplier_sku ?? "").trim();
        if (sku !== approvedSku) continue;
        const live = liveById.get(sku);
        const liveCost = Number(live?.price);
        const params = Array.isArray(live?.params)
          ? live.params.filter((v: unknown) => typeof v === "string" && v.trim()) : [];
        const liveIdentity = String(live?.category ?? "") + " " + String(live?.name ?? "");
        // Selected local products carry the authoritative storefront game identity.
        // Some supplier package names omit the game name (e.g. the 2420-diamond SKU),
        // so validate the section against both identities while retaining the live SKU checks.
        const sectionIdentity = liveIdentity + " " + String(product.product_code ?? "") + " " + String(product.name ?? "");
        const selectedFreeFireMembership = selectedLocal && ["483", "484"].includes(String(mapping.supplier_sku ?? ""));
        const sectionMatches = (selectedFreeFireMembership && ["all", "freefire"].includes(catalogSection)) ||
          (catalogSection === "all"
            ? /(pubg|ببجي|free\s*fire|freefire|فري\s*فاير|jawaker|جواكر)/i.test(sectionIdentity)
            : catalogSection === "pubg" ? /(pubg|ببجي)/i.test(sectionIdentity)
            : catalogSection === "freefire" ? /(free\s*fire|freefire|فري\s*فاير|فريفاير)/i.test(sectionIdentity)
            : catalogSection === "jawaker" ? /(jawaker|جواكر)/i.test(sectionIdentity) : false);
        if (!live || live.available !== true || String(live.product_type ?? "").toLowerCase() !== "package" ||
            !Number.isFinite(liveCost) || liveCost <= 0 ||
            params.length !== 1 || !/player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(params[0]) ||
            (selectedLocal && !sectionMatches)) continue;
        const productMarkup = Number(product.markup_percent ?? markup);
        const minimumSaleUsd = Number((liveCost * (1 + productMarkup / 100)).toFixed(2));
        const saleUsd = Number(Number(product.price_usd).toFixed(2));
        if (!Number.isFinite(productMarkup) || productMarkup < 0 || !(saleUsd > 0) ||
            saleUsd + 0.000001 < minimumSaleUsd) continue;
        const saleSyp = Number((saleUsd * marketRate * (1 + buffer / 100) / 100).toFixed(2));
        fixedProducts.push({
          product_id: product.id,
          supplier_sku: sku,
          product_code: code,
          name: publicText(product.name || code, 120),
          description: publicText(product.description || live.description || "", 1200),
          category: "game",
          source_category: publicText(live?.category ?? "", 80),
          product_type: "package",
          ...(selectedLocal ? { selected_homscard_product: true, catalog_group: "homscard_fixed" } : {}),
          price_usd: selectedLocal ? Number(product.price_usd) : saleUsd,
          price_syp: saleSyp,
          markup_percent: productMarkup,
          sort_order: Number(product.sort_order) || 0,
          target_label: publicText(params[0], 80),
          requires_target: true,
          image: typeof live.image === "string" && /^https:\/\//i.test(live.image) ? live.image : null,
          available: true,
          price_verified_live: true,
        });
      }

      // Free Fire fixed packages are sourced exclusively from the current live API response.
      // No manually created Free Fire product rows are needed for storefront discovery.
      for (const live of liveResponse.payload.data ?? []) {
        const sku = String(live?.id ?? "").trim();
        const liveName = String(live?.name ?? "").trim();
        const categoryText = String(live?.category ?? "").trim();
        if (!HOMSCARD_APPROVED_FREEFIRE_FIXED_SKUS.has(sku) ||
            (!/free\s*fire|freefire|فري\s*فاير|فريفاير/i.test(categoryText + " " + liveName) && !["483", "484"].includes(sku)) ||
            live?.available !== true || String(live?.product_type ?? "").toLowerCase() !== "package") continue;
        const liveCost = Number(live?.price);
        const params = Array.isArray(live?.params)
          ? live.params.filter((v: unknown) => typeof v === "string" && v.trim()) : [];
        if (!Number.isFinite(liveCost) || liveCost <= 0 ||
            !params.some((v: string) => /player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(v))) continue;
        const productMarkup = Number(marginBySku.get(sku)?.markup ?? markup);
        if (!Number.isFinite(productMarkup) || productMarkup < 0) continue;
        const saleUsd = Number((liveCost * (1 + productMarkup / 100)).toFixed(2));
        const saleSyp = Number((saleUsd * marketRate * (1 + buffer / 100) / 100).toFixed(2));
        const image = typeof live.image === "string" && /^https:\/\//i.test(live.image) ? live.image : null;
        const jewelAmount = Number((liveName.match(/[0-9][0-9,]*/)?.[0] ?? "").replace(/,/g, "")) || 0;
        fixedProducts.push({
          product_id: "homscard-live-" + sku,
          supplier_sku: sku,
          product_code: "FREEFIRE_LIVE_" + sku,
          name: publicText(liveName || ("Free Fire " + sku), 120),
          description: publicText(live.description || "", 1200),
          category: "game",
          product_type: "package",
          price_usd: saleUsd,
          price_syp: saleSyp,
          markup_percent: productMarkup,
          sort_order: jewelAmount || (100000 + Number(sku)),
          target_label: publicText(params[0], 80),
          requires_target: true,
          image,
          available: true,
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
      if (catalogSection === "all" || catalogSection === "wallets") {
        const { data, error } = await admin.from("products")
          .select("id,product_code,name,markup_percent")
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
        const saleUnitSyp = Number((saleUnitUsd * marketRate * (1 + buffer / 100) / 100).toFixed(8));
        walletProducts.push({
          wallet_key: walletKey, name: String(product.name ?? "").trim().slice(0, 100),
          min_quantity: min, max_quantity: max, target_label: targetLabel,
          sale_unit_usd: saleUnitUsd, sale_unit_syp: saleUnitSyp,
          market_rate_new: marketRate / 100, available: true,
        });
      }
      // Return only the requested storefront section. The legacy "all" response
      // remains available for existing internal callers during the migration.
      const scopedProducts = catalogSection === "all" || catalogSection === "jawaker"
        ? result.filter((item: any) => catalogSection === "all" || String(item.product_id) === "865")
        : [];
      const scopedApps = catalogSection === "all" || catalogSection === "apps" ? appProducts : [];
      const scopedWallets = catalogSection === "all" || catalogSection === "wallets" ? walletProducts : [];
      const scopedFixed = catalogSection === "all" ? fixedProducts
        : catalogSection === "pubg" ? fixedProducts.filter((item: any) => String(item.product_code).startsWith("PUBG_"))
        : catalogSection === "freefire" ? fixedProducts.filter((item: any) => String(item.product_code).startsWith("FREEFIRE_"))
        : catalogSection === "jawaker" ? fixedProducts.filter((item: any) => String(item.product_code).startsWith("JAWAKER_"))
        : [];
      return json({
        success: true,
        products: scopedProducts,
        app_products: scopedApps,
        wallet_products: scopedWallets,
        fixed_products: scopedFixed,
        fetched_at: new Date().toISOString(),
        mode: "live_read_only_unified_catalog",
        scope: catalogSection,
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
      const isApp = !/محافظ|wallet|اتصالات|telecom|سيريتل|سيرياتيل|syriatel|\\bMTN\\b|pubg|ببجي|free\\s*fire|freefire|فري\\s*فاير|جواكر|jawaker/i.test(identity) &&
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
        .select("market_exchange_rate,fx_buffer_percent,product_markup_percent").eq("id", "main").maybeSingle();
      if (settingsError || !settings) return json({ success: false, error: "إعدادات تسعير التطبيقات غير متاحة." }, 503);
      const marketRate = Number(settings.market_exchange_rate), bufferPercent = Number(settings.fx_buffer_percent);
      if (![marketRate, bufferPercent].every(Number.isFinite) || marketRate <= 0 || bufferPercent < 0)
        return json({ success: false, error: "إعدادات سعر الصرف غير صالحة." }, 503);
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
      const saleSyp = Number((saleUsd * marketRate * (1 + bufferPercent / 100) / 100).toFixed(2));
      const quote = {
        product_id: productId, product_name: liveName, quantity, min_quantity: minQuantity,
        max_quantity: maxQuantity, sale_usd: saleUsd, sale_syp: saleSyp,
        currency: "SYP_NEW", markup_percent: markupPercent, source: "live_supplier_api",
      };
      return json({ success: true, mode: "live_read_only_quote", can_create_order: false,
        can_purchase: false, charged: false, order_created: false, quote,
        message: "تم حساب السعر من بيانات التطبيق الحية فقط. لم يتم إنشاء طلب أو تنفيذ شحن أو خصم رصيد." });
    }

    if (body?.action === "homscard_variable_quote") {
      const productId = typeof body.product_id === "string" ? body.product_id.trim() : "";
      const quantity = Number(body.quantity);
      const playerId = typeof body.player_id === "string" ? body.player_id.trim() : "";
      const currency = typeof body.payment_currency === "string" ? body.payment_currency.toUpperCase() : "SYP";
      if (!HOMSCARD_APPROVED_VARIABLE_GAME_SKUS.has(productId))
        return json({ success: false, error: "هذا المنتج خارج قائمة الكميات المتغيرة المعتمدة." }, 403);
      if (!Number.isSafeInteger(quantity) || quantity <= 0) return json({ success: false, error: "أدخل كمية صحيحة." }, 400);
      if (playerId.length > 100) return json({ success: false, error: "بيانات الحساب أطول من المسموح." }, 400);
      if (!["USD","SYP"].includes(currency)) return json({ success: false, error: "عملة الدفع غير مدعومة." }, 400);
      let liveResponse: { http_status: number; payload: any };
      try {
        liveResponse = await homscardRequest("/products.php?products_id=" + encodeURIComponent(productId), "GET");
      } catch (error) {
        console.error("HOMSCARD_JAWAKER_LIVE_QUOTE_FAILED", error instanceof Error ? error.message : String(error));
        return json({ success: false, error: "تعذر تحديث سعر جواكر من الربط الحي." }, 503);
      }
      const liveRows = Array.isArray(liveResponse.payload?.data) ? liveResponse.payload.data : [];
      const live = liveRows.find((item: any) => String(item?.id ?? "").trim() === productId);
      const liveName = String(live?.name ?? ""), liveCategory = String(live?.category ?? "");
      const minQuantity = Number(live?.qty_values?.min), maxQuantity = Number(live?.qty_values?.max);
      const unitCost = Number(live?.price);
      const params = Array.isArray(live?.params) ? live.params.filter((v: unknown) => typeof v === "string" && v.trim()) : [];
      if (liveResponse.http_status !== 200 || liveResponse.payload?.status !== "OK" || !live ||
          live.available !== true || live.product_type !== "quantity" ||
          !/jawaker|جواكر/i.test(liveCategory + " " + liveName) ||
          !Number.isSafeInteger(minQuantity) || !Number.isSafeInteger(maxQuantity) ||
          minQuantity < 1 || maxQuantity < minQuantity || quantity < minQuantity || quantity > maxQuantity ||
          !Number.isFinite(unitCost) || unitCost <= 0 || params.length !== 1 ||
          !/player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(params[0])) {
        return json({ success: false, error: "بيانات أو سعر أو حدود جواكر لا تطابق المنتج الحي المعتمد." }, 409);
      }
      const { data: settings, error: settingsError } = await admin.from("store_settings")
        .select("market_exchange_rate,fx_buffer_percent,product_markup_percent").eq("id", "main").maybeSingle();
      if (settingsError || !settings) return json({ success: false, error: "إعدادات التسعير غير متاحة." }, 503);
      const marketRate = Number(settings.market_exchange_rate), bufferPercent = Number(settings.fx_buffer_percent);
      if (![marketRate, bufferPercent].every(Number.isFinite) || marketRate <= 0 || bufferPercent < 0)
        return json({ success: false, error: "إعدادات سعر الصرف غير صالحة." }, 503);
      const { data: variableSupplier, error: variableSupplierError } = await admin.from("suppliers")
        .select("id").ilike("name", "HomsCard").eq("is_active", true).maybeSingle();
      if (variableSupplierError || !variableSupplier) return json({ success: false, error: "الربط المباشر غير متاح حالياً." }, 503);
      const { data: marginMapping, error: marginMappingError } = await admin.from("supplier_products")
        .select("products(markup_percent)").eq("supplier_id", variableSupplier.id)
        .eq("supplier_sku", productId).eq("is_preferred", true).maybeSingle();
      if (marginMappingError || !marginMapping)
        return json({ success: false, error: "ربط SKU جواكر المعتمد غير موجود." }, 503);
      const mappedProduct: any = Array.isArray(marginMapping.products) ? marginMapping.products[0] : marginMapping.products;
      const markupPercent = Number(mappedProduct?.markup_percent ?? settings.product_markup_percent);
      if (!Number.isFinite(markupPercent) || markupPercent < 0)
        return json({ success: false, error: "هامش ربح جواكر غير صالح." }, 503);
      const commercialRate = marketRate * (1 + bufferPercent / 100);
      const totalCost = unitCost * quantity;
      const round = (value: number, digits: number) => Number((value + Number.EPSILON).toFixed(digits));
      const saleUsd = round(totalCost * (1 + markupPercent / 100), 4);
      const saleSyp = Number((totalCost * (1 + markupPercent / 100) * commercialRate / 100).toFixed(2));
      const { data: adminRecord, error: adminCheckError } = await admin.from("admin_users")
        .select("user_id").eq("user_id", user.id).maybeSingle();
      if (adminCheckError) return json({ success: false, error: "تعذر التحقق من صلاحية الإدارة." }, 500);
      const quote: Record<string, unknown> = {
        product_id: productId, product_name: liveName, quantity, min_quantity: minQuantity, max_quantity: maxQuantity,
        sale_usd: saleUsd, sale_syp: saleSyp, commercial_rate: round(commercialRate / 100, 2),
        markup_percent: markupPercent, currency, source: "live_supplier_api",
      };
      if (adminRecord) {
        quote.cost_usd = round(totalCost, 6);
        quote.profit_usd = round(saleUsd - totalCost, 6);
        quote.profit_syp = Number(((saleUsd - totalCost) * commercialRate / 100).toFixed(2));
        quote.is_admin = true;
      }
      return json({ success: true, mode: "live_read_only_quote", can_create_order: false, can_purchase: false,
        charged: false, order_created: false, quote,
        message: "تم حساب السعر من بيانات المورد الحية فقط. لم يتم إنشاء طلب أو تنفيذ شحن أو خصم رصيد." });
    }


    // Customer checkout is explicitly disabled. Keep this server-side gate ahead of
    // both order creation handlers so a direct API call cannot bypass disabled UI buttons.
    if (!HOMSCARD_CUSTOMER_CHECKOUT_ENABLED &&
        body?.action === "homscard_variable_create_order") {
      return json({
        success: false,
        code: "HOMSCARD_READ_ONLY",
        can_create_order: false,
        can_purchase: false,
        charged: false,
        order_created: false,
        error: "الكتالوج للمعاينة فقط. الشراء والشحن متوقفان حالياً.",
      }, 409);
    }

    if (body?.action === "homscard_selected_quote" || body?.action === "homscard_selected_create_order") {
      const isCreate = body.action === "homscard_selected_create_order";
      const productCode = typeof body.product_code === "string" ? body.product_code.trim().toUpperCase() : "";
      const quantity = Number(body.quantity ?? 1);
      const currency = typeof body.payment_currency === "string" ? body.payment_currency.toUpperCase() : "SYP";
      const playerId = typeof body.player_id === "string" ? body.player_id.trim() : "";
      const requestId = typeof body.request_id === "string" ? body.request_id.trim() : "";
      if (!/^[A-Z0-9_]{3,100}$/.test(productCode) || !Number.isSafeInteger(quantity) || quantity < 1 ||
          quantity > 100000000 || !["USD","SYP"].includes(currency) || playerId.length < 2 || playerId.length > 100 ||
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
      const min=type==="quantity"?Number(live?.qty_values?.min):1;
      const max=type==="quantity"?Number(live?.qty_values?.max):1;
      if(liveResponse.http_status!==200||liveResponse.payload?.status!=="OK"||!live||live.available!==true||
         !["package","quantity"].includes(type)||!Number.isFinite(cost)||cost<=0||
         !Number.isSafeInteger(min)||!Number.isSafeInteger(max)||min<1||max<min||quantity<min||quantity>max||
         (type==="package"&&(quantity!==1||product.catalog_group!=="homscard_fixed"))||
         (type==="quantity"&&product.catalog_group!=="homscard_variable")||
         params.length!==1||!/player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(params[0]))
        return json({success:false,error:"نوع المنتج أو توفره أو حدوده أو حقل Player ID لا يطابق بيانات المورد الحالية."},409);
      if(Math.abs(cost-Number(mapping.unit_cost))>0.000001)
        return json({success:false,error:"تغيرت تكلفة المورد عن تكلفة الربط؛ أوقفنا العملية قبل الطلب أو الخصم."},409);
      const {data:audit,error:auditError}=await admin.from("baran_homscard_audit_items")
        .select("product_data,page_data,updated_at").eq("product_id",sku).eq("page_status","success")
        .order("updated_at",{ascending:false}).limit(1).maybeSingle();
      if(auditError||!audit||Date.now()-new Date(audit.updated_at).getTime()>24*60*60*1000||
         audit.product_data?.available!==true||String(audit.product_data?.product_type??"").toLowerCase()!==type||
         Math.abs(Number(audit.product_data?.price)-cost)>0.000001||
         !/player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(String(audit.page_data?.text??"")))
        return json({success:false,error:"فحص صفحة المنتج قديم أو لا يطابق بيانات المورد الحالية."},409);
      const auditParams=Array.isArray(audit.product_data?.params)?audit.product_data.params.filter((v:unknown)=>typeof v==="string"&&v.trim()):[];
      const inputSchema=Array.isArray(mapping.input_schema)?mapping.input_schema:[];
      if(auditParams.length!==1||!/player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(auditParams[0])||
         inputSchema.length!==1||!(/player\s*id|معرف اللاعب|ايدي اللاعب/i.test(String(inputSchema[0]?.label??"")+" "+String(inputSchema[0]?.name??"")) )||
         inputSchema[0]?.required!==true)
        return json({success:false,error:"حقول الطلب غير متطابقة؛ هذا المنتج يحتاج مراجعة قبل الشراء."},409);
      if(type==="quantity"&&(Number(audit.product_data?.qty_values?.min)!==min||Number(audit.product_data?.qty_values?.max)!==max))
        return json({success:false,error:"حدود الكمية لا تطابق آخر تدقيق."},409);
      const {data:purchaseAllowed,error:purchaseError}=await admin.rpc("baran_homscard_selected_purchase_allows",{p_product_sku:sku});
      const purchaseReady=!purchaseError&&purchaseAllowed===true;
      const {data:selectedPricingSettings,error:selectedPricingError}=await admin.from("store_settings")
        .select("market_exchange_rate,fx_buffer_percent").eq("id","main").maybeSingle();
      const selectedMarketRate=Number(selectedPricingSettings?.market_exchange_rate);
      const selectedFxBuffer=Number(selectedPricingSettings?.fx_buffer_percent);
      if(selectedPricingError||!selectedPricingSettings||!Number.isFinite(selectedMarketRate)||selectedMarketRate<=0||
         !Number.isFinite(selectedFxBuffer)||selectedFxBuffer<0)
        return json({success:false,error:"إعدادات سعر الصرف غير متاحة؛ لم ننشئ طلباً أو نخصم رصيداً."},503);
      const saleUsd=Number(product.price_usd)*quantity;
      const saleSyp=Number((Number(product.price_usd)*selectedMarketRate*(1+selectedFxBuffer/100)/100*quantity).toFixed(2));
      if(!Number.isFinite(saleUsd)||saleUsd<=0||!Number.isFinite(saleSyp)||saleSyp<=0)
        return json({success:false,error:"تعذر حساب إجمالي سعر البيع."},503);
      if(!isCreate){
        return json({success:true,mode:"selected_product_quote",can_create_order:purchaseReady,can_purchase:purchaseReady,
          charged:false,order_created:false,quote:{product_code:product.product_code,product_id:sku,
            product_name:product.name,category:product.category,product_type:type,quantity,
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

    if (body?.action === "homscard_variable_create_order") {
      const productId=typeof body.product_id==="string"?body.product_id.trim():"";
      const quantity=Number(body.quantity);
      const currency=typeof body.payment_currency==="string"?body.payment_currency.toUpperCase():"SYP";
      const playerId=typeof body.player_id==="string"?body.player_id.trim():"";
      const requestId=typeof body.request_id==="string"?body.request_id.trim():"";
      if(!HOMSCARD_APPROVED_VARIABLE_GAME_SKUS.has(productId)||
         !Number.isSafeInteger(quantity)||quantity<1||!["USD","SYP"].includes(currency)||
         !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||
         playerId.length<2||playerId.length>100)
        return json({success:false,error:"بيانات طلب الكمية المخصصة غير صالحة أو المنتج خارج نطاق الألعاب المعتمدة."},400);
      const {data:purchaseAllowed,error:purchaseControlError}=await admin.rpc("baran_purchase_control_allows",{
        p_game:"jawaker",p_supplier:"homscard",p_product_sku:productId,
      });
      if(purchaseControlError||purchaseAllowed!==true)
        return json({success:false,code:"PURCHASE_CONTROL_BLOCKED",can_create_order:false,can_purchase:false,
          charged:false,order_created:false,error:"الشراء متوقف من مركز التحكم أو لم تكتمل مفاتيح الأمان الأربعة."},409);
      let liveResponse:{http_status:number;payload:any};
      try{liveResponse=await homscardRequest("/products.php?products_id="+encodeURIComponent(productId),"GET");}
      catch(error){console.error("HOMSCARD_VARIABLE_ORDER_PREFLIGHT_FAILED",String(error));return json({success:false,error:"تعذر التحقق المباشر من المنتج؛ لم يتم إنشاء طلب أو خصم رصيد."},503);}
      const liveRows=Array.isArray(liveResponse.payload?.data)?liveResponse.payload.data:[];
      const live=liveRows.find((item:any)=>String(item?.id??"")===productId);
      const min=Number(live?.qty_values?.min),max=Number(live?.qty_values?.max),cost=Number(live?.price);
      const params=Array.isArray(live?.params)?live.params.filter((v:unknown)=>typeof v==="string"&&v.trim()):[];
      if(liveResponse.http_status!==200||liveResponse.payload?.status!=="OK"||!live||
         live.available!==true||live.product_type!=="quantity"||!Number.isSafeInteger(min)||!Number.isSafeInteger(max)||
         min<1||max<min||quantity<min||quantity>max||!Number.isFinite(cost)||cost<=0||
         params.length!==1||!/player\s*id/i.test(params[0]))
        return json({success:false,error:"بيانات المنتج أو التوفر أو حدود الكمية لا تطابق شروط الطلب المباشر؛ لم يتم الخصم."},409);
      const {data:auditRow,error:auditError}=await admin.from("baran_homscard_audit_items")
        .select("product_data,page_data,updated_at").eq("product_id",productId).eq("page_status","success")
        .order("updated_at",{ascending:false}).limit(1).maybeSingle();
      const auditedCost=Number(auditRow?.product_data?.price);
      const auditedMin=Number(auditRow?.product_data?.qty_values?.min);
      const auditedMax=Number(auditRow?.product_data?.qty_values?.max);
      if(auditError||!auditRow||Date.now()-new Date(auditRow.updated_at).getTime()>24*60*60*1000||
         auditRow.product_data?.product_type!=="quantity"||auditRow.product_data?.available!==true||
         Math.abs(auditedCost-cost)>0.000001||auditedMin!==min||auditedMax!==max||
         !/player\s*id/i.test(String(auditRow.page_data?.text||"")))
        return json({success:false,error:"بيانات تدقيق المنتج أو تكلفته غير مطابقة أو تجاوزت 24 ساعة؛ أوقفنا الطلب قبل الخصم."},409);
      const {data:created,error:createError}=await admin.rpc("baran_create_homscard_variable_order",{
        p_user_id:user.id,p_product_id:productId,p_quantity:quantity,p_payment_currency:currency,
        p_player_id:playerId,p_request_id:requestId,
      });
      if(createError){console.error("HOMSCARD_VARIABLE_ORDER_CREATE_FAILED",createError.message);return json({success:false,error:createError.message||"تعذر تجهيز طلب الكمية المخصصة."},400);}
      const orderId=String(created?.order_id||""),supplierUuid=String(created?.supplier_order_uuid||"");
      const supplierSku=String(created?.supplier_sku||productId);
      if(!orderId||!supplierUuid||supplierSku!==productId)
        return json({success:false,error:"بيانات الطلب غير مكتملة؛ أوقفنا الإرسال للمراجعة.",order_id:orderId||null},503);
      const result=await homscardDispatchOrder(admin,created,orderId,supplierSku,supplierUuid,quantity,playerId);
      return json({success:true,order_id:orderId,...result});
    }

    if (body?.action === "homscard_fixed_create_order") {
      const productCode = typeof body.product_code === "string" ? body.product_code.trim().toUpperCase() : "";
      const currency = typeof body.payment_currency === "string" ? body.payment_currency.toUpperCase() : "SYP";
      const playerId = typeof body.player_id === "string" ? body.player_id.trim() : "";
      const requestId = typeof body.request_id === "string" ? body.request_id.trim() : "";
      if (!/^[A-Z0-9_]{3,100}$/.test(productCode) || !["USD","SYP"].includes(currency) ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) ||
          !/^[0-9]{5,24}$/.test(playerId))
        return json({success:false,error:"بيانات الطلب الثابت غير صالحة."},400);
      const {data:product,error:productError}=await admin.from("products")
        .select("id,price_usd,markup_percent,is_active,catalog_group")
        .eq("product_code",productCode).maybeSingle();
      if(productError||!product||product.is_active!==true||product.catalog_group!=="homscard_fixed")
        return json({success:false,error:"المنتج الثابت غير معتمد حالياً."},404);
      const {data:supplier,error:supplierError}=await admin.from("suppliers")
        .select("id").ilike("name","HomsCard").eq("is_active",true).maybeSingle();
      if(supplierError||!supplier)return json({success:false,error:"الربط المباشر غير متاح حالياً."},503);
      const {data:mapping,error:mappingError}=await admin.from("supplier_products")
        .select("supplier_sku,unit_cost,currency,is_preferred")
        .eq("supplier_id",supplier.id).eq("product_id",product.id).eq("is_preferred",true).maybeSingle();
      if(mappingError||!mapping||mapping.currency!=="USD"||!/^\d{1,10}$/.test(String(mapping.supplier_sku)))
        return json({success:false,error:"ربط رمز المنتج والتكلفة غير مكتمل."},503);
      const expectedSku=HOMSCARD_APPROVED_FIXED_SKUS_BY_CODE.get(productCode);
      const gameScope=productCode.startsWith("PUBG_")?"pubg":
        productCode.startsWith("JAWAKER_")?"jawaker":
        (productCode.startsWith("FREEFIRE_")||["HOMSCARD_483","HOMSCARD_484"].includes(productCode))?"freefire":null;
      if(!expectedSku||String(mapping.supplier_sku)!==expectedSku||!gameScope)
        return json({success:false,error:"ربط المنتج خارج قائمة باقات الألعاب الثابتة المعتمدة."},503);
      const {data:purchaseAllowed,error:controlError}=await admin.rpc("baran_purchase_control_allows",{
        p_game:gameScope,p_supplier:"homscard",p_product_sku:String(mapping.supplier_sku),
      });
      if(controlError||purchaseAllowed!==true)
        return json({success:false,code:"PURCHASE_CONTROL_BLOCKED",can_create_order:false,
          can_purchase:false,charged:false,order_created:false,
          error:"الشراء متوقف من مركز التحكم أو لم تكتمل مفاتيح الأمان الأربعة."},409);
      const liveResponse=await homscardRequest("/products.php?products_id="+encodeURIComponent(String(mapping.supplier_sku)),"GET");
      const liveRows=Array.isArray(liveResponse.payload?.data)?liveResponse.payload.data:[];
      const live=liveRows.find((item:any)=>String(item?.id??"")===String(mapping.supplier_sku));
      const liveCost=Number(live?.price),mappedCost=Number(mapping.unit_cost);
      const params=Array.isArray(live?.params)?live.params.filter((v:unknown)=>typeof v==="string"&&v.trim()):[];
      const liveIdentity=String(live?.category??"")+" "+String(live?.name??"");
      const liveGameMatches=gameScope==="pubg"?/pubg|ببجي|ببجى/i.test(liveIdentity):
        gameScope==="jawaker"?/jawaker|جواكر/i.test(liveIdentity):
        /free\s*fire|freefire|فري\s*فاير|فريفاير/i.test(liveIdentity);
      if(liveResponse.http_status!==200||liveResponse.payload?.status!=="OK"||!live||live.available!==true||
         live.product_type!=="package"||!liveGameMatches||!Number.isFinite(liveCost)||liveCost<=0||
         Math.abs(liveCost-mappedCost)>0.000001||params.length!==1||!/player\s*id|معرّف اللاعب|ايدي اللاعب/i.test(params[0]))
        return json({success:false,error:"تغيرت هوية اللعبة أو بيانات المنتج أو التكلفة أو التوفر؛ أوقفنا الطلب قبل الخصم."},409);
      const {data:created,error:createError}=await admin.rpc("baran_create_homscard_fixed_order",{
        p_user_id:user.id,p_product_code:productCode,p_player_id:playerId,
        p_payment_currency:currency,p_request_id:requestId,
      });
      if(createError){console.error("HOMSCARD_FIXED_ORDER_CREATE_FAILED",createError.message);return json({success:false,error:createError.message||"تعذر إنشاء الطلب الثابت."},400);}
      const orderId=String(created?.order_id||""),supplierSku=String(created?.supplier_sku||""),
        supplierUuid=String(created?.supplier_order_uuid||"");
      if(supplierSku!==String(mapping.supplier_sku)||!orderId||!supplierUuid)
        return json({success:false,error:"بيانات متابعة الطلب غير مكتملة؛ أوقفنا الإرسال للمراجعة.",order_id:orderId||null},503);
      const result=await homscardDispatchOrder(admin,created,orderId,supplierSku,supplierUuid,1,playerId);
      return json({success:true,order_id:orderId,...result});
    }

    if (body?.action === "homscard_variable_check_order" || body?.action === "homscard_fixed_check_order" || body?.action === "homscard_selected_check_order") {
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
      return json({success:false,code:"LIVE_QUOTE_REQUIRED",error:"تم إيقاف مسار التسعير القديم. استخدم تسعير SKU 865 من الربط الحي."},409);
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