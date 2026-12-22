import { createClient } from "npm:@supabase/supabase-js@2";
import { normalizeHomsCardCatalog } from "../_shared/homscard-catalog-contract.mjs";
import { parseHomsCardRetryAfterSeconds } from "../_shared/homscard-profile-health.mjs";

const ALLOWED_ORIGINS = new Set([
  "https://baran-game.pages.dev",
  "https://eyadooon-cmyk.github.io",
  "https://64f38ad6.baran-game.pages.dev",
  "https://feature-homscard-auto-produc.baran-game.pages.dev",
  "https://feature-homscard-one-minute.baran-game.pages.dev",
  "https://feat-homscard-full-catalog-i.baran-game.pages.dev",
]);
const json = (body: unknown, status = 200, origin = "https://baran-game.pages.dev") =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });

function homscardHmacTimestamp(): string {
  const random = new Uint32Array(1);
  crypto.getRandomValues(random);
  return String(Math.floor(Date.now() / 1000) - (random[0] % 240));
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function signHmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}


async function fetchHomsCardLiveProduct(apiToken: string, hmacSecret: string, productId: string): Promise<Record<string, any>> {
  const path = "/products.php?products_id=" + encodeURIComponent(productId);
  const timestamp = homscardHmacTimestamp();
  const headers: Record<string, string> = { "api-token": apiToken, "Accept": "application/json" };
  if (hmacSecret) {
    headers["X-Timestamp"] = timestamp;
    headers["X-Signature"] = await signHmac(hmacSecret, timestamp + "\nGET\n" + "/reseller" + path + "\n");
  }
  const response = await fetch("https://homscard.com/reseller" + path, {
    method: "GET", headers, signal: AbortSignal.timeout(20000),
  });
  const raw = await response.text();
  let payload: any;
  try { payload = raw ? JSON.parse(raw) : {}; } catch { throw new Error("HOMSCARD_LIVE_PRODUCT_INVALID_JSON"); }
  if (!response.ok || payload?.status !== "OK") {
    throw new Error("HOMSCARD_LIVE_PRODUCT_HTTP_" + response.status + "_" + String(payload?.error?.code ?? "UPSTREAM"));
  }
  const rows = normalizeHomsCardCatalog(payload);
  const matches = rows.filter((row: any) => row.id === productId);
  if (matches.length !== 1) throw new Error("HOMSCARD_LIVE_PRODUCT_EXACT_SKU_MISSING");
  return matches[0].data;
}

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)));
}
function htmlAttr(tag: string, name: string): string {
  const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(['\"])(.*?)\\1", "i"));
  return decodeHtml(match?.[2] ?? "");
}
function extractProductPage(html: string) {
  const title = decodeHtml((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/<[^>]+>/g, " ").trim());
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(m => m[0]);
  const metaValue = (names: string[]) => {
    for (const tag of metas) {
      const key = (htmlAttr(tag, "name") || htmlAttr(tag, "property")).toLowerCase();
      if (names.includes(key)) return htmlAttr(tag, "content");
    }
    return "";
  };
  const description = metaValue(["description", "og:description", "twitter:description"]);
  const canonicalTag = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i)?.[0] ?? "";
  const images: string[] = [];
  const addImage = (value: string) => {
    const raw = decodeHtml(value).trim();
    if (!raw || /^(data:|blob:|javascript:)/i.test(raw)) return;
    try {
      const url = new URL(raw, "https://homscard.com/");
      if (url.protocol === "https:" && /(homscard\.com|amazonaws\.com|cloudfront\.net)$/i.test(url.hostname) && !images.includes(url.href)) images.push(url.href);
    } catch {}
  };
  for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    for (const attr of ["src", "data-src", "data-lazy-src", "data-original", "srcset"]) {
      const value = htmlAttr(tag, attr);
      if (value) addImage(attr === "srcset" ? value.split(",")[0].trim().split(/\s+/)[0] : value);
    }
  }
  for (const tag of metas) {
    const property = (htmlAttr(tag, "property") || htmlAttr(tag, "name")).toLowerCase();
    if (property === "og:image" || property === "twitter:image") addImage(htmlAttr(tag, "content"));
  }
  const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? html;
  const text = decodeHtml(body
    .replace(/<(script|style|noscript|svg|iframe)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6])[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).slice(0, 30000);
  const normalized = text.normalize("NFKC").replace(/\s+/g, " ");
  const upstreamError = /(عذراً،?\s*حدث خطأ في الاتصال|حدث خطأ في الاتصال|connection error|temporarily unavailable|cloudflare.*error)/i.test(normalized);
  const hasProductMarker = /(تفاصيل المنتج|اسم المنتج|نوع العملية|سعر المنتج|للوحدة|الكمية\s*\(|product details)/i.test(normalized);
  const unavailable = /(غير متاح|غير متوفر|نفد المخزون|out of stock|unavailable)/i.test(normalized);
  const available = !unavailable && /(متاح 24\/7|متوفر الآن|متاح الآن|available now|in stock)/i.test(normalized);
  const availability = unavailable ? "unavailable" : available ? "available" : "unknown";
  return {
    title, description, canonical: htmlAttr(canonicalTag, "href"), text, images: images.slice(0, 30),
    availability, extraction_status: upstreamError ? "upstream_error" : hasProductMarker ? "extracted" : "unverified",
    extraction_note: upstreamError ? "صفحة المورد أعادت رسالة خطأ اتصال ضمن محتواها." : hasProductMarker ? null : "لم تظهر علامة مؤكدة على تفاصيل المنتج؛ يلزم التحقق.",
    html_length: html.length
  };
}
Deno.serve(async (req: Request) => {
  let adminClient: any = null;
  let requestedAction = "";
  let profileResponseProcessed = false;
  const originHeader = req.headers.get("Origin") ?? "";
  const origin = ALLOWED_ORIGINS.has(originHeader) ? originHeader : "https://baran-game.pages.dev";
  if (req.method === "OPTIONS") {
    if (originHeader && !ALLOWED_ORIGINS.has(originHeader)) return new Response("Forbidden", { status: 403 });
    return new Response("ok", { headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
    }});
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (originHeader && !ALLOWED_ORIGINS.has(originHeader)) return json({ error: "Origin not allowed" }, 403, origin);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const apiToken = Deno.env.get("HOMSCARD_API_TOKEN");
    const hmacSecret = Deno.env.get("HOMSCARD_HMAC_SECRET") ?? "";
    if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Server configuration incomplete" }, 503, origin);

    const authorization = req.headers.get("Authorization") ?? "";
    const jwt = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!jwt) return json({ error: "Authentication required" }, 401, origin);
    const userClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser(jwt);
    if (authError || !authData.user) return json({ error: "Invalid session" }, 401, origin);

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    adminClient = admin;
    const recordProfileFailure = async (httpStatus: number | null, errorCode: string, retryAfterSeconds = 0) => {
      const { data: supplier, error: supplierError } = await admin.from("suppliers").select("id")
        .eq("name", "HomsCard").maybeSingle();
      if (supplierError || !supplier?.id) {
        console.error("HOMSCARD_PROFILE_FAILURE_LOOKUP_FAILED", supplierError?.message ?? "supplier missing");
        return false;
      }
      const rateLimited = httpStatus === 429;
      const { data, error } = await admin.rpc("baran_supplier_record_health_check", {
        p_supplier_id: supplier.id,
        p_is_healthy: rateLimited,
        p_http_status: httpStatus,
        p_error_message: "HomsCard profile balance read: " + errorCode +
          (retryAfterSeconds > 0 ? "; retry_after_seconds=" + retryAfterSeconds : ""),
      });
      if (error || (data as { success?: boolean } | null)?.success !== true) {
        console.error("HOMSCARD_PROFILE_FAILURE_AUDIT_FAILED", error?.message ?? "health event not persisted");
        return false;
      }
      return true;
    };
    const { data: isAdmin, error: adminError } = await admin.rpc("admin_is_user", { p_user_id: authData.user.id });
    if (adminError || isAdmin !== true) return json({ error: "Administrator access required" }, 403, origin);
    let body: any;
    try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
    const action = body?.action;
    requestedAction = String(action ?? "");
    if (action === "import_registry_list") {
      const { data: supplier, error: supplierError } = await admin.from("suppliers")
        .select("id").eq("name", "HomsCard").maybeSingle();
      if (supplierError || !supplier?.id) return json({ success:false,error:"تعذر تحديد مورد HomsCard." },500,origin);
      const { data: registry, error: registryError } = await admin.from("baran_homscard_import_registry")
        .select("supplier_sku,product_id,source_name,source_category,source_type,classification_status,supplier_available,supplier_availability,pricing_ready,delivery_ready,input_ready,admin_enabled,admin_stopped,sale_enabled,source_params,source_qty_values,last_imported_at,updated_at")
        .eq("supplier_id",supplier.id).order("supplier_sku").limit(2000);
      if (registryError) {
        console.error("HOMSCARD_IMPORT_REGISTRY_READ_FAILED",registryError.message);
        return json({success:false,error:"سجل الاستيراد غير متاح بعد؛ تأكد من اعتماد migration المرشح."},503,origin);
      }
      const ids=[...new Set((registry??[]).map((row:any)=>row.product_id).filter(Boolean))];
      const skus=[...new Set((registry??[]).map((row:any)=>row.supplier_sku).filter(Boolean))];
      const [productsResult, mappingsResult, cacheResult]=await Promise.all([
        ids.length?admin.from("products").select("id,product_code,name,category,is_active,catalog_visible,price_usd,price_syp,markup_percent").in("id",ids):Promise.resolve({data:[],error:null}),
        skus.length?admin.from("supplier_products").select("product_id,supplier_sku,unit_cost,currency,is_preferred,input_schema").eq("supplier_id",supplier.id).in("supplier_sku",skus):Promise.resolve({data:[],error:null}),
        skus.length?admin.from("baran_homscard_catalog_cache").select("product_id,product_name,product_data,last_seen_at,is_present").in("product_id",skus):Promise.resolve({data:[],error:null})
      ]);
      if(productsResult.error||mappingsResult.error||cacheResult.error)return json({success:false,error:"تعذر إكمال بيانات سجل الاستيراد."},500,origin);
      const productById=new Map((productsResult.data??[]).map((row:any)=>[row.id,row]));
      const mappingBySku=new Map((mappingsResult.data??[]).map((row:any)=>[row.supplier_sku,row]));
      const cacheBySku=new Map((cacheResult.data??[]).map((row:any)=>[row.product_id,row]));
      const rows=(registry??[]).map((row:any)=>{
        const product=productById.get(row.product_id)??{};
        const mapping=mappingBySku.get(row.supplier_sku)??{};
        const cached=cacheBySku.get(row.supplier_sku)??{};
        const source=cached.product_data??{};
        return {...row,name:row.source_name??cached.product_name??source.name??product.name??("HomsCard SKU "+row.supplier_sku),
          local_category:product.category??null,product_code:product.product_code??null,
          unit_cost:mapping.unit_cost??null,currency:mapping.currency??null,
          input_schema:mapping.input_schema??[],local_active:product.is_active===true,
          catalog_visible:product.catalog_visible===true,cache_present:cached.is_present===true,
          cache_last_seen_at:cached.last_seen_at??null,source_price:source.price??null};
      });
      return json({success:true,action,count:rows.length,data:rows,
        summary:{available:rows.filter((r:any)=>r.supplier_availability==="available").length,
          unavailable:rows.filter((r:any)=>r.supplier_availability==="unavailable").length,
          unknown:rows.filter((r:any)=>r.supplier_availability==="unknown").length,
          unclassified:rows.filter((r:any)=>r.classification_status==="unclassified").length,
          admin_stopped:rows.filter((r:any)=>r.admin_stopped===true).length,
          sale_enabled:rows.filter((r:any)=>r.sale_enabled===true).length}},200,origin);
    }
    if (action === "import_registry_set_stop") {
      const sku=String(body.supplier_sku??"").trim();
      if(!/^\d{1,10}$/.test(sku)||typeof body.stopped!=="boolean")return json({success:false,error:"بيانات إيقاف المنتج غير صالحة."},400,origin);
      const {data:supplier,error:supplierError}=await admin.from("suppliers").select("id").eq("name","HomsCard").maybeSingle();
      if(supplierError||!supplier?.id)return json({success:false,error:"تعذر تحديد مورد HomsCard."},500,origin);
      const {data:result,error}=await admin.rpc("baran_homscard_set_import_admin_state",{
        p_supplier_id:supplier.id,p_supplier_sku:sku,p_stopped:body.stopped
      });
      if(error){console.error("HOMSCARD_IMPORT_ADMIN_STATE_FAILED",error.message);return json({success:false,error:"تعذر حفظ حالة المنتج الإدارية."},409,origin);}
      return json({success:true,action,result,
        note:"تم تغيير الإيقاف الإداري فقط؛ لم يتم تفعيل البيع أو تعديل السعر أو مسار الشحن."},200,origin);
    }
    if (action === "monitor_snapshot") {
      const { data: snapshot, error: snapshotError } = await admin.rpc("baran_homscard_admin_monitor_snapshot");
      if (snapshotError || !snapshot || snapshot.success !== true) {
        console.error("HOMSCARD_ADMIN_MONITOR_SNAPSHOT_FAILED", snapshotError?.message ?? snapshot?.error ?? "invalid snapshot");
        return json({ success: false, provider: "HomsCard", action,
          error: "تعذر قراءة حالة المورد المحفوظة من قاعدة البيانات." }, 503, origin);
      }
      return json({ success: true, provider: "HomsCard", action, data: snapshot }, 200, origin);
    }
    if (action === "save_audit_batch") {
      const runId = String(body.run_id ?? "");
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (!/^[0-9a-f-]{36}$/i.test(runId) || !rows.length || rows.length > 50) return json({ error: "Invalid audit batch" }, 400, origin);
      const { data: existingRun, error: existingRunError } = await admin.from("baran_homscard_audit_runs").select("created_by").eq("run_id", runId).maybeSingle();
      if (existingRunError) return json({ error: "تعذر التحقق من ملكية سجل التدقيق." }, 500, origin);
      if (existingRun && existingRun.created_by !== authData.user.id) return json({ error: "سجل التدقيق لا يخص هذا المدير." }, 403, origin);
      const now = new Date().toISOString();
      const { error: runError } = await admin.from("baran_homscard_audit_runs").upsert({run_id:runId,created_by:authData.user.id,catalog_count:Number.isInteger(body.catalog_count)?Math.max(0,Math.min(body.catalog_count,10000)):rows.length,updated_at:now},{onConflict:"run_id"});
      if (runError) { console.error("HOMSCARD_AUDIT_RUN_SAVE_FAILED",runError.message); return json({error:"تعذر حفظ سجل التدقيق في قاعدة البيانات."},500,origin); }
      const records = [];
      for (const row of rows) {
        const id=String(row?.product_id??"");
        if (!/^\d{1,10}$/.test(id) || !row?.product_data || typeof row.product_data!=="object") return json({error:"Invalid product record in audit batch"},400,origin);
        const pageStatus=["not_checked","success","failed"].includes(row.page_status)?row.page_status:"not_checked";
        records.push({run_id:runId,product_id:id,product_name:String(row.product_name??"").slice(0,500),product_data:row.product_data,page_data:row.page_data&&typeof row.page_data==="object"?row.page_data:{},page_status:pageStatus,page_error:String(row.page_error??"").slice(0,500)||null,audit_data:row.audit_data&&typeof row.audit_data==="object"?row.audit_data:{},updated_at:now});
      }
      const {error:itemError}=await admin.from("baran_homscard_audit_items").upsert(records,{onConflict:"run_id,product_id"});
      if(itemError){console.error("HOMSCARD_AUDIT_ITEMS_SAVE_FAILED",itemError.message);return json({error:"تعذر حفظ تفاصيل منتجات التدقيق."},500,origin);}
      return json({success:true,action,run_id:runId,saved:records.length,saved_at:now},200,origin);
    }
    if (action === "get_latest_audit") {
      // Return the newest catalog snapshot, but retain the newest successfully
      // extracted page for each product across recent audit runs. A transient
      // supplier error must never erase previously verified page details.
      const {data:runs,error:runError}=await admin.from("baran_homscard_audit_runs")
        .select("run_id,catalog_count,created_at,updated_at")
        .eq("created_by",authData.user.id).order("updated_at",{ascending:false}).limit(50);
      if(runError)return json({error:"تعذر قراءة سجل التدقيق المحفوظ."},500,origin);
      if(!runs?.length)return json({success:true,action,run:null,data:[]},200,origin);
      const run=runs[0],runIds=runs.map((item: {run_id:string})=>item.run_id);
      const {data:items,error:itemsError}=await admin.from("baran_homscard_audit_items")
        .select("run_id,product_id,product_name,product_data,page_data,page_status,page_error,audit_data,updated_at")
        .in("run_id",runIds).order("updated_at",{ascending:false});
      if(itemsError)return json({error:"تعذر قراءة تفاصيل التدقيق المحفوظ."},500,origin);
      const latestByProduct=new Map<string,Record<string,unknown>>();
      const bestPageByProduct=new Map<string,Record<string,unknown>>();
      for(const item of items??[]){
        const id=String(item.product_id);
        if(!latestByProduct.has(id))latestByProduct.set(id,item);
        const extracted=item.page_data?.extraction_status==="extracted"&&item.page_status==="success";
        if(extracted&&!bestPageByProduct.has(id))bestPageByProduct.set(id,item);
      }
      const merged=[...latestByProduct.entries()].map(([id,latest])=>{
        const best=bestPageByProduct.get(id);
        return best?{...latest,page_data:best.page_data,page_status:"success",page_error:null,successful_page_run_id:best.run_id,page_product_data:best.product_data,page_updated_at:best.updated_at}:latest;
      }).sort((a,b)=>String(a.product_id).localeCompare(String(b.product_id),undefined,{numeric:true}));
      return json({success:true,action,run,count:merged.length,data:merged},200,origin);
    }
    if (action === "supplier_monitor") {
      const { data: monitor, error: monitorError } = await admin.rpc("baran_homscard_admin_monitor_snapshot");
      if (monitorError || !monitor?.success) {
        console.error("HOMSCARD_ADMIN_MONITOR_READ_FAILED", monitorError?.message ?? "missing monitor data");
        return json({ success: false, error: "تعذر تحميل سجل حساب المورد." }, 500, origin);
      }
      return json({ ...monitor, action }, 200, origin);
    }
    if (action === "catalog_snapshot") {
      const offset = Number.isInteger(body.offset) ? Math.max(0, Math.min(body.offset, 10000)) : 0;
      const limit = Number.isInteger(body.limit) ? Math.max(1, Math.min(body.limit, 100)) : 50;
      const rawSearch = String(body.search ?? "").trim().slice(0, 80);
      const search = rawSearch.replace(/[%_\\,()]/g, " ").replace(/[^0-9A-Za-z\u0600-\u06FF .-]/g, "").trim();
      const category = String(body.category ?? "").trim().slice(0, 100);
      const availability = ["yes", "no", "unknown"].includes(body.availability) ? body.availability : "";
      let query = admin.from("baran_homscard_catalog_cache")
        .select("product_id,product_name,product_data,last_seen_at", { count: "exact" })
        .eq("is_present", true)
        .order("product_name", { ascending: true })
        .range(offset, offset + limit - 1);
      if (search) query = query.or("product_name.ilike.%" + search + "%,product_id.ilike.%" + search + "%");
      if (category) query = query.eq("product_data->>category", category);
      if (availability === "yes") query = query.eq("product_data->>available", "true");
      if (availability === "no") query = query.eq("product_data->>available", "false");
      if (availability === "unknown") query = query.is("product_data->>available", null);
      const [{ data: products, error: productsError, count }, { data: categoryRows, error: categoryError }] = await Promise.all([
        query,
        admin.from("baran_homscard_catalog_cache").select("product_data").eq("is_present", true).limit(1000),
      ]);
      if (productsError || categoryError) return json({ success: false, error: "تعذر قراءة الكتالوج المحفوظ." }, 500, origin);
      const categories = [...new Set((categoryRows ?? []).map((r: any) => String(r.product_data?.category ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));
      const productIds = (products ?? []).map((row: any) => String(row.product_id));
      const { data: purchaseControls, error: controlsError } = productIds.length
        ? await admin.rpc("baran_homscard_purchase_control_status", { p_product_skus: productIds })
        : { data: {}, error: null };
      if (controlsError) return json({ success: false, error: "تعذر تحميل حالات تفعيل وإيقاف الشراء للكتالوج." }, 503, origin);
      const data = (products ?? []).map((row: any) => {
        const control = purchaseControls?.[String(row.product_id)] ?? {};
        return { ...row, purchase_control_enabled: control.enabled === true, purchase_allowed: control.purchase_allowed === true };
      });
      return json({
        success: true, action, data, count: count ?? 0, offset, limit, categories,
        note: "Admin-only supplier catalog with per-SKU purchase controls. No supplier order or wallet action."
      }, 200, origin);
    }
    if (action === "set_product_purchase") {
      const productId = String(body.product_id ?? "").trim();
      const enabled = body.enabled === true;
      if (!/^[0-9]{1,10}$/.test(productId)) return json({ success: false, error: "معرّف منتج المورد غير صالح." }, 400, origin);
      if (enabled) return json({ success: false, error: "تفعيل المنتج يمر عبر الفحص والتجهيز التلقائي أولاً." }, 409, origin);
      const { data: supplier, error: supplierError } = await admin.from("suppliers")
        .select("id").eq("name", "HomsCard").eq("is_active", true).maybeSingle();
      if (supplierError || !supplier?.id) return json({ success: false, error: "تعذر التحقق من مورد HomsCard النشط." }, 503, origin);
      const { data: cached, error: cacheError } = await admin.from("baran_homscard_catalog_cache")
        .select("product_id").eq("product_id", productId).maybeSingle();
      if (cacheError || !cached) return json({ success: false, error: "المنتج غير معروف في سجل كتالوج HomsCard." }, 404, origin);
      const { error: controlError } = await admin.rpc("baran_set_purchase_control", {
        p_scope: "product", p_scope_key: productId, p_enabled: false,
        p_reason: "إيقاف شراء منتج HomsCard من لوحة التحكم الذكية",
        p_actor_id: authData.user.id
      });
      if (controlError) return json({ success: false, error: "تعذر حفظ إيقاف الشراء؛ لم نغيّر ظهور المنتج." }, 503, origin);
      const { data: mappings, error: mappingError } = await admin.from("supplier_products")
        .select("product_id").eq("supplier_id", supplier.id).eq("supplier_sku", productId);
      if (mappingError) return json({ success: false, error: "تم إيقاف مفتاح الشراء، لكن تعذر تحديث ظهور المنتج؛ أعد تحميل الكتالوج." }, 503, origin);
      const localIds = [...new Set((mappings ?? []).map((row: any) => row.product_id).filter(Boolean))];
      if (localIds.length) {
        const { error: hideError } = await admin.from("products").update({ catalog_visible: false }).in("id", localIds);
        if (hideError) return json({ success: false, error: "تم إيقاف الشراء، لكن تعذر إخفاء المنتج من واجهة المتجر." }, 503, origin);
      }
      return json({ success: true, action, product_id: productId, enabled: false,
        hidden_from_store: true, order_created: false, supplier_order_sent: false, wallet_charged: false }, 200, origin);
    }
    if (action === "quick_intake") {
      const productId = String(body.product_id ?? "").trim();
      if (!/^\d{1,10}$/.test(productId)) return json({ success: false, error: "معرّف المنتج غير صالح." }, 400, origin);

      const { data: cached, error: cacheError } = await admin.from("baran_homscard_catalog_cache")
        .select("product_id,product_name,product_data,last_seen_at,is_present")
        .eq("product_id", productId).eq("is_present", true).maybeSingle();
      if (cacheError || !cached) return json({ success: false, error: "المنتج غير موجود في آخر نسخة ناجحة من كتالوج حمص كارد." }, 404, origin);

      let d = cached.product_data ?? {};
      if (!apiToken) return json({ success: false, error: "HOMSCARD_API_TOKEN غير مضبوط؛ لم نعتمد بيانات الكاش كسعر مباشر." }, 503, origin);
      try {
        d = await fetchHomsCardLiveProduct(apiToken, hmacSecret, productId);
      } catch (error) {
        console.error("HOMSCARD_QUICK_INTAKE_LIVE_PRODUCT_FAILED", error instanceof Error ? error.message : "unknown");
        return json({ success: false, error: "تعذر جلب بيانات SKU وسعره مباشرة من HomsCard؛ بقي الشراء متوقفاً." }, 502, origin);
      }
      const exclusionText = [d.category, d.name, cached.product_name, d.description].map((value: unknown) => String(value ?? "")).join(" ").toLowerCase().normalize("NFKC");
      if (/(بيع حسابات|حسابات ألعاب|\baccounts?\b|\baccount\b|domains?|دومينات|اكواد|أكواد|كود|\bcodes?\b|\bpin\b|\bserial\b|\bkey\b|voucher|gift\s*cards?|gift.?cards?|بطاقات هدايا|بطاقات فيزا|بطاقات شحن|\bpsn\b|\bitunes\b|ايتونز|\bsteam\b|\bxbox\b|nintendo|razer gold)/i.test(exclusionText)) {
        return json({ success: false, error: "هذا المنتج يعتمد على أكواد أو تسليم حساب/بطاقة، وهو مستبعد من BARAN GAME. نركز على الشحن المباشر فقط." }, 409, origin);
      }
      const identity = { id: productId, name: d.name ?? cached.product_name, category: d.category ?? null,
        product_type: d.product_type ?? null, qty_values: d.qty_values ?? null, params: d.params ?? [],
        description: d.description ?? null };
      const identityFingerprint = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(identity)));
      const fingerprint = Array.from(new Uint8Array(identityFingerprint), b => b.toString(16).padStart(2, "0")).join("");
      const { data: previousRows, error: previousError } = await admin.from("baran_homscard_audit_items")
        .select("product_name,product_data,page_data,page_status,audit_data,updated_at")
        .eq("product_id", productId).order("updated_at", { ascending: false }).limit(20);
      if (previousError) return json({ success: false, error: "تعذر قراءة نتيجة الفحص السابق." }, 500, origin);
      const previous = (previousRows ?? []).find((row: any) => {
        // Reuse verified page metadata while the supplier product identity is unchanged.
        // Live API availability and price are checked separately on every intake attempt.
        if (row.page_status !== "success" || row.page_data?.extraction_status !== "extracted"
          || row.page_data?.availability === "unavailable") return false;
        if (row.audit_data?.quick_intake?.identity_fingerprint === fingerprint) return true;
        const old = row.product_data ?? {};
        const oldIdentity = { id: productId, name: old.name ?? row.product_name, category: old.category ?? null,
          product_type: old.product_type ?? null, qty_values: old.qty_values ?? null, params: old.params ?? [],
          description: old.description ?? null };
        return JSON.stringify(oldIdentity) === JSON.stringify(identity);
      });
      let pageData = previous?.page_data ?? null;
      let pageStatus: "success" | "failed" = previous ? "success" : "failed";
      let pageError: string | null = null;
      let pageReused = Boolean(previous);
      if (!previous) {
        try {
          const pageResponse = await fetch("https://homscard.com/product.php?id=" + encodeURIComponent(productId), {
            headers: { "Accept": "text/html", "User-Agent": "Mozilla/5.0 (compatible; BaranProductIntake/1.0)" },
            signal: AbortSignal.timeout(12000),
          });
          if (!pageResponse.ok) throw new Error("HTTP " + pageResponse.status);
          const html = await pageResponse.text();
          if (!html || html.length > 2_000_000) throw new Error("استجابة صفحة المنتج فارغة أو أكبر من الحد الآمن.");
          pageData = { ...extractProductPage(html), page_checked_at: new Date().toISOString() };
          if (pageData.extraction_status === "extracted") pageStatus = "success";
          else { pageStatus = "failed"; pageError = pageData.extraction_note || "لم يتم التحقق من تفاصيل صفحة المنتج."; }
        } catch (error) {
          pageStatus = "failed";
          pageError = error instanceof Error ? error.message : "تعذر جلب صفحة المنتج.";
          pageData = { extraction_status: "upstream_error", extraction_note: pageError, images: [] };
        }
      }

      const productType = String(d.product_type ?? "").toLowerCase();
      const qty = d.qty_values && typeof d.qty_values === "object" ? d.qty_values : {};
      const validBounds = Number.isFinite(Number(qty.min)) && Number.isFinite(Number(qty.max))
        && Number(qty.min) > 0 && Number(qty.max) >= Number(qty.min);
      const classification = productType === "package"
        ? { kind: "fixed_package", label: "باقة ثابتة", confidence: "high" }
        : productType === "quantity" && validBounds
          ? { kind: "variable_quantity", label: "كمية متغيرة", confidence: "high" }
          : productType === "quantity"
            ? { kind: "variable_quantity_incomplete", label: "كمية متغيرة بحدود ناقصة", confidence: "low" }
            : { kind: "unresolved", label: "نوع غير محسوم", confidence: "low" };

      const checks: Array<{ key: string; ok: boolean; message: string }> = [];
      const lastSeenMs = Date.parse(String(cached.last_seen_at ?? ""));
      const cacheAgeMs = Date.now() - lastSeenMs;
      const cacheFresh = Number.isFinite(lastSeenMs) && cacheAgeMs >= 0 && cacheAgeMs <= 45 * 60 * 1000;
      checks.push({ key: "catalog_freshness", ok: cacheFresh, message: cacheFresh ? "بيانات المورد محدثة خلال آخر 45 دقيقة" : "نسخة الكتالوج أقدم من 45 دقيقة؛ انتظر المزامنة الناجحة التالية" });
      checks.push({ key: "available", ok: d.available === true, message: d.available === true ? "المنتج متاح حسب API" : "التوفر غير مؤكد أو المنتج غير متاح" });
      const supplierPrice = Number(d.price);
      checks.push({ key: "supplier_price", ok: Number.isFinite(supplierPrice) && supplierPrice > 0, message: Number.isFinite(supplierPrice) && supplierPrice > 0 ? "سعر المورد موجب" : "سعر المورد صفر أو غير صالح" });
      checks.push({ key: "classification", ok: classification.confidence === "high", message: classification.label });
      checks.push({ key: "product_page", ok: pageStatus === "success", message: pageStatus === "success" ? (pageReused ? "تفاصيل الصفحة موثقة ومحفوظة؛ لم نعد جلبها" : "تم التحقق من تفاصيل صفحة المنتج") : (pageError || "صفحة المنتج تحتاج مراجعة") });
      const pageAvailabilityOk = pageData?.availability !== "unavailable";
      checks.push({ key: "page_availability", ok: pageAvailabilityOk, message: pageAvailabilityOk ? "صفحة المورد لا تعرض حالة نفاد أو عدم توفر" : "صفحة المورد تعرض أن المنتج غير متاح؛ أوقف الاعتماد" });
      const supplierParams = Array.isArray(d.params) ? d.params.filter((value: unknown) => typeof value === "string" && value.trim()) : [];
      const singlePlayerField = supplierParams.length === 1 && /player\s*id|معرف اللاعب|ايدي اللاعب/i.test(supplierParams[0]);
      checks.push({ key: "input_contract", ok: singlePlayerField, message: singlePlayerField ? "يوجد حقل Player ID واحد مدعوم للشحن المباشر" : "المنتج بلا حقل إدخال أو يحتاج حقولاً متعددة/نوعاً غير مدعوم؛ لا نعتمد أكواد التسليم" });
      const pageText = String(pageData?.text ?? "");
      const automatedTopupPage = !/(كود جاهز|رمز شحن جاهز|قسيمة تسليم|تنفيذ يدوي|معالجة يدوية|manual\s+(?:delivery|fulfillment)|redeem(?:able)?\s+code)/i.test(pageText);
      checks.push({ key: "delivery_method", ok: automatedTopupPage, message: automatedTopupPage ? "لم تظهر مؤشرات تسليم كود أو تنفيذ يدوي" : "صفحة المورد تشير إلى كود/تسليم أو تنفيذ يدوي؛ المنتج مستبعد" });

      const { data: supplier, error: supplierError } = await admin.from("suppliers").select("id").eq("name", "HomsCard").maybeSingle();
      if (supplierError) return json({ success: false, error: "تعذر التحقق من مورد HomsCard." }, 500, origin);
      let mapping: any = null, localProduct: any = null;
      if (supplier?.id) {
        const { data: mappings, error: mappingError } = await admin.from("supplier_products")
          .select("id,product_id,supplier_sku,unit_cost,currency,is_preferred")
          .eq("supplier_id", supplier.id).eq("supplier_sku", productId).limit(5);
        if (mappingError) return json({ success: false, error: "تعذر التحقق من ربط SKU بالمنتج المحلي." }, 500, origin);
        mapping = (mappings ?? []).find((row: any) => row.is_preferred === true) ?? (mappings ?? [])[0] ?? null;
        if (mapping?.product_id) {
          const { data: local, error: localError } = await admin.from("products")
            .select("id,name,price_usd,is_active").eq("id", mapping.product_id).maybeSingle();
          if (localError) return json({ success: false, error: "تعذر التحقق من المنتج المحلي المرتبط." }, 500, origin);
          localProduct = local;
        }
      }
      const mappingOk = Boolean(mapping && mapping.is_preferred === true && String(mapping.currency).toUpperCase() === "USD"
        && Number.isFinite(Number(mapping.unit_cost)) && Number(mapping.unit_cost) > 0
        && localProduct && localProduct.is_active === true && Number(localProduct.price_usd) > 0);
      checks.push({ key: "mapping", ok: mappingOk, message: mappingOk ? "SKU مرتبط بمنتج محلي نشط وتكلفة USD موجبة" : "لا يوجد ربط مفضل مكتمل بتكلفة USD ومنتج محلي نشط" });

      const blockers = checks.filter(check => !check.ok).map(check => check.message);
      const result = {
        status: blockers.length ? "needs_review" : "ready_for_manual_approval",
        status_label: blockers.length ? "يحتاج مراجعة" : "جاهز للاعتماد اليدوي",
        product_id: productId, product_name: String(d.name ?? cached.product_name ?? ""),
        classification, checks, blockers, page_reused: pageReused,
        checked_at: new Date().toISOString(), catalog_last_seen_at: cached.last_seen_at ?? null,
        safety: { purchase_enabled: false, order_created: false, supplier_order_sent: false, wallet_charged: false }
      };
      const runId = crypto.randomUUID();
      const now = new Date().toISOString();
      const { error: runError } = await admin.from("baran_homscard_audit_runs")
        .upsert({ run_id: runId, created_by: authData.user.id, catalog_count: 1, updated_at: now }, { onConflict: "run_id" });
      if (runError) return json({ success: false, error: "تعذر حفظ سجل اعتماد المنتج." }, 500, origin);
      const { error: saveError } = await admin.from("baran_homscard_audit_items").upsert({
        run_id: runId, product_id: productId, product_name: result.product_name, product_data: d,
        page_data: pageData ?? {}, page_status: pageStatus, page_error: pageError,
        audit_data: { quick_intake: { ...result, identity_fingerprint: fingerprint } }, updated_at: now
      }, { onConflict: "run_id,product_id" });
      if (saveError) return json({ success: false, error: "تعذر حفظ نتيجة فحص المنتج." }, 500, origin);
      return json({ success: true, action, result, audit_run_id: runId,
        note: "Read-only intake assessment. No product mapping, purchase control, order, supplier dispatch, or wallet balance was changed." }, 200, origin);
    }
    if (action === "prepare_link") {
      const productId = String(body.product_id ?? "").trim();
      if (!/^\d{1,10}$/.test(productId)) return json({ success: false, error: "معرّف المنتج غير صالح." }, 400, origin);
      const { data: cached, error: cacheError } = await admin.from("baran_homscard_catalog_cache")
        .select("product_id,product_name,product_data,last_seen_at,is_present")
        .eq("product_id", productId).eq("is_present", true).maybeSingle();
      if (cacheError || !cached) return json({ success: false, error: "المنتج غير موجود في آخر نسخة ناجحة من الكتالوج." }, 404, origin);
      let d = cached.product_data ?? {};
      const { data: audits, error: auditError } = await admin.from("baran_homscard_audit_items")
        .select("product_data,page_data,audit_data,updated_at")
        .eq("product_id", productId).order("updated_at", { ascending: false }).limit(10);
      if (auditError) return json({ success: false, error: "تعذر التحقق من نتيجة الفحص الإداري." }, 500, origin);
      const nowMs = Date.now();
      let verified: any = null;
      for (const row of audits ?? []) {
        const source = row.product_data ?? {};
        const sourceIdentity = { id: productId, name: source.name ?? row.product_name ?? cached.product_name,
          category: source.category ?? null, product_type: source.product_type ?? null,
          qty_values: source.qty_values ?? null, params: source.params ?? [], description: source.description ?? null };
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(sourceIdentity)));
        const sourceFingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
        const q = row.audit_data?.quick_intake;
        const checkedAt = Date.parse(String(q?.checked_at ?? ""));
        const age = nowMs - checkedAt;
        const checks = Array.isArray(q?.checks) ? q.checks : [];
        const requiredCheckKeys = ["catalog_freshness","available","supplier_price","classification","product_page","page_availability","input_contract","delivery_method"];
        const hasRequiredChecks = requiredCheckKeys.every((key) => checks.some((check: any) => check.key === key));
        const valid = q?.identity_fingerprint === sourceFingerprint && Number.isFinite(checkedAt)
          && age >= 0 && age <= 45 * 60 * 1000 && hasRequiredChecks
          && checks.every((check: any) => check.key === "mapping" || check.ok === true)
          && row.page_data?.extraction_status === "extracted" && row.page_data?.availability !== "unavailable";
        if (valid) { verified = row; break; }
      }
      if (!verified) return json({ success: false, error: "يجب تشغيل الفحص السريع أولاً، وأن تنجح كل الفحوصات عدا الربط فقط. أعد الفحص ثم حاول." }, 409, origin);
      // Use the exact source payload captured by quick_intake from the live reseller API.
      d = verified.product_data ?? d;
      const supplierPrice = Number(d.price);
      if (!Number.isFinite(supplierPrice) || supplierPrice <= 0 || d.available !== true) {
        return json({ success: false, error: "سعر المورد أو التوفر غير صالح؛ لم ننشئ أي سجل." }, 409, origin);
      }
      const rawCategory = [d.category, d.name, d.description, verified.page_data?.text].map((value: unknown) => String(value ?? ""))
        .join(" ").trim().toLowerCase().normalize("NFKC");
      // BARAN sells direct top-ups only: exclude code/voucher/card/account/domain delivery.
      if (/(بيع حسابات|حسابات ألعاب|\baccounts?\b|domains?|دومينات|اكواد|أكواد|كود|\bcodes?\b|\bpin\b|\bserial\b|\bkey\b|voucher|gift\s*cards?|gift.?cards?|بطاقات هدايا|بطاقات فيزا|بطاقات شحن|\bpsn\b|\bitunes\b|ايتونز|\bsteam\b|\bxbox\b|nintendo|razer gold|كود جاهز|رمز شحن جاهز|قسيمة تسليم|تنفيذ يدوي|معالجة يدوية|manual\s+(?:delivery|fulfillment)|redeem(?:able)?\s+code)/i.test(rawCategory)) {
        return json({ success: false, error: "هذا المنتج يعتمد على أكواد أو تسليم حساب/بطاقة، وهو مستبعد من BARAN GAME. نركز على الشحن المباشر فقط." }, 409, origin);
      }
      const allowedLocalCategories = new Set(["game","app","wallet","telecom"]);
      const requestedCategory = String(body.local_category ?? "").trim();
      if (requestedCategory && !allowedLocalCategories.has(requestedCategory)) {
        return json({ success: false, error: "التصنيف المحلي المختار غير مسموح." }, 400, origin);
      }
      let category = requestedCategory;
      if (!category && /(لعبة|ألعاب|العاب|game|gaming|فري\s*فاير|ببجي|جواكر|يلا\s*لودو|لودو|بلياردو|8\s*ball|pool|clash\s*of\s*clans|كلاش|انتقام السلاطين|النجاة في السقيع|delta\s*force|ديلتا|mobile legends|روبلكس|roblox)/i.test(rawCategory)) category = "game";
      else if (!category && /(بطاقات هدايا|بطاقات فيزا|ايتونز|itunes|psn|ستيم|steam|شي\s*ان|shein|gift\s*card)/i.test(rawCategory)) category = "gift_card";
      else if (!category && /(اشتراك|subscription|netflix|iptv|شاهد|watch|شاهد\s*vip)/i.test(rawCategory)) category = "subscription";
      else if (!category && /(تطبيق|app|application|livu|meyo|sugo|tumile|imo|ddlive|look|yalla\s*live|mixu|شامنا|نجوم\s*تيلجرام|telegram\s*stars)/i.test(rawCategory)) category = "app";
      else if (!category && /(ذكاء|اصطناعي|\bai\b)/i.test(rawCategory)) category = "ai";
      else if (!category && /(vpn|شبكة افتراضية)/i.test(rawCategory)) category = "vpn";
      else if (!category && /(سيرياتيل|syriatel|mtn|ام\s*تي\s*ان|telecom|اتصالات|رصيد\s*(?:هاتف|موبايل|خلوي)|mobile\s*credit|cellular)/i.test(rawCategory)) category = "telecom";
      else if (!category && /(محفظة|محافظ|wallet)/i.test(rawCategory)) category = "wallet";
      if (!category) return json({ success: false, error: "لم يمكن تحديد قسم المنتج تلقائياً من بيانات HomsCard؛ بقي الشراء متوقفاً ولم ننشئ ربطاً." }, 409, origin);
      if (!new Set(["game","app","wallet","telecom"]).has(category)) {
        return json({ success: false, code: "HOMSCARD_CATEGORY_EXCLUDED",
          error: "هذا القسم مستبعد من الإدخال الآلي؛ لم ننشئ ربطاً ولم نفعّل المنتج." }, 409, origin);
      }

      const { data: supplier, error: supplierError } = await admin.from("suppliers")
        .select("id,is_active").eq("name", "HomsCard").maybeSingle();
      if (supplierError || !supplier?.id || supplier.is_active !== true) return json({ success: false, error: "مورد HomsCard غير موجود أو غير نشط." }, 409, origin);
      const { data: existingMappings, error: mappingError } = await admin.from("supplier_products")
        .select("id,product_id,supplier_sku,is_preferred,unit_cost,currency,input_schema")
        .eq("supplier_id", supplier.id).eq("supplier_sku", productId).limit(10);
      if (mappingError) return json({ success: false, error: "تعذر فحص روابط SKU الحالية." }, 500, origin);
      if ((existingMappings ?? []).length) {
        const ids = [...new Set((existingMappings ?? []).map((m: any) => m.product_id))];
        const { data: linkedProducts, error: linkedError } = await admin.from("products")
          .select("id,product_code,name,category,price_usd,price_syp,markup_percent,is_active,catalog_visible,catalog_group").in("id", ids);
        if (linkedError) return json({ success: false, error: "تعذر قراءة المنتج المحلي المرتبط." }, 500, origin);
        const linkedProduct = (linkedProducts ?? []).find((p: any) => p.id === existingMappings[0]?.product_id);
        // Supplier identity is authoritative for telecom: repair legacy local products
        // incorrectly classified as games when the current supplier category/name says Syriatel or MTN.
        const supplierTelecomIdentity = /(سيرياتيل|syriatel|mtn|ام\s*تي\s*ان|telecom|اتصالات|رصيد\s*(?:هاتف|موبايل|خلوي)|mobile\s*credit|cellular)/i.test(rawCategory);
        if (supplierTelecomIdentity) category = "telecom";
        // A single USD mapping with a matching local product is repairable even when
        // the importer left it non-preferred, inactive, hidden, or without a sale price.
        // The live reseller API price and verified Player ID contract below become authoritative.
        const linkedCategoryMatches = linkedProduct && (linkedProduct.category === category ||
          (supplierTelecomIdentity && linkedProduct.category === "game"));
        const valid = (existingMappings ?? []).length === 1
          && String(existingMappings[0].currency).toUpperCase() === "USD"
          && linkedCategoryMatches;
        const params = Array.isArray(d.params) ? d.params.filter((value: unknown) => typeof value === "string" && value.trim()).slice(0, 12) : [];
        // Build the checkout schema from the supplier's current API contract, not from
        // a possibly empty/stale local mapping left by an older importer.
        const usedNames = new Set<string>();
        const inputSchema = params.map((value: unknown, index: number) => {
          const label = String(value).trim().slice(0, 80) || ("حقل " + (index + 1));
          let name = /player\s*id|معرف اللاعب|ايدي اللاعب/i.test(label) ? "player_id" : "field_" + (index + 1);
          if (usedNames.has(name)) name = name + "_" + (index + 1);
          usedNames.add(name);
          return { name, type: "text", label, required: true, min_length: 2, max_length: 100 };
        });
        const inputSchemaReady = inputSchema.length === 1 && inputSchema[0]?.required === true
          && inputSchema[0]?.name === "player_id";
        const productType = String(d.product_type ?? "").toLowerCase();
        const canAutoApprove = valid && inputSchemaReady && ["package","quantity"].includes(productType)
          && params.length === 1
          && /player\s*id|معرف اللاعب|ايدي اللاعب/i.test(params[0])
          && /player\s*id|معرف اللاعب|ايدي اللاعب/i.test(String(verified.page_data?.text ?? ""));
        if (canAutoApprove) {
          const catalogGroup = productType === "quantity" ? "homscard_variable" : "homscard_fixed";
          const { data: pricingSettings, error: pricingError } = await admin.from("store_settings")
            .select("market_exchange_rate,fx_buffer_percent,product_markup_percent").eq("id", "main").maybeSingle();
          const marketRate = Number(pricingSettings?.market_exchange_rate);
          const fxBuffer = Number(pricingSettings?.fx_buffer_percent);
          const defaultMarkup = Number(pricingSettings?.product_markup_percent);
          const gameIdentity = [d.category, d.name, productId].map((value: unknown) => String(value ?? "")).join(" ");
          const isProtectedLegacyGame = category === "game" && /(pubg|ببجي|ببجى|free\s*fire|freefire|فري\s*فاير|فريفاير|jawaker|جواكر)/i.test(gameIdentity);
          const linkedMarkup = Number(linkedProduct?.markup_percent);
          const markupPercent = category === "telecom" ? 2
            : category === "game" && !isProtectedLegacyGame ? 10
            : Number.isFinite(linkedMarkup) && linkedMarkup > 0 ? linkedMarkup : defaultMarkup;
          if (pricingError || !pricingSettings || ![marketRate, fxBuffer, markupPercent].every(Number.isFinite)
              || marketRate <= 0 || fxBuffer < 0 || markupPercent < 0)
            return json({ success: false, error: "تعذر تحميل إعدادات التسعير؛ لم نفعّل المنتج." }, 503, origin);
          const priceDigits = category === "telecom" || productType === "quantity" ? 8 : 2;
          const calculatedSalePriceUsd = Number((supplierPrice * (1 + markupPercent / 100)).toFixed(priceDigits));
          const salePriceUsd = Math.max(Number(linkedProduct?.price_usd ?? 0), calculatedSalePriceUsd);
          const calculatedSalePriceSyp = Number((salePriceUsd * marketRate * (1 + fxBuffer / 100) / 100).toFixed(priceDigits === 8 ? 6 : 2));
          const salePriceSyp = Math.max(Number(linkedProduct?.price_syp ?? 0), calculatedSalePriceSyp);
          if (!Number.isFinite(salePriceUsd) || salePriceUsd <= 0 || !Number.isFinite(salePriceSyp) || salePriceSyp <= 0)
            return json({ success: false, error: "تعذر حساب سعر بيع صالح؛ لم نفعّل المنتج." }, 503, origin);
          const pricePatch: Record<string, number> = {
            markup_percent: markupPercent, price_usd: salePriceUsd, price_syp: salePriceSyp
          };
          const { error: activateError } = await admin.from("products").update({
            ...pricePatch, category, is_active: true, catalog_visible: true, catalog_group: catalogGroup
          }).eq("id", linkedProduct.id);
          if (activateError) return json({ success: false, error: "تعذر اعتماد المنتج للشراء؛ أبقينا حالته السابقة." }, 500, origin);
          const { error: refreshMappingError } = await admin.from("supplier_products").update({
            unit_cost: supplierPrice, currency: "USD", is_preferred: true, input_schema: inputSchema
          }).eq("id", existingMappings[0].id);
          if (refreshMappingError) {
            await admin.from("products").update({ category: linkedProduct.category, is_active: linkedProduct.is_active, catalog_visible: linkedProduct.catalog_visible,
              catalog_group: linkedProduct.catalog_group, markup_percent: linkedProduct.markup_percent,
              price_usd: linkedProduct.price_usd, price_syp: linkedProduct.price_syp }).eq("id", linkedProduct.id);
            return json({ success: false, error: "تعذر تحديث تكلفة ربط المورد؛ أعد المحاولة ولم نفتح شراء المنتج." }, 503, origin);
          }
          const { error: controlError } = await admin.rpc("baran_set_purchase_control", {
            p_scope: "product", p_scope_key: productId, p_enabled: true,
            p_reason: "اعتماد منتج HomsCard محدد بعد نجاح فحص الربط وحقول Player ID",
            p_actor_id: authData.user.id
          });
          if (controlError) {
            await admin.from("products").update({ category: linkedProduct.category, is_active: linkedProduct.is_active, catalog_visible: linkedProduct.catalog_visible,
              catalog_group: linkedProduct.catalog_group, markup_percent: linkedProduct.markup_percent,
              price_usd: linkedProduct.price_usd, price_syp: linkedProduct.price_syp }).eq("id", linkedProduct.id);
            const { error: mappingRollbackError } = await admin.from("supplier_products").update({
              unit_cost: existingMappings[0].unit_cost,
              currency: existingMappings[0].currency,
              is_preferred: existingMappings[0].is_preferred,
              input_schema: existingMappings[0].input_schema
            }).eq("id", existingMappings[0].id);
            if (mappingRollbackError) console.error("HOMSCARD_PREPARE_LINK_MAPPING_ROLLBACK_FAILED", mappingRollbackError.message);
            return json({ success: false, error: "تعذر تسجيل اعتماد SKU؛ أعدنا المنتج وربط المورد إلى حالتهما السابقة ولم نفتح الشراء." }, 503, origin);
          }
          const { data: selectedPurchaseAllowed, error: selectedPurchaseControlError } = await admin.rpc(
            "baran_homscard_selected_purchase_allows", { p_product_sku: productId }
          );
          const purchaseReady = !selectedPurchaseControlError && selectedPurchaseAllowed === true;
          return json({ success: true, action, result: {
            status: "selected_ready", status_label: purchaseReady ? "المنتج جاهز للشراء بعد الفحص" : "المنتج معتمد؛ أحد مفاتيح الشراء العامة متوقف",
            product_id: productId, mappings: existingMappings, products: linkedProducts ?? [],
            local_product: { ...linkedProduct, ...pricePatch, is_active: true, catalog_visible: true, catalog_group: catalogGroup },
            pricing: { supplier_cost_usd: supplierPrice, markup_percent: markupPercent,
              sale_price_usd: salePriceUsd, sale_price_syp: salePriceSyp },
            product_approved: true, product_control_enabled: true, purchase_ready_by_controls: purchaseReady,
            safety: { purchase_enabled: purchaseReady, order_created: false, supplier_order_sent: false, wallet_charged: false },
            note: "لم نغيّر مفاتيح المتجر أو المورد العامة؛ تم اعتماد SKU المختار فقط، ويعاد التحقق من المورد والتكلفة عند كل طلب."
          } }, 200, origin);
        }
        return json({ success: true, action, result: { status: valid ? "needs_review" : "needs_review",
          status_label: valid ? "الربط موجود لكن حقول المنتج لا تسمح بالتفعيل الآلي" : "يوجد ربط سابق يحتاج مراجعة",
          product_id: productId, mappings: existingMappings, products: linkedProducts ?? [],
          safety: { purchase_enabled: false, order_created: false, supplier_order_sent: false, wallet_charged: false } } }, 200, origin);
      }

      const productCode = "HOMSCARD_" + productId;
      const { data: codeCollision, error: codeError } = await admin.from("products")
        .select("id,product_code,name").eq("product_code", productCode).maybeSingle();
      if (codeError) return json({ success: false, error: "تعذر التحقق من رمز المنتج المحلي." }, 500, origin);
      if (codeCollision) return json({ success: false, error: "رمز المنتج المحلي مستخدم مسبقاً لمنتج آخر؛ أوقفنا الإنشاء لتجنب التكرار." }, 409, origin);

      const params = Array.isArray(d.params) ? d.params.slice(0, 12) : [];
      const usedNames = new Set<string>();
      const inputSchema = params.map((value: unknown, index: number) => {
        const label = String(value ?? "").trim().slice(0, 80) || ("حقل " + (index + 1));
        let name = /player\s*id|معرف اللاعب|ايدي اللاعب/i.test(label) ? "player_id" : "field_" + (index + 1);
        if (usedNames.has(name)) name = name + "_" + (index + 1);
        usedNames.add(name);
        return { name, type: "text", label, required: true, min_length: 2, max_length: 100 };
      });
      const rawProductName = String(d.name ?? cached.product_name ?? "").trim();
      const productName = (rawProductName || ("HomsCard Product " + productId)).slice(0, 120);
      const qty = d.qty_values && typeof d.qty_values === "object" ? d.qty_values : {};
      const sourceDescription = String(d.description ?? "").trim();
      const boundsNote = d.product_type === "quantity" ? " · حدود الكمية لدى المورد: " + String(qty.min ?? "؟") + "–" + String(qty.max ?? "؟") : "";
      const { data: pricingSettings, error: pricingError } = await admin.from("store_settings")
        .select("market_exchange_rate,fx_buffer_percent,product_markup_percent").eq("id", "main").maybeSingle();
      if (pricingError || !pricingSettings) return json({ success: false, error: "تعذر تحميل سياسة التسعير؛ لم ننشئ المسودة." }, 503, origin);
      const marketRate = Number(pricingSettings.market_exchange_rate);
      const fxBuffer = Number(pricingSettings.fx_buffer_percent);
      const defaultMarkup = Number(pricingSettings.product_markup_percent);
      const gameIdentity = [d.category, d.name, productId].map((value: unknown) => String(value ?? "")).join(" ");
      const isProtectedLegacyGame = category === "game" && /(pubg|ببجي|ببجى|free\s*fire|freefire|فري\s*فاير|فريفاير|jawaker|جواكر)/i.test(gameIdentity);
      const markupPercent = category === "telecom" ? 2
        : category === "game" && !isProtectedLegacyGame ? 10 : defaultMarkup;
      if (![marketRate, fxBuffer, markupPercent].every(Number.isFinite) || marketRate <= 0 || fxBuffer < 0 || markupPercent < 0)
        return json({ success: false, error: "إعدادات التسعير غير صالحة؛ لم ننشئ المسودة." }, 503, origin);
      const priceDigits = category === "telecom" || String(d.product_type ?? "").toLowerCase() === "quantity" ? 8 : 2;
      const salePriceUsd = Number((supplierPrice * (1 + markupPercent / 100)).toFixed(priceDigits));
      const salePriceSyp = Number((salePriceUsd * marketRate * (1 + fxBuffer / 100) / 100).toFixed(priceDigits === 8 ? 6 : 2));
      if (!Number.isFinite(salePriceUsd) || salePriceUsd <= 0 || !Number.isFinite(salePriceSyp) || salePriceSyp <= 0)
        return json({ success: false, error: "تعذر حساب سعر بيع صالح؛ لم ننشئ المسودة." }, 503, origin);
      const description = (sourceDescription || "مسودة مستوردة من HomsCard؛ السعر محسوب تلقائياً وتحتاج مراجعة قبل التفعيل.")
        .concat(" · نوع المورد: ", String(d.product_type ?? "غير محدد"), boundsNote).slice(0, 500);
      const canAutoApprove = ["package","quantity"].includes(String(d.product_type ?? "").toLowerCase())
        && params.length === 1 && /player\s*id|معرف اللاعب|ايدي اللاعب/i.test(params[0])
        && inputSchema.length === 1 && inputSchema[0]?.required === true && inputSchema[0]?.name === "player_id"
        && /player\s*id|معرف اللاعب|ايدي اللاعب/i.test(String(verified.page_data?.text ?? ""));
      const catalogGroup = String(d.product_type ?? "").toLowerCase() === "quantity" ? "homscard_variable" : "homscard_fixed";
      const { data: created, error: createError } = await admin.from("products").insert({
        product_code: productCode, category, name: productName, description,
        price_usd: salePriceUsd, price_syp: salePriceSyp, is_active: canAutoApprove, catalog_visible: canAutoApprove,
        catalog_group: canAutoApprove ? catalogGroup : null,
        markup_percent: markupPercent, sort_order: 9000
      }).select("id,product_code,name,category,price_usd,price_syp,markup_percent,is_active,catalog_visible,catalog_group").single();
      if (createError || !created) {
        console.error("HOMSCARD_DRAFT_PRODUCT_CREATE_FAILED", createError?.message ?? "missing product");
        return json({ success: false, error: "تعذر إنشاء المسودة المحلية؛ لم يتم إنشاء ربط للمورد." }, 500, origin);
      }
      const { data: link, error: linkError } = await admin.from("supplier_products").insert({
        supplier_id: supplier.id, product_id: created.id, supplier_sku: productId,
        unit_cost: supplierPrice, currency: "USD", is_preferred: true,
        input_schema: inputSchema,
        notes: ("HomsCard one-click draft link. Supplier category: " + String(d.category ?? "unknown")
          + "; product_type: " + String(d.product_type ?? "unknown")
          + "; qty min: " + String(qty.min ?? "n/a") + "; qty max: " + String(qty.max ?? "n/a")
          + (canAutoApprove ? ". Product passed the single Player ID checkout contract; store and supplier master switches remain independent." : ". Inactive draft; checkout contract requires manual review.")).slice(0, 1000)
      }).select("id,supplier_sku,unit_cost,currency,is_preferred,input_schema").single();
      if (linkError || !link) {
        const { error: rollbackError } = await admin.from("products").delete().eq("id", created.id);
        if (rollbackError) console.error("HOMSCARD_DRAFT_ROLLBACK_FAILED", rollbackError.message);
        console.error("HOMSCARD_DRAFT_LINK_FAILED", linkError?.message ?? "missing mapping");
        if (linkError?.code === "23505") {
          return json({ success: false, error: "تم ربط رمز SKU هذا بالفعل؛ حدّث الكتالوج واختر الربط الموجود. منعنا إنشاء نسخة مكررة." }, 409, origin);
        }
        return json({ success: false, error: "فشل إنشاء ربط المورد؛ أوقفنا العملية وأزلنا المسودة إن أمكن. لا يوجد شراء أو شحن." }, 500, origin);
      }
      if (canAutoApprove) {
        const { error: controlError } = await admin.rpc("baran_set_purchase_control", {
          p_scope: "product", p_scope_key: productId, p_enabled: true,
          p_reason: "اعتماد منتج HomsCard محدد بعد نجاح فحص الربط وحقول Player ID",
          p_actor_id: authData.user.id
        });
        if (controlError) {
          await admin.from("supplier_products").delete().eq("id", link.id);
          await admin.from("products").delete().eq("id", created.id).eq("is_active", true).eq("catalog_visible", true);
          return json({ success: false, error: "تعذر تسجيل اعتماد SKU؛ ألغينا الربط والمسودة ولم نفتح الشراء." }, 503, origin);
        }
      }
      const { data: selectedPurchaseAllowed, error: selectedPurchaseControlError } = canAutoApprove
        ? await admin.rpc("baran_homscard_selected_purchase_allows", { p_product_sku: productId })
        : { data: false, error: null };
      const purchaseReady = !selectedPurchaseControlError && selectedPurchaseAllowed === true;
      return json({ success: true, action, result: {
        status: canAutoApprove ? "selected_ready" : "draft_created",
        status_label: canAutoApprove
          ? (purchaseReady ? "تم ربط المنتج وأصبح جاهزاً للشراء" : "تم اعتماد المنتج؛ أحد مفاتيح الشراء العامة متوقف")
          : "تم إنشاء مسودة محلية وربطها بالمورد",
        product_id: productId, local_product: created, supplier_mapping: link,
        product_approved: canAutoApprove, product_control_enabled: canAutoApprove, purchase_ready_by_controls: purchaseReady,
        pricing: { supplier_cost_usd: supplierPrice, markup_percent: markupPercent, sale_price_usd: salePriceUsd,
          market_exchange_rate: marketRate, fx_buffer_percent: fxBuffer, sale_price_syp: salePriceSyp },
        next_steps: canAutoApprove
          ? ["لم نغيّر مفاتيح المتجر أو المورد العامة؛ يعاد فحص توفر المورد والتكلفة عند كل طلب"]
          : ["مراجعة حقول المنتج؛ لا يتم تفعيله تلقائياً إذا لم يكن حقل Player ID واحداً"],
        safety: { purchase_enabled: purchaseReady, order_created: false, supplier_order_sent: false, wallet_charged: false }
      } }, 200, origin);
    }
    if (!apiToken) return json({ error: "HOMSCARD_API_TOKEN is not configured in Supabase secrets" }, 503, origin);
    const query = new URLSearchParams();
    let path = "";
    if (action === "profile") {
      path = "/profile.php";
    } else if (action === "product_pages") {
      const ids = Array.isArray(body.products_id) ? body.products_id.map((v: unknown) => String(v)) : [];
      if (!ids.length || ids.length > 25 || ids.some((v: string) => !/^\d{1,10}$/.test(v))) {
        return json({ error: "product_pages requires 1–25 valid numeric product IDs" }, 400, origin);
      }
      const pages: Array<Record<string, unknown>> = [];
      for (let offset = 0; offset < ids.length; offset += 5) {
        const batch = await Promise.all(ids.slice(offset, offset + 5).map(async (id: string) => {
        try {
          const pageResponse = await fetch("https://homscard.com/product.php?id=" + encodeURIComponent(id), {
            headers: { "Accept": "text/html", "User-Agent": "Mozilla/5.0 (compatible; BaranCatalogAudit/1.0)" },
            signal: AbortSignal.timeout(12000),
          });
          if (!pageResponse.ok) return { id, success: false, page_status: "http_error", error: "HTTP " + pageResponse.status };
          const html = await pageResponse.text();
          if (!html || html.length > 2_000_000) return { id, success: false, page_status: "invalid_response", error: "Invalid or oversized product page" };
          const extracted = extractProductPage(html);
          const valid = extracted.extraction_status === "extracted";
          return { id, success: valid, page_status: extracted.extraction_status, error: valid ? null : extracted.extraction_note, ...extracted };
        } catch {
          return { id, success: false, error: "تعذر جلب صفحة المنتج" };
        }
        }));
        pages.push(...batch);
      }
      return json({ success: true, provider: "HomsCard", action, count: pages.length, data: pages,
        note: "Public product-page metadata only. Read-only; no order or payment action." }, 200, origin);
    } else if (action === "products") {
      path = "/products.php";
      if (body.available_only === true) query.set("available", "1");
      if (Array.isArray(body.products_id) && body.products_id.length) {
        const ids = body.products_id.map((v: unknown) => String(v));
        if (ids.length > 100 || ids.some((v: string) => !/^\d{1,10}$/.test(v))) {
          return json({ error: "Invalid products_id filter" }, 400, origin);
        }
        query.set("products_id", ids.join(","));
      }
    } else {
      return json({ error: "Allowed actions: profile, products, product_pages. Order creation is intentionally disabled." }, 400, origin);
    }
    if (query.size) path += "?" + query.toString();

    const timestamp = homscardHmacTimestamp();
    const headers: Record<string, string> = { "api-token": apiToken, "Accept": "application/json" };
    if (hmacSecret) {
      const signature = await signHmac(hmacSecret, timestamp + "\nGET\n" + "/reseller" + path + "\n");
      headers["X-Timestamp"] = timestamp;
      headers["X-Signature"] = signature;
    }
    const response = await fetch("https://homscard.com/reseller" + path, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(20000),
    });
    const raw = await response.text();
    let data: any;
    try { data = raw ? JSON.parse(raw) : {}; } catch { data = { message: "Invalid JSON response" }; }
    if (action === "profile") profileResponseProcessed = true;
    if (!response.ok || data?.status !== "OK") {
      const retryAfterSeconds = action === "profile" && response.status === 429
        ? parseHomsCardRetryAfterSeconds(response.headers.get("Retry-After"))
        : 0;
      if (action === "profile") {
        await recordProfileFailure(response.status, response.status === 429 ? "rate_limited" :
          String(data?.error?.code ?? "upstream_error").slice(0, 80), retryAfterSeconds);
      }
      console.error("HOMSCARD_API_READ_FAILED", { action, status: response.status, code: data?.error?.code ?? null });
      return json({ success: false, provider: "HomsCard", action, upstream_status: response.status,
        ...(retryAfterSeconds > 0 ? { retry_after_seconds: retryAfterSeconds } : {}),
        error: data?.error?.message ?? "HomsCard API request failed", code: data?.error?.code ?? null }, response.status === 429 ? 429 : 502, origin);
    }
    if (action === "profile") {
      const profile = data.data ?? {};
      const balance = Number(profile.balance);
      const currency = String(profile.currency ?? "USD").toUpperCase();
      if (!Number.isFinite(balance) || balance < 0 || !["USD", "SYP"].includes(currency)) {
        await recordProfileFailure(response.status, "invalid_profile_data");
        return json({ success: false, provider: "HomsCard", action,
          error: "تمت قراءة رد المورد لكن قيمة الرصيد أو العملة غير صالحة؛ لم يتم تسجيلها." }, 502, origin);
      }

      const { data: supplier, error: supplierLookupError } = await admin.from("suppliers").select("id")
        .eq("name", "HomsCard").maybeSingle();
      if (supplierLookupError || !supplier?.id) {
        console.error("HOMSCARD_SUPPLIER_LOOKUP_FAILED", supplierLookupError?.message ?? "supplier missing");
        return json({ success: false, provider: "HomsCard", action,
          error: "تعذر العثور على إعداد المورد لحفظ لقطة الرصيد وحالة الاتصال." }, 503, origin);
      }

      // Persist transport health first. The balance RPC owns low-balance warnings in
      // last_error; running health success afterwards could erase that warning.
      const healthResult = await admin.rpc("baran_supplier_record_health_check", {
        p_supplier_id: supplier.id, p_is_healthy: true, p_http_status: response.status,
        p_error_message: null,
      });
      const healthData = healthResult.data as { success?: boolean } | null;
      if (healthResult.error || healthData?.success !== true) {
        if (healthResult.error) console.error("HOMSCARD_HEALTH_RECORD_FAILED", healthResult.error.message);
        return json({ success: false, provider: "HomsCard", action,
          error: "تمت قراءة الحساب، لكن تعذر حفظ حالة الاتصال؛ لم نعتبر الفحص ناجحاً." }, 502, origin);
      }

      // Save balance second so a low-balance warning remains authoritative.
      const balanceResult = await admin.rpc("baran_supplier_record_balance", {
        p_supplier_id: supplier.id, p_balance: balance, p_currency: currency,
        p_details: { source: "homscard_api_profile", discount: profile.discount ?? null },
      });
      const balanceData = balanceResult.data as { success?: boolean } | null;
      if (balanceResult.error || balanceData?.success !== true) {
        if (balanceResult.error) console.error("HOMSCARD_BALANCE_RECORD_FAILED", balanceResult.error.message);
        return json({ success: false, provider: "HomsCard", action,
          error: "تمت قراءة الحساب وحالة الاتصال، لكن تعذر حفظ لقطة الرصيد؛ لم نعتبر الفحص ناجحاً." }, 502, origin);
      }

      return json({ success: true, provider: "HomsCard", action, data: {
        name: profile.name ?? null, email: profile.email ?? null, balance,
        currency, discount: profile.discount ?? null,
      }, fetched_at: new Date().toISOString(), persisted: true }, 200, origin);
    }
    let products;
    try {
      products = normalizeHomsCardCatalog(data);
    } catch (error) {
      console.error("HOMSCARD_CATALOG_CONTRACT_REJECTED", error instanceof Error ? error.message : "unknown");
      return json({ error: "بيانات كتالوج المورد غير مكتملة أو غير صالحة." }, 502, origin);
    }
    return json({ success: true, provider: "HomsCard", action, count: products.length,
      data: products.map((product: any) => product.data), fetched_at: new Date().toISOString(),
      note: "Read-only catalog request. No order was created and no balance was charged." }, 200, origin);
  } catch (error) {
    if (requestedAction === "profile" && adminClient && !profileResponseProcessed) {
      try {
        const { data: supplier, error: supplierError } = await adminClient.from("suppliers").select("id")
          .eq("name", "HomsCard").maybeSingle();
        if (!supplierError && supplier?.id) {
          const { error: auditError } = await adminClient.rpc("baran_supplier_record_health_check", {
            p_supplier_id: supplier.id,
            p_is_healthy: false,
            p_http_status: null,
            p_error_message: "HomsCard profile balance read: network_or_timeout",
          });
          if (auditError) console.error("HOMSCARD_PROFILE_FAILURE_AUDIT_FAILED", auditError.message);
        } else {
          console.error("HOMSCARD_PROFILE_FAILURE_LOOKUP_FAILED", supplierError?.message ?? "supplier missing");
        }
      } catch (auditError) {
        console.error("HOMSCARD_PROFILE_FAILURE_AUDIT_FAILED", auditError instanceof Error ? auditError.message : "unknown");
      }
    }
    console.error("baran-homscard-connector failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "تعذر الاتصال بحمص كارد حالياً." }, 500);
  }
});
