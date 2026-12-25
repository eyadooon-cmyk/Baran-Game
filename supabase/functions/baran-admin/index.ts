import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set([
  "https://eyadooon-cmyk.github.io",
  "https://baran-game.pages.dev",
]);
function isAllowedOrigin(origin: string): boolean {
  // Permit only one-label Cloudflare Pages previews belonging to this project.
  // Never use a broad *.pages.dev wildcard.
  return ALLOWED_ORIGINS.has(origin) ||
    /^https:\/\/[a-z0-9-]+\.baran-game\.pages\.dev$/.test(origin);
}

function corsHeaders(origin = ""): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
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
  const respond = (body: unknown, status = 200, responseOrigin = origin) => json(body, status, responseOrigin);
  if (req.method === "OPTIONS") {
    if (origin && !isAllowedOrigin(origin)) return new Response("Forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders(origin) });
  }
  if (origin && !isAllowedOrigin(origin)) return respond({ error: "Origin not allowed" }, 403, origin);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? readKeyObject("SUPABASE_PUBLISHABLE_KEYS");
    const legacyServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secretKey = readKeyObject("SUPABASE_SECRET_KEYS");

    if (!url || !anonKey || !legacyServiceKey) {
      console.error("baran-admin configuration missing", {
        hasUrl: Boolean(url),
        hasPublishableKey: Boolean(anonKey),
        hasLegacyServiceRoleKey: Boolean(legacyServiceKey),
        hasSecretKey: Boolean(secretKey),
      });
      return respond({ error: "Server configuration is incomplete" }, 500);
    }

    console.log("baran-admin: configuration loaded", { hasSecretKey: Boolean(secretKey) });
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) return respond({ error: "Authentication required" }, 401);

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) { console.error("baran-admin: auth failed", authError?.message ?? "missing user"); return respond({ error: "Invalid session" }, 401); }
    console.log("baran-admin: user authenticated");

    // New sb_secret keys belong in apikey only. Keep the legacy service-role JWT
    // in Authorization so downstream Supabase APIs do not try to parse sb_secret as a JWT.
    const admin = createClient(url, secretKey ?? legacyServiceKey, {
      global: {
        headers: { Authorization: `Bearer ${legacyServiceKey}` },
      },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    console.log("baran-admin: admin client created");
    const { data: isAdmin, error: adminError } = await admin.rpc("admin_is_user", {
      p_user_id: user.id,
    });

    if (adminError) { console.error("baran-admin: admin check failed", adminError.message); return respond({ error: "Could not verify administrator" }, 500); }
    console.log("baran-admin: admin check completed", { isAdmin: isAdmin === true });
    if (isAdmin !== true) return respond({ error: "Administrator access required" }, 403);

    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "baran-club-controls") {
      const { data, error } = await admin.from("baran_club_controls")
        .select("id,club_enabled,points_enabled,activated_at,updated_by,updated_at")
        .eq("id", 1).maybeSingle();
      if (error) {
        console.error("baran-admin: BARAN CLUB controls load failed", error.message);
        return respond({ error: "تعذر تحميل إعدادات BARAN CLUB." }, 500);
      }
      if (!data) return respond({ error: "إعدادات BARAN CLUB غير مهيأة." }, 503);
      return respond({
        controls: {
          club_enabled: data.club_enabled === true,
          points_enabled: data.points_enabled === true,
          activated_at: data.activated_at,
          updated_at: data.updated_at,
        },
      });
    }

    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "baran-club-member-progress") {
      const params = new URL(req.url).searchParams;
      const targetUserId = String(params.get("user_id") || "").trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetUserId)) {
        return respond({ error: "معرّف العميل غير صالح." }, 400);
      }
      const { data, error } = await admin.rpc("admin_baran_club_member_progress", {
        p_admin_id: user.id,
        p_target_user_id: targetUserId,
      });
      if (error) {
        console.error("baran-admin: BARAN CLUB member progress failed", error.message);
        return respond({ error: "تعذر تحميل تقدم عضوية BARAN CLUB لهذا العميل." }, 500);
      }
      return respond({ membership_progress: data ?? null });
    }

    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "security-audit") {
      const [auditResult, notificationsResult] = await Promise.all([
        admin.from("admin_audit_log")
          .select("id,admin_id,action,entity_type,entity_id,details,created_at")
          .order("created_at", { ascending: false }).limit(100),
        admin.from("baran_notifications")
          .select("id,kind,title,body,entity_type,entity_id,read_at,created_at")
          .eq("recipient_id", user.id).eq("audience", "admin")
          .order("created_at", { ascending: false }).limit(50),
      ]);
      if (auditResult.error || notificationsResult.error) {
        console.error("baran-admin: scoped security audit load failed",
          auditResult.error?.message || notificationsResult.error?.message);
        return respond({ error: "تعذر تحميل سجل الأمان والتنبيهات." }, 500);
      }

      const notifications = notificationsResult.data ?? [];
      const supportIds = [...new Set(notifications
        .filter((notification) => String(notification.entity_type || "").toLowerCase() === "customer_feedback")
        .map((notification) => String(notification.entity_id || ""))
        .filter(Boolean))];
      if (supportIds.length) {
        const closedSupportResult = await admin.from("customer_feedback").select("id")
          .in("id", supportIds).eq("feedback_type", "support")
          .in("status", ["completed", "rejected"]);
        if (closedSupportResult.error) {
          console.error("baran-admin: scoped closed-support filter failed", closedSupportResult.error.message);
          return respond({ error: "تعذر تحميل سجل الأمان والتنبيهات." }, 500);
        }
        const closedSupportIds = new Set((closedSupportResult.data ?? []).map((row) => String(row.id)));
        return respond({
          audit_log: auditResult.data ?? [],
          notifications: notifications.filter((notification) =>
            String(notification.entity_type || "").toLowerCase() !== "customer_feedback" ||
            !closedSupportIds.has(String(notification.entity_id || ""))
          ),
        });
      }
      return respond({ audit_log: auditResult.data ?? [], notifications });
    }

    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "suppliers") {
      const [suppliersResult, linksResult, productsResult, integrationResult] = await Promise.all([
        admin.from("suppliers")
          .select("id,name,contact_name,contact_phone,contact_email,notes,is_active,created_at,updated_at")
          .order("name"),
        admin.from("supplier_products")
          .select("id,supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,lead_time_hours,notes,input_schema,updated_at")
          .order("updated_at", { ascending: false }),
        admin.from("products")
          .select("id,product_code,category,name,description,price_usd,price_syp,markup_percent,is_active,catalog_visible,catalog_group,sort_order,created_at,updated_at")
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: false }),
        admin.rpc("baran_admin_supplier_integration_data", { p_admin_id: user.id }),
      ]);
      if (suppliersResult.error || linksResult.error || productsResult.error || integrationResult.error) {
        console.error("baran-admin: scoped suppliers load failed",
          suppliersResult.error?.message || linksResult.error?.message ||
          productsResult.error?.message || integrationResult.error?.message);
        return respond({ error: "تعذر تحميل إدارة الموردين." }, 500);
      }
      return respond({
        suppliers: suppliersResult.data ?? [],
        supplier_products: linksResult.data ?? [],
        products: productsResult.data ?? [],
        supplier_integration: integrationResult.data ?? {},
      });
    }

    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "customer-experience") {
      const [feedbackResult, securityResult] = await Promise.all([
        admin.from("customer_feedback")
          .select("id,user_id,feedback_type,ticket_code,subject,message,rating,order_id,status,priority,assigned_admin_id,admin_reply,admin_read_at,created_at,updated_at")
          .order("created_at", { ascending: false }).limit(100),
        admin.from("customer_security_events")
          .select("id,user_id,actor_id,event_type,severity,details,created_at")
          .order("created_at", { ascending: false }).limit(100),
      ]);
      if (feedbackResult.error || securityResult.error) {
        console.error("baran-admin: scoped customer experience load failed",
          feedbackResult.error?.message || securityResult.error?.message);
        return respond({ error: "تعذر تحميل مؤشرات تجربة العملاء." }, 500);
      }
      return respond({
        feedback: feedbackResult.data ?? [],
        customer_security_events: securityResult.data ?? [],
      });
    }

    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "orders") {
      const { data: orders, error: ordersError } = await admin
        .from("orders")
        .select("id,user_id,product_code,player_id,quantity,status,created_at,exchange_rate,unit_price_usd,unit_price_syp,total_price_usd,total_price_syp")
        .order("created_at", { ascending: false })
        .limit(100);

      if (ordersError) {
        console.error("baran-admin: scoped orders query failed", ordersError.message);
        return respond({ error: "تعذر تحميل الطلبات." }, 500);
      }

      const rows = orders ?? [];
      if (rows.length === 0) return respond({ orders: [] });

      const orderIds = rows.map((item) => item.id);
      const userIds = [...new Set(rows.map((item) => item.user_id).filter(Boolean))];
      const [
        { data: fulfillmentRows, error: fulfillmentError },
        { data: profiles, error: profilesError },
      ] = await Promise.all([
        admin.from("order_fulfillment")
          .select("order_id,supplier_reference,supplier_status")
          .in("order_id", orderIds),
        admin.from("profiles")
          .select("id,full_name,phone")
          .in("id", userIds),
      ]);

      if (fulfillmentError || profilesError) {
        console.error("baran-admin: scoped order enrichment failed",
          fulfillmentError?.message || profilesError?.message);
        return respond({ error: "تعذر تحميل تفاصيل الطلبات." }, 500);
      }

      const profileByUser = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
      const fulfillmentByOrder = new Map((fulfillmentRows ?? []).map((item) => [item.order_id, item]));
      const emailByUser = new Map<string, string | null>();
      await Promise.all(userIds.map(async (userId) => {
        const { data, error: userLookupError } = await admin.auth.admin.getUserById(userId);
        if (userLookupError) {
          console.error("baran-admin: scoped order customer lookup failed", userLookupError.message);
        }
        emailByUser.set(userId, data?.user?.email ?? null);
      }));

      const enriched = rows.map((item) => {
        const profile = profileByUser.get(item.user_id);
        return {
          ...item,
          customer_email: emailByUser.get(item.user_id) ?? null,
          customer_name: profile?.full_name ?? null,
          customer_phone: profile?.phone ?? null,
          fulfillment: fulfillmentByOrder.get(item.id) ?? null,
        };
      });

      return respond({ orders: enriched });
    }

    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "recovery") {
      const { data: recoveryAudit, error: recoveryAuditError } = await admin.from("account_recovery_audit")
        .select("id,target_user_id,admin_id,action,target_email,verified_facts,verification_notes,created_at")
        .order("created_at", { ascending: false }).limit(30);
      if (recoveryAuditError) {
        console.error("baran-admin: scoped recovery audit failed", recoveryAuditError.message);
        return respond({ error: "تعذر تحميل سجل استعادة الحسابات." }, 500);
      }
      return respond({ recovery_audit: recoveryAudit ?? [] });
    }
    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "support") {
      const [feedbackResult, queueResult] = await Promise.all([
        admin.from("customer_feedback")
          .select("id,user_id,feedback_type,ticket_code,subject,message,rating,order_id,status,priority,assigned_admin_id,admin_reply,admin_read_at,created_at,updated_at")
          .order("created_at", { ascending: false }).limit(100),
        admin.from("baran_auto_support_queue")
          .select("id,feedback_id,ticket_code,state,reason,generated_reply,attempts,last_error,created_at,updated_at,processed_at")
          .order("created_at", { ascending: false }).limit(100),
      ]);
      if (feedbackResult.error || queueResult.error) {
        console.error("baran-admin: scoped support load failed", feedbackResult.error?.message || queueResult.error?.message);
        return respond({ error: "تعذر تحميل صندوق رسائل الدعم." }, 500);
      }
      const feedbackRows = feedbackResult.data ?? [];
      const userIds = [...new Set(feedbackRows.map((item) => item.user_id).filter(Boolean))];
      const emailByUser = new Map<string, string | null>();
      for (let offset = 0; offset < userIds.length; offset += 10) {
        const batch = userIds.slice(offset, offset + 10);
        await Promise.all(batch.map(async (userId) => {
          const { data, error: lookupError } = await admin.auth.admin.getUserById(userId);
          if (lookupError) console.error("baran-admin: scoped support email lookup failed", lookupError.message);
          emailByUser.set(userId, data?.user?.email ?? null);
        }));
      }
      const feedback = feedbackRows.map((item) => ({ ...item, customer_email: emailByUser.get(item.user_id) ?? null }));
      return respond({ feedback, auto_support_queue: queueResult.data ?? [] });
    }
    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "shamcash-control") {
      const { data: controlRows, error: controlError } = await admin.rpc("baran_get_shamcash_control");
      const control = Array.isArray(controlRows) ? controlRows[0] : controlRows;
      if (controlError || !control) {
        console.error("baran-admin: scoped ShamCash control load failed", controlError?.message || "empty control result");
        return respond({ error: "تعذر تحميل حالة تحكم ShamCash." }, 500);
      }
      return respond({ shamcash_control: control });
    }

    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "finance") {
      const reportParams = new URL(req.url).searchParams;
      const damascusParts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Damascus", year: "numeric", month: "numeric" }).formatToParts(new Date());
      const damascusYear = Number(damascusParts.find((part) => part.type === "year")?.value);
      const damascusMonth = Number(damascusParts.find((part) => part.type === "month")?.value);
      const reportMonth = reportParams.has("finance_month") ? Number(reportParams.get("finance_month")) : damascusMonth;
      const reportYear = reportParams.has("finance_year") ? Number(reportParams.get("finance_year")) : damascusYear;
      if (!Number.isInteger(reportMonth) || reportMonth < 1 || reportMonth > 12 || !Number.isInteger(reportYear) || reportYear < 2020 || reportYear > 2100) return respond({ error: "فترة التقرير غير صحيحة." }, 400);
      const [financeResult, treasuryResult, reportResult, settingsResult, suppliersResult, fxSnapshotsResult, fxStateResult] = await Promise.all([
        admin.rpc("admin_finance_data", { p_admin_id: user.id }),
        admin.rpc("admin_treasury_data", { p_admin_id: user.id }),
        admin.rpc("admin_finance_product_report", { p_admin_id: user.id, p_month: reportMonth, p_year: reportYear }),
        admin.from("store_settings").select("exchange_rate,market_exchange_rate,fx_buffer_percent,product_markup_percent,pricing_updated_at,pricing_updated_by").eq("id", "main").single(),
        admin.from("suppliers").select("id,name,is_active").eq("is_active", true),
        admin.from("fx_rate_snapshots").select("provider,city,currency,sell_old,source_updated_at,fetched_at").eq("city", "damascus").eq("currency", "USD").order("fetched_at", { ascending: false }).limit(10),
        admin.from("fx_rate_state").select("status,last_success_at,applied_rate_old,last_error").eq("id", "main").maybeSingle(),
      ]);
      const financeError = financeResult.error, treasuryError = treasuryResult.error, reportError = reportResult.error, settingsError = settingsResult.error, suppliersError = suppliersResult.error, fxSnapshotsError = fxSnapshotsResult.error, fxStateError = fxStateResult.error;
      if (financeError || treasuryError || reportError || settingsError || suppliersError || fxSnapshotsError || fxStateError) {
        console.error("baran-admin: scoped finance load failed", financeError?.message || treasuryError?.message || reportError?.message || settingsError?.message || suppliersError?.message || fxSnapshotsError?.message);
        return respond({ error: "تعذر تحميل بيانات الحسابات المالية." }, 500);
      }
      const homsCardSupplierIds = (suppliersResult.data ?? []).filter((supplier) => String(supplier.name || "").trim().toLowerCase() === "homscard").map((supplier) => supplier.id);
      let supplierProducts: Array<Record<string, unknown>> = [];
      let products: Array<Record<string, unknown>> = [];
      if (homsCardSupplierIds.length) {
        const linksResult = await admin.from("supplier_products").select("id,supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,lead_time_hours,notes,input_schema,updated_at").in("supplier_id", homsCardSupplierIds);
        if (linksResult.error) { console.error("baran-admin: scoped finance supplier links failed", linksResult.error.message); return respond({ error: "تعذر تحميل روابط أسعار المورد." }, 500); }
        supplierProducts = linksResult.data ?? [];
        const productIds = new Set(supplierProducts.map((link) => String(link.product_id || "")).filter(Boolean));
        if (productIds.size) {
          // Avoid oversized PostgREST IN URLs entirely. Page the compact products table,
          // then retain only products linked to the active HomsCard supplier.
          const pageSize = 250;
          for (let offset = 0; ; offset += pageSize) {
            const linkedProducts = await admin.from("products")
              .select("id,product_code,category,name,description,price_usd,price_syp,markup_percent,is_active,catalog_visible,catalog_group,sort_order,created_at,updated_at")
              .order("id", { ascending: true })
              .range(offset, offset + pageSize - 1);
            if (linkedProducts.error) {
              console.error("baran-admin: scoped finance products page failed", {
                offset, code: linkedProducts.error.code, message: linkedProducts.error.message,
                details: linkedProducts.error.details, hint: linkedProducts.error.hint,
              });
              return respond({ error: "تعذر تحميل المنتجات المرتبطة بالمورد." }, 500);
            }
            const page = linkedProducts.data ?? [];
            products.push(...page.filter((product) => productIds.has(String(product.id))));
            if (page.length < pageSize) break;
          }
        }
      }
      const settings = settingsResult.data;
      const fxState = fxStateResult.data;
      const marketRate = Number(settings.market_exchange_rate), fxBuffer = Number(settings.fx_buffer_percent);
      const relevantFxSnapshots = (fxSnapshotsResult.data ?? []).filter((snapshot) =>
        snapshot.provider === "Liraty" || snapshot.provider === "LiraScope");
      const latestFxBatchAt = relevantFxSnapshots[0]?.fetched_at ?? null;
      const fxQuotes = latestFxBatchAt
        ? relevantFxSnapshots.filter((snapshot) => snapshot.fetched_at === latestFxBatchAt)
        : [];
      const fxFetchedAt = fxQuotes.length === 2
        ? new Date(String(latestFxBatchAt)).getTime() : 0;
      const fxStateUsable = ["success", "rate_decrease_pending"].includes(String(fxState?.status ?? ""));
      const fxLastSuccessAt = new Date(String(fxState?.last_success_at ?? "")).getTime();
      const fxStateFresh = Number.isFinite(fxLastSuccessAt) &&
        fxLastSuccessAt <= Date.now() + 5 * 60 * 1000 && fxLastSuccessAt >= fxFetchedAt;
      const fxProviderSet = new Set(fxQuotes.map((quote) => String(quote.provider)));
      const fxSourcesFresh = fxQuotes.length === 2 &&
        fxProviderSet.has("Liraty") && fxProviderSet.has("LiraScope") &&
        fxProviderSet.size === 2 && fxQuotes.every((quote) => {
          const sourceUpdatedAt = new Date(String(quote.source_updated_at)).getTime();
          return Number(quote.sell_old) > 0 && Number.isFinite(sourceUpdatedAt) &&
            sourceUpdatedAt <= Date.now() + 5 * 60 * 1000 && Date.now() - sourceUpdatedAt <= 24 * 60 * 60 * 1000;
        });
      const fxFresh = fxStateUsable && fxStateFresh && fxSourcesFresh &&
        Number.isFinite(fxFetchedAt) && fxFetchedAt <= Date.now() && Date.now() - fxFetchedAt <= 8 * 60 * 60 * 1000 &&
        Math.abs(Number(fxQuotes[0].sell_old) - Number(fxQuotes[1].sell_old)) / ((Number(fxQuotes[0].sell_old) + Number(fxQuotes[1].sell_old)) / 2) * 100 <= 2;
      const liveMarketRate = fxFresh ? Number(((Number(fxQuotes[0].sell_old) + Number(fxQuotes[1].sell_old)) / 2).toFixed(2)) : null;
      return respond({
        finance: { ...(financeResult.data ?? {}), product_report: reportResult.data ?? [], product_report_month: reportMonth, product_report_year: reportYear },
        fx_state: fxState ?? null,
        treasury: treasuryResult.data ?? {}, suppliers: suppliersResult.data ?? [], supplier_products: supplierProducts, products,
        exchange_rate: Number(settings.exchange_rate),
        pricing_policy: { market_exchange_rate: marketRate, live_market_exchange_rate: liveMarketRate, live_market_fetched_at: fxFresh ? fxQuotes[0].fetched_at : null, fx_buffer_percent: fxBuffer, product_markup_percent: Number(settings.product_markup_percent), commercial_exchange_rate: marketRate, updated_at: settings.pricing_updated_at, updated_by: settings.pricing_updated_by },
      });
    }
    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "overview") {
      const [
        { count: userCount, error: userCountError },
        { count: orderCount, error: orderCountError },
        { count: productCount, error: productCountError },
        { count: pendingOrderCount, error: pendingOrderCountError },
      ] = await Promise.all([
        admin.from("profiles").select("id", { count: "exact", head: true }),
        admin.from("orders").select("id", { count: "exact", head: true }),
        admin.from("products").select("id", { count: "exact", head: true }),
        admin.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
      ]);
      const queryError = userCountError || orderCountError || productCountError || pendingOrderCountError;
      if (queryError) {
        console.error("baran-admin: overview summary failed", queryError.message);
        return respond({ error: "تعذر تحميل ملخص لوحة القيادة." }, 500);
      }
      return respond({
        stats: {
          users: userCount ?? 0,
          orders: orderCount ?? 0,
          products: productCount ?? 0,
          pending_orders: pendingOrderCount ?? 0,
        },
      });
    }

    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "deposits") {
      const { data: requests, error } = await admin
        .from("deposit_requests")
        .select("id,user_id,amount,currency,transfer_reference,receipt_path,status,created_at,request_source")
        .order("created_at", { ascending: false })
        .limit(100);

      if (error) {
        console.error("baran-admin: scoped deposit query failed", error.message, error.code);
        return respond({ error: "Could not load deposit requests" }, 500);
      }

      const enriched = await Promise.all((requests ?? []).map(async (item) => {
        const { data, error: userLookupError } = await admin.auth.admin.getUserById(item.user_id);
        if (userLookupError) console.error("baran-admin: customer lookup failed", userLookupError.message);
        let receipt_url: string | null = null;
        if (item.receipt_path) {
          const { data: signedReceipt, error: receiptError } = await admin.storage
            .from("shamcash-receipts")
            .createSignedUrl(item.receipt_path, 600);
          if (receiptError) console.error("baran-admin: receipt signing failed", receiptError.message);
          receipt_url = signedReceipt?.signedUrl ?? null;
        }
        return { ...item, customer_email: data?.user?.email ?? null, receipt_url };
      }));

      return respond({ requests: enriched });
    }

    if (req.method === "GET" && new URL(req.url).searchParams.get("scope") === "customers") {
      const params = new URL(req.url).searchParams;
      const requestedPage = Number(params.get("page") || 1);
      const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(requestedPage, 100000)) : 1;
      const pageSize = 40;
      const offset = (page - 1) * pageSize;
      const search = (params.get("search") || "").replace(/[^\\p{L}\\p{N}\\s-]/gu, " ").replace(/\\s+/g, " ").trim().slice(0, 120);
      const { data: adminRows, error: adminRowsError } = await admin.from("admin_users").select("user_id");
      if (adminRowsError) {
        console.error("baran-admin: scoped customer admin exclusion failed", adminRowsError.message);
        return respond({ error: "تعذر التحقق من حسابات الإدارة." }, 500);
      }
      const adminUserIds = (adminRows ?? []).map((row) => row.user_id).filter(Boolean);
      let profileQuery = admin.from("profiles")
        .select("id,member_code,full_name,phone,created_at", { count: "exact" })
        .order("created_at", { ascending: false }).order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (adminUserIds.length) profileQuery = profileQuery.not("id", "in", "(" + adminUserIds.join(",") + ")");
      if (search) profileQuery = profileQuery.or("member_code.ilike.%"+search+"%,full_name.ilike.%"+search+"%,phone.ilike.%"+search+"%");
      const [{ data: customerProfiles, count: customerCount, error: profilesError }, { data: totals, error: totalsError }] = await Promise.all([
        profileQuery,
        admin.rpc("admin_customer_directory_totals", { p_admin_id: user.id }),
      ]);
      if (profilesError) {
        console.error("baran-admin: scoped customer page failed", profilesError.message);
        return respond({ error: "تعذر تحميل صفحة دليل العملاء." }, 500);
      }
      if (totalsError) {
        console.error("baran-admin: customer totals failed", totalsError.message);
        return respond({ error: "تعذر تحميل إجماليات أرصدة العملاء." }, 500);
      }
      const profiles = customerProfiles ?? [];
      const customerIds = profiles.map((profile) => profile.id);
      const customerWalletByUser = new Map<string, {balance_usd:number|string|null;balance_syp:number|string|null}>();
      const pushSubscriptionCounts = new Map<string, number>();
      const customerOrderStats = new Map<string, {count:number;spendUsd:number;spendSyp:number;lastOrderAt:string|null}>();
      const customerLastSeenByUser = new Map<string, string>();
      const accountControlsByUser = new Map<string, {status:string;reason:string|null;banned_until:string|null;updated_at?:string}>();
      const customerNotesByUser = new Map<string, {note:string;updated_at:string|null;updated_by:string|null}>();
      const customerVipByUser = new Map<string, {is_vip:boolean;updated_at:string|null}>();
      
      if (customerIds.length) {
        const [wallets, controls, notes, vipTags] = await Promise.all([
          admin.from("wallets").select("user_id,balance_usd,balance_syp").in("user_id", customerIds),
          admin.from("customer_account_controls").select("user_id,status,reason,banned_until,updated_at").in("user_id", customerIds),
          admin.from("customer_admin_notes").select("user_id,note,updated_at,updated_by").in("user_id", customerIds),
          admin.from("customer_vip_tags").select("user_id,is_vip,updated_at,updated_by").in("user_id", customerIds),
        ]);
        const queryError = wallets.error || controls.error || notes.error || vipTags.error;
        if (queryError) {
          console.error("baran-admin: scoped customer page enrichment failed", queryError.message);
          return respond({ error: "تعذر تحميل تفاصيل صفحة العملاء." }, 500);
        }
        for (const row of wallets.data ?? []) customerWalletByUser.set(row.user_id, row);
        for (const row of controls.data ?? []) {
          const activeBan = row.status === "banned" && (!row.banned_until || new Date(row.banned_until).getTime() > Date.now());
          accountControlsByUser.set(row.user_id, activeBan ? row : { ...row, status: "active" });
        }
        for (const row of notes.data ?? []) customerNotesByUser.set(row.user_id, row);
        for (const row of vipTags.data ?? []) customerVipByUser.set(row.user_id, row);

        for (let from = 0; ; from += 500) {
          const { data: subscriptionPage, error: subscriptionError } = await admin.from("baran_push_subscriptions")
            .select("user_id").in("user_id", customerIds).range(from, from + 499);
          if (subscriptionError) {
            console.error("baran-admin: customer subscription page failed", subscriptionError.message);
            return respond({ error: "تعذر تحميل حالات اشتراكات الإشعارات." }, 500);
          }
          for (const row of subscriptionPage ?? []) pushSubscriptionCounts.set(row.user_id, (pushSubscriptionCounts.get(row.user_id) ?? 0) + 1);
          if (!subscriptionPage || subscriptionPage.length < 500) break;
        }
        const { data: presenceRows, error: presenceError } = await admin.from("customer_presence")
          .select("user_id,last_seen_at").in("user_id", customerIds);
        if (presenceError) {
          console.error("baran-admin: customer presence page failed", presenceError.message);
          return respond({ error: "تعذر تحميل آخر نشاط للعملاء." }, 500);
        }
        for (const row of presenceRows ?? []) if (row.last_seen_at) customerLastSeenByUser.set(row.user_id, row.last_seen_at);

        for (let from = 0; ; from += 500) {
          const { data: orderPage, error: orderError } = await admin.from("orders")
            .select("user_id,total_price_usd,total_price_syp,created_at")
            .in("user_id", customerIds).order("created_at", { ascending: false })
            .range(from, from + 499);
          if (orderError) {
            console.error("baran-admin: scoped customer order stats failed", orderError.message);
            return respond({ error: "تعذر تحميل إحصائيات نشاط العملاء." }, 500);
          }
          for (const order of orderPage ?? []) {
            const current = customerOrderStats.get(order.user_id) ?? { count: 0, spendUsd: 0, spendSyp: 0, lastOrderAt: null };
            current.count += 1;
            current.spendUsd += Number(order.total_price_usd ?? 0);
            current.spendSyp += Number(order.total_price_syp ?? 0);
            if (!current.lastOrderAt && order.created_at) current.lastOrderAt = order.created_at;
            customerOrderStats.set(order.user_id, current);
          }
          if (!orderPage || orderPage.length < 500) break;
        }
      }

      // Auth enrichment is limited to the visible page; no full Auth directory scan.
      const authUsersById = new Map<string, any>();
      for (let offset = 0; offset < customerIds.length; offset += 10) {
        const batch = await Promise.all(customerIds.slice(offset, offset + 10).map(async (customerId) => {
          const { data, error } = await admin.auth.admin.getUserById(customerId);
          if (error) console.error("baran-admin: customer auth page lookup failed", error.message);
          return [customerId, data?.user ?? null] as const;
        }));
        for (const [customerId, authUser] of batch) if (authUser) authUsersById.set(customerId, authUser);
      }

      const customers = profiles.map((profile) => {
        const authUser = authUsersById.get(profile.id);
        const wallet = customerWalletByUser.get(profile.id);
        const activity = customerOrderStats.get(profile.id);
        const metadata = authUser?.user_metadata ?? {};
        const identityData = authUser?.identities?.find((identity: any) => identity.provider === "google")?.identity_data ?? {};
        const displayName = profile.full_name || metadata.full_name || metadata.name || identityData.full_name || identityData.name || identityData.given_name || null;
        const avatarUrl = metadata.avatar_url || metadata.picture || metadata.avatar || identityData.avatar_url || identityData.picture || null;
        return {
          ...profile,
          email: authUser?.email ?? null,
          display_name: displayName,
          avatar_url: avatarUrl,
          last_sign_in_at: authUser?.last_sign_in_at ?? null,
          last_activity_at: customerLastSeenByUser.get(profile.id) ?? authUser?.last_sign_in_at ?? activity?.lastOrderAt ?? null,
          balance_usd: Number(wallet?.balance_usd ?? 0),
          balance_syp: Number(wallet?.balance_syp ?? 0),
          has_balance: Number(wallet?.balance_usd ?? 0) > 0 || Number(wallet?.balance_syp ?? 0) > 0,
          order_count: activity?.count ?? 0,
          lifetime_spend_usd: activity?.spendUsd ?? 0,
          lifetime_spend_syp: activity?.spendSyp ?? 0,
          last_order_at: activity?.lastOrderAt ?? null,
          admin_note: customerNotesByUser.get(profile.id)?.note ?? "",
          admin_note_updated_at: customerNotesByUser.get(profile.id)?.updated_at ?? null,
          is_vip: customerVipByUser.get(profile.id)?.is_vip === true,
          push_subscription_count: pushSubscriptionCounts.get(profile.id) ?? 0,
          vip_updated_at: customerVipByUser.get(profile.id)?.updated_at ?? null,
          account_control: accountControlsByUser.get(profile.id) ?? { status: "active", reason: null, banned_until: null },
        };
      });
      const total = Number(customerCount ?? 0);
      return respond({
        customers,
        stats: { users: Number(totals?.users ?? total), balance_usd: Number(totals?.balance_usd ?? 0), balance_syp: Number(totals?.balance_syp ?? 0) },
        pagination: { page, page_size: pageSize, total, has_previous: page > 1, has_next: offset + profiles.length < total },
      });
    }

    if (req.method === "GET") {
      const { data: requests, error } = await admin
        .from("deposit_requests")
        .select("id,user_id,amount,currency,transfer_reference,receipt_path,status,created_at,request_source")
        .order("created_at", { ascending: false })
        .limit(100);

      if (error) { console.error("baran-admin: deposit query failed", error.message, error.code); return respond({ error: "Could not load deposit requests" }, 500); }
      console.log("baran-admin: deposit requests loaded", { count: requests?.length ?? 0 });

      console.log("baran-admin: starting customer email lookup");
      const enriched = await Promise.all((requests ?? []).map(async (item) => {
        const { data, error: userLookupError } = await admin.auth.admin.getUserById(item.user_id);
        if (userLookupError) console.error("baran-admin: customer lookup failed", userLookupError.message);
        let receipt_url: string | null = null;
        if (item.receipt_path) {
          const { data: signedReceipt, error: receiptError } = await admin.storage
            .from("shamcash-receipts")
            .createSignedUrl(item.receipt_path, 600);
          if (receiptError) console.error("baran-admin: receipt signing failed", receiptError.message);
          receipt_url = signedReceipt?.signedUrl ?? null;
        }
        return { ...item, customer_email: data?.user?.email ?? null, receipt_url };
      }));
      console.log("baran-admin: customer email lookup completed");

      const { data: feedback, error: feedbackError } = await admin
        .from("customer_feedback")
        .select("id,user_id,feedback_type,ticket_code,subject,message,rating,order_id,status,priority,assigned_admin_id,admin_reply,admin_read_at,created_at,updated_at")
        .order("created_at", { ascending: false })
        .limit(100);
      if (feedbackError) {
        console.error("baran-admin: feedback query failed", feedbackError.message);
        return respond({ error: "Could not load customer feedback" }, 500);
      }
      const feedbackEnriched = await Promise.all((feedback ?? []).map(async (item) => {
        const { data, error: lookupError } = await admin.auth.admin.getUserById(item.user_id);
        if (lookupError) console.error("baran-admin: feedback customer lookup failed", lookupError.message);
        return { ...item, customer_email: data?.user?.email ?? null };
      }));

      const { data: autoSupportQueue, error: autoSupportQueueError } = await admin
        .from("baran_auto_support_queue")
        .select("id,feedback_id,ticket_code,state,reason,generated_reply,attempts,last_error,created_at,updated_at,processed_at")
        .order("created_at", { ascending: false })
        .limit(100);
      if (autoSupportQueueError) {
        console.error("baran-admin: auto support queue query failed", autoSupportQueueError.message);
        return respond({ error: "تعذر تحميل سجل الردود الآلية." }, 500);
      }
      const { data: treasury, error: treasuryError } = await admin.rpc("admin_treasury_data", { p_admin_id: user.id });
      if (treasuryError) { console.error("baran-admin: treasury data failed", treasuryError.message); return respond({ error: "تعذر تحميل بيانات الخزينة." }, 500); }
      const { data: finance, error: financeError } = await admin.rpc("admin_finance_data", {
        p_admin_id: user.id,
      });
      if (financeError) {
        console.error("baran-admin: finance data failed", financeError.message);
        return respond({ error: "Could not load finance data" }, 500);
      }
      const reportParams = new URL(req.url).searchParams;
      const damascusParts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Damascus", year: "numeric", month: "numeric",
      }).formatToParts(new Date());
      const damascusYear = Number(damascusParts.find((part) => part.type === "year")?.value);
      const damascusMonth = Number(damascusParts.find((part) => part.type === "month")?.value);
      const reportMonth = reportParams.has("finance_month")
        ? Number(reportParams.get("finance_month")) : damascusMonth;
      const reportYear = reportParams.has("finance_year")
        ? Number(reportParams.get("finance_year")) : damascusYear;
      if (!Number.isInteger(reportMonth) || reportMonth < 1 || reportMonth > 12 ||
          !Number.isInteger(reportYear) || reportYear < 2020 || reportYear > 2100) {
        return respond({ error: "فترة التقرير غير صحيحة." }, 400);
      }
      const { data: productReport, error: productReportError } = await admin.rpc(
        "admin_finance_product_report",
        { p_admin_id: user.id, p_month: reportMonth, p_year: reportYear },
      );
      if (productReportError) {
        console.error("baran-admin: product report failed", productReportError.message);
        return respond({ error: "تعذر تحميل تقرير أرباح المنتجات." }, 500);
      }
      const financeWithReport = {
        ...finance,
        product_report: productReport ?? [],
        product_report_month: reportMonth,
        product_report_year: reportYear,
      };
      const { data: products, error: productsError } = await admin
        .from("products")
        .select("id,product_code,category,name,description,price_usd,price_syp,markup_percent,is_active,sort_order,created_at,updated_at")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false });
      if (productsError) {
        console.error("baran-admin: products query failed", productsError.message);
        return respond({ error: "Could not load products" }, 500);
      }
      const { data: settings, error: settingsError } = await admin
        .from("store_settings")
        .select("exchange_rate,updated_at,market_exchange_rate,fx_buffer_percent,product_markup_percent,pricing_updated_at,pricing_updated_by")
        .eq("id", "main")
        .single();
      if (settingsError) {
        console.error("baran-admin: exchange rate query failed", settingsError.message);
        return respond({ error: "Could not load exchange rate" }, 500);
      }
      const { data: recoveryAudit, error: recoveryAuditError } = await admin
        .from("account_recovery_audit")
        .select("id,target_user_id,admin_id,action,target_email,verified_facts,verification_notes,created_at")
        .order("created_at", { ascending: false })
        .limit(30);
      if (recoveryAuditError) {
        console.error("baran-admin: recovery audit query failed", recoveryAuditError.message);
        return respond({ error: "Could not load account recovery history" }, 500);
      }
      const { data: notifications, error: notificationsError } = await admin
        .from("baran_notifications")
        .select("id,kind,title,body,entity_type,entity_id,read_at,created_at")
        .eq("recipient_id", user.id)
        .eq("audience", "admin")
        .order("created_at", { ascending: false })
        .limit(50);
      if (notificationsError) {
        console.error("baran-admin: notification query failed", notificationsError.message);
        return respond({ error: "Could not load admin notifications" }, 500);
      }
      // Keep support-ticket alerts in the admin bell only while their ticket is open.
      // Notifications remain stored for history; this only hides alerts for resolved/closed tickets.
      const closedSupportTicketIds = new Set(
        (feedback ?? [])
          .filter((ticket) =>
            ticket.feedback_type === "support" &&
            ["completed", "rejected"].includes(String(ticket.status || "").toLowerCase())
          )
          .map((ticket) => String(ticket.id))
      );
      const visibleNotifications = (notifications ?? []).filter((notification) => {
        const isSupportTicketAlert =
          String(notification.entity_type || "").toLowerCase() === "customer_feedback";
        return !(
          isSupportTicketAlert &&
          closedSupportTicketIds.has(String(notification.entity_id || ""))
        );
      });
      const [{ data: suppliers, error: suppliersError }, { data: supplierProducts, error: supplierProductsError },
        { data: orders, error: ordersError }, { data: fulfillmentRows, error: fulfillmentError },
        { count: userCount, error: userCountError },
        { count: orderCount, error: orderCountError }] = await Promise.all([
          admin.from("suppliers").select("id,name,contact_name,contact_phone,contact_email,notes,is_active,created_at,updated_at").order("name"),
          admin.from("supplier_products").select("id,supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,lead_time_hours,notes,input_schema,updated_at"),
          admin.from("orders").select("id,user_id,product_code,player_id,quantity,status,created_at,exchange_rate,unit_price_usd,unit_price_syp,total_price_usd,total_price_syp").order("created_at",{ascending:false}).limit(100),
          admin.from("order_fulfillment").select("order_id,supplier_id,supplier_reference,supplier_status,internal_notes,supplier_unit_cost,supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,updated_at"),
          admin.from("profiles").select("id",{count:"exact",head:true}),
          admin.from("orders").select("id",{count:"exact",head:true}),
        ]);
      if (suppliersError || supplierProductsError || ordersError || fulfillmentError || userCountError || orderCountError) {
        console.error("baran-admin: operations dashboard query failed",
          suppliersError?.message || supplierProductsError?.message || ordersError?.message ||
          fulfillmentError?.message || userCountError?.message || orderCountError?.message);
        return respond({ error: "Could not load store operations dashboard" }, 500);
      }
      // Exclude administrator accounts: this directory is for store customers only.
      const { data: adminRows, error: adminRowsError } = await admin.from("admin_users").select("user_id");
      if (adminRowsError) {
        console.error("baran-admin: administrator directory exclusion failed", adminRowsError.message);
        return respond({ error:"تعذر التحقق من حسابات الإدارة." },500);
      }
      const adminUserIds = new Set((adminRows ?? []).map((row) => row.user_id));
      // Load every customer in stable pages; do not silently cap the directory at 100.
      const customerProfiles: Array<{id:string;member_code:string|null;full_name:string|null;phone:string|null;created_at:string}> = [];
      const customerPageSize = 500;
      for (let from = 0; ; from += customerPageSize) {
        const { data: page, error: pageError } = await admin
          .from("profiles")
          .select("id,member_code,full_name,phone,created_at")
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, from + customerPageSize - 1);
        if (pageError) {
          console.error("baran-admin: customer directory query failed", pageError.message);
          return respond({ error:"تعذر تحميل قائمة الزبائن كاملة." },500);
        }
        customerProfiles.push(...(page ?? []).filter((profile) => !adminUserIds.has(profile.id)));
        if (!page || page.length < customerPageSize) break;
      }

      // Count registered push subscriptions per customer without exposing endpoint/key material.
      const pushSubscriptionCounts = new Map<string, number>();
      for (let from = 0; ; from += customerPageSize) {
        const { data: page, error: pushPageError } = await admin
          .from("baran_push_subscriptions")
          .select("user_id")
          .range(from, from + customerPageSize - 1);
        if (pushPageError) {
          console.error("baran-admin: customer push subscription lookup failed", pushPageError.message);
          return respond({ error: "تعذر تحميل حالات اشتراكات الإشعارات." }, 500);
        }
        for (const row of page ?? []) {
          if (!adminUserIds.has(row.user_id)) pushSubscriptionCounts.set(row.user_id, (pushSubscriptionCounts.get(row.user_id) ?? 0) + 1);
        }
        if (!page || page.length < customerPageSize) break;
      }
      const pushSubscribedCustomerCount = [...pushSubscriptionCounts.values()].filter(count => count > 0).length;
      // Read wallet rows in pages too, so accounts beyond the API row limit keep their balances.
      const customerWalletRows: Array<{user_id:string;balance_usd:number|string|null;balance_syp:number|string|null}> = [];
      for (let from = 0; ; from += customerPageSize) {
        const { data: page, error: walletPageError } = await admin
          .from("wallets")
          .select("user_id,balance_usd,balance_syp")
          .range(from, from + customerPageSize - 1);
        if (walletPageError) {
          console.error("baran-admin: customer wallet lookup failed", walletPageError.message);
          return respond({ error: "تعذر تحميل أرصدة الزبائن." }, 500);
        }
        customerWalletRows.push(...(page ?? []));
        if (!page || page.length < customerPageSize) break;
      }
      const customerWalletByUser = new Map(customerWalletRows.map((wallet) => [wallet.user_id, wallet]));
      // Build lifetime customer activity from every order page; this is analytics only.
      const customerOrderStats = new Map<string, { count:number; spendUsd:number; spendSyp:number; lastOrderAt:string|null }>();
      for (let from = 0; ; from += customerPageSize) {
        const { data: page, error: orderStatsError } = await admin
          .from("orders")
          .select("user_id,total_price_usd,total_price_syp,created_at")
          .order("created_at", { ascending: false })
          .range(from, from + customerPageSize - 1);
        if (orderStatsError) {
          console.error("baran-admin: customer order analytics failed", orderStatsError.message);
          return respond({ error:"تعذر تحميل إحصائيات نشاط الزبائن." },500);
        }
        for (const order of page ?? []) {
          const current = customerOrderStats.get(order.user_id) ?? { count:0, spendUsd:0, spendSyp:0, lastOrderAt:null };
          current.count += 1;
          current.spendUsd += Number(order.total_price_usd ?? 0);
          current.spendSyp += Number(order.total_price_syp ?? 0);
          if (!current.lastOrderAt && order.created_at) current.lastOrderAt = order.created_at;
          customerOrderStats.set(order.user_id,current);
        }
        if (!page || page.length < customerPageSize) break;
      }
      const { data: accountControlRows, error: accountControlError } = await admin
        .from("customer_account_controls").select("user_id,status,reason,banned_until,updated_at");
      if (accountControlError) {
        console.error("baran-admin: customer account controls failed", accountControlError.message);
        return respond({ error: "تعذر تحميل حالات حماية الحسابات." }, 500);
      }
      const accountControlsByUser = new Map((accountControlRows ?? []).map((row) => {
        const activeBan = row.status === "banned" &&
          (!row.banned_until || new Date(row.banned_until).getTime() > Date.now());
        return [row.user_id, activeBan ? row : { ...row, status: "active" }];
      }));
      const { data: customerPresenceRows, error: customerPresenceError } = await admin
        .from("customer_presence").select("user_id,last_seen_at").order("last_seen_at", { ascending: false });
      if (customerPresenceError) {
        console.error("baran-admin: customer presence lookup failed", customerPresenceError.message);
        return respond({ error: "تعذر تحميل آخر نشاط للعملاء." }, 500);
      }
      const customerLastSeenByUser = new Map<string, string>();
      for (const presence of customerPresenceRows ?? []) {
        if (!customerLastSeenByUser.has(presence.user_id) && presence.last_seen_at) {
          customerLastSeenByUser.set(presence.user_id, presence.last_seen_at);
        }
      }
      const { data: customerAdminNotes, error: customerAdminNotesError } = await admin
        .from("customer_admin_notes").select("user_id,note,updated_at,updated_by");
      const { data: customerVipRows, error: customerVipError } = await admin
        .from("customer_vip_tags").select("user_id,is_vip,updated_at,updated_by");
      if (customerVipError) {
        console.error("baran-admin: customer VIP tags failed", customerVipError.message);
        return respond({ error: "تعذر تحميل شارات VIP للعملاء." }, 500);
      }
      const customerVipByUser = new Map((customerVipRows ?? []).map((row) => [row.user_id, row]));
      if (customerAdminNotesError) {
        console.error("baran-admin: customer admin notes failed", customerAdminNotesError.message);
        return respond({ error: "تعذر تحميل الملاحظات الإدارية للعملاء." }, 500);
      }
      const customerNotesByUser = new Map((customerAdminNotes ?? []).map((row) => [row.user_id, row]));
      const customers = await Promise.all(customerProfiles.map(async (profile) => {
        const { data: authResult, error: authLookupError } = await admin.auth.admin.getUserById(profile.id);
        if (authLookupError) console.error("baran-admin: customer email lookup failed", authLookupError.message);
        const wallet = customerWalletByUser.get(profile.id);
        const activity = customerOrderStats.get(profile.id);
        const metadata = authResult?.user?.user_metadata ?? {};
        const identityData = authResult?.user?.identities?.find((identity) => identity.provider === "google")?.identity_data ?? {};
        const displayName = profile.full_name || metadata.full_name || metadata.name ||
          identityData.full_name || identityData.name || identityData.given_name || null;
        const avatarUrl = metadata.avatar_url || metadata.picture || metadata.avatar ||
          identityData.avatar_url || identityData.picture || null;
        return { ...profile, email:authResult?.user?.email ?? null,
          display_name:displayName,
          avatar_url:avatarUrl,
          last_sign_in_at:authResult?.user?.last_sign_in_at ?? null,
          last_activity_at:customerLastSeenByUser.get(profile.id) ?? authResult?.user?.last_sign_in_at ?? activity?.lastOrderAt ?? null,
          balance_usd:Number(wallet?.balance_usd ?? 0), balance_syp:Number(wallet?.balance_syp ?? 0),
          has_balance:Number(wallet?.balance_usd ?? 0) > 0 || Number(wallet?.balance_syp ?? 0) > 0,
          order_count:activity?.count ?? 0, lifetime_spend_usd:activity?.spendUsd ?? 0,
          lifetime_spend_syp:activity?.spendSyp ?? 0, last_order_at:activity?.lastOrderAt ?? null,
          admin_note:customerNotesByUser.get(profile.id)?.note ?? "",
          admin_note_updated_at:customerNotesByUser.get(profile.id)?.updated_at ?? null,
          is_vip:customerVipByUser.get(profile.id)?.is_vip === true,
          push_subscription_count:pushSubscriptionCounts.get(profile.id) ?? 0,
          vip_updated_at:customerVipByUser.get(profile.id)?.updated_at ?? null,
          account_control:accountControlsByUser.get(profile.id) ?? { status: "active", reason: null, banned_until: null } };
      }));
      const fulfillmentByOrder = new Map((fulfillmentRows ?? []).map((row) => [row.order_id, row]));
      const orderCustomers = await Promise.all((orders ?? []).map(async (item) => {
        const [{ data: authResult }, { data: profile }] = await Promise.all([
          admin.auth.admin.getUserById(item.user_id),
          admin.from("profiles").select("full_name,phone").eq("id",item.user_id).maybeSingle(),
        ]);
        return { ...item, customer_email: authResult?.user?.email ?? null,
          customer_name: profile?.full_name ?? null, customer_phone: profile?.phone ?? null,
          fulfillment: fulfillmentByOrder.get(item.id) ?? null };
      }));
      const { data: orderStatusCounts, error: orderStatusError } = await admin
        .from("orders").select("status");
      if (orderStatusError) return respond({ error: "Could not load order statistics" }, 500);
      const statusCounts = (orderStatusCounts ?? []).reduce((acc: Record<string,number>, row) => {
        acc[row.status] = (acc[row.status] ?? 0) + 1; return acc;
      }, {});
      const { count: unreadSupportCount, error: unreadSupportError } = await admin
        .from("customer_feedback")
        .select("id", { count: "exact", head: true })
        .eq("feedback_type", "support")
        .in("status", ["pending", "in_progress"])
        .is("admin_read_at", null);
      if (unreadSupportError) {
        console.error("baran-admin: unread support count failed", unreadSupportError.message);
        return respond({ error: "تعذر تحميل عدد تذاكر الدعم غير المقروءة." }, 500);
      }
      const { data: auditLog, error: auditLogError } = await admin
        .from("admin_audit_log").select("id,admin_id,action,entity_type,entity_id,details,created_at")
        .order("created_at",{ascending:false}).limit(100);
      if (auditLogError) return respond({ error:"Could not load administrator audit log" },500);
      const { data: customerSecurityEvents, error: customerSecurityEventsError } = await admin
        .from("customer_security_events")
        .select("id,user_id,actor_id,event_type,severity,details,created_at")
        .order("created_at", { ascending: false }).limit(100);
      if (customerSecurityEventsError) {
        console.error("baran-admin: customer security events failed", customerSecurityEventsError.message);
        return respond({ error: "تعذر تحميل سجل أحداث حماية العملاء." }, 500);
      }
      const { count: productCount, error: productCountError } = await admin
        .from("products").select("id",{count:"exact",head:true});
      const { count: supplierCount, error: supplierCountError } = await admin
        .from("suppliers").select("id",{count:"exact",head:true});
      const { data: supplierIntegration, error: supplierIntegrationError } = await admin.rpc(
        "baran_admin_supplier_integration_data", { p_admin_id: user.id },
      );
      if (supplierIntegrationError) {
        console.error("baran-admin: supplier integration data failed", supplierIntegrationError.message);
        return respond({ error: "تعذر تحميل إعدادات ربط المورد." }, 500);
      }
      if (productCountError || supplierCountError) return respond({ error: "Could not load catalogue statistics" }, 500);
      const [{ data: fxState, error: fxStateError }, { data: fxRows, error: fxRowsError }] = await Promise.all([
        admin.from("fx_rate_state").select("status,last_success_at").eq("id","main").maybeSingle(),
        admin.from("fx_rate_snapshots")
          .select("provider,sell_old,source_updated_at,fetched_at")
          .eq("city","damascus").eq("currency","USD")
          .in("provider",["Liraty","LiraScope"])
          .order("fetched_at",{ascending:false}).limit(10),
      ]);
      let liveMarketRate = 0;
      let liveSourcesFresh = false;
      let latestFxBatchAt: string | null = null;
      const fxStateUsable = ["success","rate_decrease_pending"].includes(String(fxState?.status ?? ""));
      if (!fxStateError && !fxRowsError && fxStateUsable && Array.isArray(fxRows) && fxRows.length) {
        latestFxBatchAt = String(fxRows[0]?.fetched_at ?? "");
        const batch = fxRows.filter((row) => String(row.fetched_at ?? "") === latestFxBatchAt);
        const fxFetchedAt = new Date(latestFxBatchAt).getTime();
        const fxLastSuccessAt = new Date(String(fxState?.last_success_at ?? "")).getTime();
        const now = Date.now();
        const providers = new Set(batch.map((row) => String(row.provider)));
        const sourceTimesValid = batch.every((row) => {
          const sourceUpdatedAt = new Date(String(row.source_updated_at ?? "")).getTime();
          return Number.isFinite(sourceUpdatedAt) && sourceUpdatedAt <= now + 5 * 60 * 1000 &&
            now - sourceUpdatedAt <= 24 * 60 * 60 * 1000;
        });
        const quotes = batch.map((row) => Number(row.sell_old));
        const average = quotes.length ? quotes.reduce((sum,value) => sum + value,0) / quotes.length : 0;
        const divergence = quotes.length === 2 && average > 0 ? Math.abs(quotes[0]-quotes[1])/average*100 : Infinity;
        liveSourcesFresh = Number.isFinite(fxFetchedAt) && fxFetchedAt <= now + 5 * 60 * 1000 &&
          now - fxFetchedAt <= 8 * 60 * 60 * 1000 &&
          Number.isFinite(fxLastSuccessAt) && fxLastSuccessAt >= fxFetchedAt &&
          fxLastSuccessAt <= now + 5 * 60 * 1000 && now - fxLastSuccessAt <= 8 * 60 * 60 * 1000 &&
          batch.length === 2 && providers.has("Liraty") && providers.has("LiraScope") &&
          sourceTimesValid && quotes.every((value) => Number.isFinite(value) && value > 0) &&
          Number.isFinite(divergence) && divergence <= 2;
        if (liveSourcesFresh) liveMarketRate = average;
      }
      const pricingFxEvidence = {
        live_market_exchange_rate: liveMarketRate,
        fx_state: fxState ?? null,
        live_sources_fresh: liveSourcesFresh,
        latest_fx_batch_at: latestFxBatchAt,
      };

      return respond({
        requests: enriched,
        notifications: visibleNotifications,
        feedback: feedbackEnriched,
        auto_support_queue: autoSupportQueue ?? [],
        finance: financeWithReport,
        treasury: treasury ?? { balances: [], entries: [] },
        products: products ?? [],
        customers,
        suppliers: suppliers ?? [],
        supplier_products: supplierProducts ?? [],
        supplier_integration: supplierIntegration ?? {},
        orders: orderCustomers,
        audit_log: auditLog ?? [],
        customer_security_events: customerSecurityEvents ?? [],
        stats: { users: userCount ?? 0, orders: orderCount ?? 0,
          products: productCount ?? 0, suppliers: supplierCount ?? 0,
          order_statuses: statusCounts, pending_orders: statusCounts.pending ?? 0,
          unread_support_tickets: unreadSupportCount ?? 0,
          push_subscribed_customers: pushSubscribedCustomerCount },
        recovery_audit: recoveryAudit ?? [],
        exchange_rate: Number(settings.exchange_rate),
        exchange_rate_updated_at: settings.updated_at,
        pricing_policy: {
          market_exchange_rate: Number(settings.market_exchange_rate),
          fx_buffer_percent: Number(settings.fx_buffer_percent),
          product_markup_percent: Number(settings.product_markup_percent),
          commercial_exchange_rate: Number(settings.market_exchange_rate),
          ...pricingFxEvidence,
          updated_at: settings.pricing_updated_at,
          updated_by: settings.pricing_updated_by,
        },
      });
    }

    if (req.method === "POST") {
      let body: {
        action?: string;
        club_enabled?: boolean;
        points_enabled?: boolean;
        ban_duration?: string;
        ban_reason?: string;
        request_id?: string;
        decision?: string;
        entry_type?: string;
        title?: string;
        product_name?: string;
        amount?: number;
        quantity?: number;
        unit_sale_price?: number;
        unit_cost_price?: number;
        currency?: string;
        treasury_entry_type?: string;
        reference?: string;
        notes?: string;
        product_id?: string;
        product_code?: string;
        category?: string;
        name?: string;
        description?: string;
        price_usd?: number | string | null;
        price_syp?: number | string | null;
        markup_percent?: number;
        is_active?: boolean;
        sort_order?: number;
        exchange_rate?: number;
        market_exchange_rate?: number;
        fx_buffer_percent?: number;
        product_markup_percent?: number;
        feedback_id?: string;
        feedback_status?: string;
        admin_reply?: string;
        search_query?: string;
        target_user_id?: string;
        display_name?: string;
        is_vip?: boolean;
        note?: string;
        verification_notes?: string;
        verified_facts?: string[];
        notification_id?: string;
        recipient_id?: string;
        supplier_id?: string;
        supplier_name?: string;
        contact_name?: string;
        contact_phone?: string;
        contact_email?: string;
        supplier_sku?: string;
        supplier_reference?: string;
        supplier_status?: string;
        internal_notes?: string;
        supplier_unit_cost?: number | null;
        supplier_cost_currency?: string;
        adapter_key?: string;
        api_base_url?: string | null;
        health_path?: string | null;
        balance_path?: string | null;
        create_order_path?: string | null;
        order_status_path?: string | null;
        auth_secret_name?: string | null;
        auth_header_name?: string;
        auth_prefix?: string;
        low_balance_threshold?: number;
        balance_currency?: string;
        integration_enabled?: boolean;
        failure_reason?: string;
        unit_cost?: number;
        lead_time_hours?: number;
        is_preferred?: boolean;
        order_id?: string;
        new_status?: string;
        customer_message?: string;
        points_delta?: number;
        notification_title?: string;
        notification_body?: string;
        audience_segment?: string;
        products?: any[];
        input_schema?: any;
      };
      try { body = await req.json(); } catch { return respond({ error: "Invalid JSON" }, 400); }

      if (body.action === "pricing_suggestion_approve") {
        const productId = typeof body.product_id === "string" ? body.product_id.trim() : "";
        const priceSyp = Number(body.price_syp);
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        if (!uuidPattern.test(productId) || !Number.isFinite(priceSyp) || priceSyp <= 0) {
          return respond({ error: "بيانات اعتماد سعر المنتج غير صحيحة." }, 400);
        }
        const { data: approval, error } = await admin.rpc("admin_approve_product_syp_price", {
          p_admin_id: user.id,
          p_product_id: productId,
          p_price_syp: Number(priceSyp.toFixed(2)),
        });
        if (error) {
          console.error("baran-admin: product SYP price approval failed", error.message);
          return respond({ error: error.message || "تعذر اعتماد سعر المنتج." }, error.code === "42501" ? 403 : 409);
        }
        if (!approval || approval.approved !== true || approval.activated !== false) {
          return respond({ error: "لم يؤكد الخادم اعتماد السعر دون تفعيل المنتج." }, 409);
        }
        return respond({ success: true, approval });
      }

      if (body.action === "baran_club_controls_update") {
        if (typeof body.club_enabled !== "boolean" || typeof body.points_enabled !== "boolean") {
          return respond({ error: "يجب تحديد حالة النادي والنقاط معاً." }, 400);
        }
        if (body.points_enabled) {
          return respond({ error: "النقاط مؤجلة في المرحلة الأولى؛ الإطلاق الحالي للمستويات فقط." }, 409);
        }
        const { data, error } = await admin.rpc("admin_set_baran_club_controls", {
          p_admin_id: user.id,
          p_club_enabled: body.club_enabled,
          p_points_enabled: body.points_enabled,
        });
        if (error) {
          console.error("baran-admin: BARAN CLUB controls update failed", error.message);
          return respond({ error: "تعذر حفظ إعدادات BARAN CLUB. لم يتم تأكيد التغيير." }, 500);
        }
        return respond({ success: true, controls: data });
      }

      if (body.action === "customer_admin_note_update") {
        const targetId = typeof body.target_user_id === "string" ? body.target_user_id : "";
        const note = typeof body.note === "string" ? body.note.trim() : "";
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        if (!uuidPattern.test(targetId) || note.length > 1000) {
          return respond({ error: "تحقق من معرّف العميل. الحد الأقصى للملاحظة 1000 حرف." }, 400);
        }
        const { data: targetAdmin, error: targetAdminError } = await admin.rpc("admin_is_user", { p_user_id: targetId });
        if (targetAdminError) return respond({ error: "تعذر التحقق من نوع الحساب المستهدف." }, 500);
        if (targetAdmin === true) return respond({ error: "لا يمكن إضافة ملاحظة إلى حساب إداري من مركز العملاء." }, 403);
        const { data: targetProfile, error: targetProfileError } = await admin.from("profiles")
          .select("id").eq("id", targetId).maybeSingle();
        if (targetProfileError) return respond({ error: "تعذر التحقق من حساب العميل." }, 500);
        if (!targetProfile) return respond({ error: "حساب العميل غير موجود." }, 404);
        let updatedAt: string | null = null;
        if (note) {
          const { data: savedNote, error: saveError } = await admin.from("customer_admin_notes").upsert({
            user_id: targetId, note, updated_by: user.id, updated_at: new Date().toISOString(),
          }, { onConflict: "user_id" }).select("user_id,note,updated_at").single();
          if (saveError) {
            console.error("baran-admin: customer note save failed", saveError.message);
            return respond({ error: "تعذر حفظ الملاحظة الإدارية." }, 500);
          }
          updatedAt = savedNote.updated_at;
        } else {
          const { error: deleteError } = await admin.from("customer_admin_notes").delete().eq("user_id", targetId);
          if (deleteError) {
            console.error("baran-admin: customer note delete failed", deleteError.message);
            return respond({ error: "تعذر حذف الملاحظة الإدارية." }, 500);
          }
        }
        const { error: auditError } = await admin.from("admin_audit_log").insert({
          admin_id: user.id, action: "customer_admin_note_update", entity_type: "customer", entity_id: targetId,
          details: { note_saved: Boolean(note), note_length: note.length },
        });
        if (auditError) {
          console.error("baran-admin: customer note audit failed", auditError.message);
          return respond({ error: "تم حفظ الملاحظة لكن تعذر تسجيل العملية في سجل الإدارة." }, 500);
        }
        return respond({ success: true, user_id: targetId, note: note || "", updated_at: updatedAt });
      }

      if (body.action === "customer_vip_update") {
        const targetId = typeof body.target_user_id === "string" ? body.target_user_id : "";
        const isVip = body.is_vip;
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        if (!uuidPattern.test(targetId) || typeof isVip !== "boolean") return respond({ error: "بيانات شارة VIP غير صحيحة." }, 400);
        const { data: targetAdmin, error: targetAdminError } = await admin.rpc("admin_is_user", { p_user_id: targetId });
        if (targetAdminError) return respond({ error: "تعذر التحقق من نوع الحساب المستهدف." }, 500);
        if (targetAdmin === true) return respond({ error: "لا يمكن منح شارة VIP لحساب إداري." }, 403);
        const { data: targetProfile, error: targetProfileError } = await admin.from("profiles").select("id").eq("id", targetId).maybeSingle();
        if (targetProfileError) return respond({ error: "تعذر التحقق من حساب العميل." }, 500);
        if (!targetProfile) return respond({ error: "حساب العميل غير موجود." }, 404);
        let newlyGrantedVip = false;
        if (isVip) {
          const { data: existingVip, error: existingVipError } = await admin.from("customer_vip_tags").select("is_vip").eq("user_id", targetId).maybeSingle();
          if (existingVipError) { console.error("baran-admin: VIP tag lookup failed", existingVipError.message); return respond({ error: "تعذر التحقق من عضوية VIP الحالية." }, 500); }
          newlyGrantedVip = existingVip?.is_vip !== true;
          const { error } = await admin.from("customer_vip_tags").upsert({ user_id: targetId, is_vip: true, updated_by: user.id, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
          if (error) { console.error("baran-admin: VIP tag save failed", error.message); return respond({ error: "تعذر حفظ شارة VIP." }, 500); }
        } else {
          const { error } = await admin.from("customer_vip_tags").delete().eq("user_id", targetId);
          if (error) { console.error("baran-admin: VIP tag delete failed", error.message); return respond({ error: "تعذر إزالة شارة VIP." }, 500); }
        }
        const { error: auditError } = await admin.from("admin_audit_log").insert({ admin_id: user.id, action: "customer_vip_update", entity_type: "customer", entity_id: targetId, details: { is_vip: isVip } });
        if (auditError) { console.error("baran-admin: VIP tag audit failed", auditError.message); return respond({ error: "تم تحديث الشارة لكن تعذر تسجيل العملية في سجل الإدارة." }, 500); }

        let notificationCreated = false;
        if (isVip && newlyGrantedVip) {
          const { error: notificationError } = await admin.from("baran_notifications").insert({
            recipient_id: targetId,
            audience: "customer",
            kind: "customer_vip",
            title: "👑 مبروك! أصبحت من عملاء VIP",
            body: "تمت ترقيتك إلى عضوية VIP في BARAN GAME. شكراً لثقتك بنا!",
            entity_type: "customer_vip",
            entity_id: targetId,
          });
          if (notificationError) {
            console.error("baran-admin: VIP notification creation failed", notificationError.message);
          } else {
            notificationCreated = true;
          }
        }
        return respond({ success: true, user_id: targetId, is_vip: isVip, notification_created: notificationCreated });
      }

      if (body.action === "customer_profile_update") {
        const targetId = typeof body.target_user_id === "string" ? body.target_user_id : "";
        const displayName = typeof body.display_name === "string" ? body.display_name.trim().replace(/\s+/g, " ") : "";
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        if (!uuidPattern.test(targetId) || displayName.length < 2 || displayName.length > 60) {
          return respond({ error: "الاسم يجب أن يكون بين حرفين و60 حرفاً." }, 400);
        }
        const { data: targetAdmin, error: targetAdminError } = await admin.rpc("admin_is_user", { p_user_id: targetId });
        if (targetAdminError) return respond({ error: "تعذر التحقق من نوع الحساب المستهدف." }, 500);
        if (targetAdmin === true) return respond({ error: "لا يمكن تعديل اسم حساب إداري من مركز العملاء." }, 403);
        const { data: updatedProfile, error: profileUpdateError } = await admin
          .from("profiles").update({ full_name: displayName }).eq("id", targetId)
          .select("id,full_name").maybeSingle();
        if (profileUpdateError) {
          console.error("baran-admin: customer profile name update failed", profileUpdateError.message);
          return respond({ error: "تعذر حفظ اسم العميل." }, 500);
        }
        if (!updatedProfile) return respond({ error: "حساب العميل غير موجود." }, 404);
        const { error: auditError } = await admin.from("admin_audit_log").insert({
          admin_id: user.id, action: "customer_name_update", entity_type: "customer", entity_id: targetId,
          details: { full_name: displayName },
        });
        if (auditError) {
          console.error("baran-admin: customer name audit failed", auditError.message);
          return respond({ error: "تم حفظ الاسم، لكن تعذر تسجيل العملية في سجل الإدارة." }, 500);
        }
        return respond({ success: true, user_id: targetId, full_name: updatedProfile.full_name });
      }

      if (body.action === "customer_account_ban") {
        const targetId = body.target_user_id ?? "";
        const reason = typeof body.ban_reason === "string" ? body.ban_reason.trim() : "";
        const duration = body.ban_duration ?? "24h";
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        const allowedDurations = new Set(["1h","24h","7d","30d","permanent","none"]);
        if (!uuidPattern.test(targetId) || !allowedDurations.has(duration) ||
            (duration !== "none" && (reason.length < 5 || reason.length > 500))) {
          return respond({ error: "حدد حساباً صحيحاً وسبباً واضحاً ومدة حظر صالحة." }, 400);
        }
        const { data: targetAdmin, error: targetAdminError } = await admin.rpc("admin_is_user", { p_user_id: targetId });
        if (targetAdminError) return respond({ error: "تعذر التحقق من نوع الحساب المستهدف." }, 500);
        if (targetAdmin === true) return respond({ error: "لا يمكن حظر حساب إداري من مركز العملاء." }, 403);
        const banDuration = duration === "none" ? "none" :
          duration === "permanent" ? "876000h" :
          duration === "1h" ? "1h" : duration === "24h" ? "24h" :
          duration === "7d" ? "168h" : "720h";
        const { data: targetUser, error: targetLookupError } = await admin.auth.admin.getUserById(targetId);
        if (targetLookupError || !targetUser?.user) return respond({ error: "حساب العميل غير موجود." }, 404);
        const { data: previousControl, error: previousControlError } = await admin.from("customer_account_controls")
          .select("user_id,status,reason,banned_until,updated_by,updated_at")
          .eq("user_id", targetId).maybeSingle();
        if (previousControlError) return respond({ error: "تعذر قراءة حالة الحماية السابقة." }, 500);
        const bannedUntil = duration === "none" || duration === "permanent" ? null : new Date(Date.now() +
          (duration === "1h" ? 3600000 : duration === "24h" ? 86400000 :
           duration === "7d" ? 604800000 : 2592000000)).toISOString();
        const nextControl = {
          user_id: targetId, status: duration === "none" ? "active" : "banned",
          reason: duration === "none" ? null : reason, banned_until: bannedUntil,
          updated_by: user.id, updated_at: new Date().toISOString(),
        };
        // Save the server-side deny state first so an old JWT is blocked during the Auth update.
        const { error: controlError } = await admin.from("customer_account_controls")
          .upsert(nextControl, { onConflict: "user_id" });
        if (controlError) {
          console.error("baran-admin: customer control save failed", controlError.message);
          return respond({ error: "تعذر حفظ حالة حماية الحساب؛ لم يتم تغيير جلسة الدخول." }, 500);
        }
        const { data: authUpdate, error: authUpdateError } = await admin.auth.admin.updateUserById(targetId, {
          ban_duration: banDuration,
        });
        if (authUpdateError) {
          console.error("baran-admin: customer ban auth sync failed", authUpdateError.message);
          if (previousControl) {
            const { error: rollbackError } = await admin.from("customer_account_controls")
              .upsert(previousControl, { onConflict: "user_id" });
            if (rollbackError) console.error("baran-admin: customer ban rollback failed", rollbackError.message);
          } else {
            const { error: rollbackError } = await admin.from("customer_account_controls")
              .delete().eq("user_id", targetId);
            if (rollbackError) console.error("baran-admin: customer ban rollback failed", rollbackError.message);
          }
          await admin.from("customer_security_events").insert({
            user_id: targetId, actor_id: user.id, event_type: "customer_ban_auth_sync_failed",
            severity: "critical", details: { requested_duration: duration, error: authUpdateError.message.slice(0, 300) },
          });
          return respond({ error: "تعذر مزامنة الحظر مع تسجيل الدخول. تم التراجع عن تغيير الحالة؛ تحقق من سجل الحماية." }, 500);
        }
        const { error: securityEventError } = await admin.from("customer_security_events").insert({
          user_id: targetId, actor_id: user.id,
          event_type: duration === "none" ? "customer_unbanned" : "customer_banned",
          severity: duration === "none" ? "info" : "warning",
          details: { duration, reason: duration === "none" ? null : reason },
        });
        const { error: auditInsertError } = await admin.from("admin_audit_log").insert({
          admin_id: user.id, action: duration === "none" ? "customer_unban" : "customer_ban",
          entity_type: "customer", entity_id: targetId,
          details: { duration, reason: duration === "none" ? null : reason },
        });
        if (securityEventError || auditInsertError) {
          console.error("baran-admin: ban audit write failed", securityEventError?.message || auditInsertError?.message);
          return respond({ error: "تم تغيير حالة الحظر، لكن تعذر حفظ سجل التدقيق كاملاً. راجع سجلات الإدارة." }, 500);
        }
        return respond({ success: true, user_id: targetId, status: duration === "none" ? "active" : "banned",
          banned_until: bannedUntil, auth_user_updated: Boolean(authUpdate?.user) });
      }

      if (body.action === "admin_check") return respond({ success: true });


      if (body.action === "notification_read") {
        const id = body.notification_id;
        if (typeof id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
          return respond({ error: "معرّف التنبيه غير صحيح." }, 400);
        }
        const { data: updated, error: readError } = await admin.from("baran_notifications")
          .update({ read_at: new Date().toISOString() })
          .eq("id", id).eq("recipient_id", user.id).eq("audience", "admin").is("read_at", null)
          .select("id,read_at").maybeSingle();
        if (readError) {
          console.error("baran-admin: notification read update failed", readError.message);
          return respond({ error: "تعذر تحديث التنبيه." }, 500);
        }
        return respond({ notification: updated ?? null, success: true });
      }

      if (body.action === "push_delivery_stats") {
        const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
        const { data: deliveries, error: deliveryError } = await admin
          .from("baran_push_delivery_logs")
          .select("status,attempt_count,http_status,error_code,last_error,created_at,updated_at,sent_at")
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(1000);
        if (deliveryError) {
          console.error("baran-admin: push delivery report failed", deliveryError.message);
          return respond({ error: "تعذر تحميل سجل إرسال الإشعارات." }, 500);
        }
        const rows = deliveries || [];
        const stats = {
          total: rows.length,
          sent: rows.filter((row) => row.status === "sent").length,
          failed: rows.filter((row) => row.status === "failed").length,
          processing: rows.filter((row) => row.status === "processing").length,
          expired: rows.filter((row) => row.status === "expired").length,
          attempts: rows.reduce((sum, row) => sum + Number(row.attempt_count || 0), 0),
          last_updated: rows[0]?.updated_at || null
        };
        return respond({ success: true, period_days: 7, stats, recent: rows.slice(0, 12) });
      }

      if (body.action === "notification_customer_search") {
        const query = typeof body.search_query === "string" ? body.search_query.trim() : "";
        if (query.length < 3 || query.length > 120) return respond({ error: "اكتب 3 أحرف أو أرقام على الأقل للبحث." }, 400);
        const safeQuery = query.replace(/[%,().]/g, " ").replace(/\s+/g, " ").trim();
        if (safeQuery.length < 3) return respond({ error: "عبارة البحث غير صالحة." }, 400);
        const { data: profiles, error: profileError } = await admin.from("profiles")
          .select("id,full_name,phone,member_code")
          .or("full_name.ilike.%" + safeQuery + "%,phone.ilike.%" + safeQuery + "%,member_code.ilike.%" + safeQuery + "%")
          .order("created_at", { ascending: false }).limit(10);
        if (profileError) {
          console.error("baran-admin: notification customer search failed", profileError.message);
          return respond({ error: "تعذر البحث عن حسابات الزبائن." }, 500);
        }
        const { data: adminRows, error: adminRowsError } = await admin.from("admin_users").select("user_id");
        if (adminRowsError) return respond({ error: "تعذر التحقق من حسابات الإدارة." }, 500);
        const adminIds = new Set((adminRows ?? []).map((row) => row.user_id));
        const customers = (profiles ?? []).filter((profile) => !adminIds.has(profile.id))
          .map((profile) => ({ id: profile.id, full_name: profile.full_name ?? null, phone: profile.phone ?? null, member_code: profile.member_code ?? null }));
        return respond({ success: true, customers });
      }

      if (body.action === "send_targeted_notification") {
        const recipientId = typeof body.recipient_id === "string" ? body.recipient_id.trim() : "";
        const title = typeof body.notification_title === "string" ? body.notification_title.trim() : "";
        const message = typeof body.notification_body === "string" ? body.notification_body.trim() : "";
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recipientId)) {
          return respond({ error: "حساب المستلم غير صالح." }, 400);
        }
        if (title.length < 3 || title.length > 100 || message.length < 5 || message.length > 500) {
          return respond({ error: "عنوان الإشعار من 3 إلى 100 حرف، ونصه من 5 إلى 500 حرف." }, 400);
        }
        const { data: recipient, error: recipientError } = await admin.from("profiles")
          .select("id,full_name").eq("id", recipientId).maybeSingle();
        if (recipientError) return respond({ error: "تعذر التحقق من حساب المستلم." }, 500);
        if (!recipient) return respond({ error: "لم يتم العثور على حساب المستلم." }, 404);
        const { data: recipientAdmin, error: recipientAdminError } = await admin.from("admin_users")
          .select("user_id").eq("user_id", recipientId).maybeSingle();
        if (recipientAdminError) return respond({ error: "تعذر التحقق من صلاحيات المستلم." }, 500);
        if (recipientAdmin) return respond({ error: "لا يمكن إرسال إشعار العملاء إلى حساب إداري." }, 400);
        const { error: insertError } = await admin.from("baran_notifications").insert({
          recipient_id: recipientId, audience: "customer", kind: "store_announcement",
          title, body: message, entity_type: null, entity_id: null,
        });
        if (insertError) {
          console.error("baran-admin: targeted notification insert failed", insertError.message);
          return respond({ error: "تعذر تسجيل الإشعار للمستلم." }, 500);
        }
        await admin.from("admin_audit_log").insert({
          admin_id: user.id, action: "send_targeted_notification",
          entity_type: "baran_notifications",
          details: { title, recipient_id: recipientId },
        });
        return respond({ success: true, sent_to: 1, recipient_id: recipientId });
      }

      if (body.action === "broadcast_announcement") {
        const title = typeof body.notification_title === "string" ? body.notification_title.trim() : "";
        const message = typeof body.notification_body === "string" ? body.notification_body.trim() : "";
        const segment = typeof body.audience_segment === "string" ? body.audience_segment : "all";
        const allowedSegments = ["all","pubg","freefire","jawaker","ai","vpn","gift_card","app"];
        if (title.length < 3 || title.length > 100 || message.length < 5 || message.length > 500) {
          return respond({ error: "عنوان الإعلان من 3 إلى 100 حرف، ونصه من 5 إلى 500 حرف." }, 400);
        }
        if (!allowedSegments.includes(segment)) return respond({ error: "فئة المستلمين غير صالحة." }, 400);
        let recipientIds: string[] = [];
        if (segment === "all") {
          const { data: adminRows, error: adminRowsError } = await admin.from("admin_users").select("user_id");
          if (adminRowsError) return respond({ error: "تعذر التحقق من حسابات الإدارة." }, 500);
          const adminIds = new Set((adminRows ?? []).map((row) => row.user_id));
          for (let offset = 0; offset < 100000; offset += 1000) {
            const { data: profiles, error: profilesError } = await admin.from("profiles")
              .select("id").order("id").range(offset, offset + 999);
            if (profilesError) {
              console.error("baran-admin: announcement recipients failed", profilesError.message);
              return respond({ error: "تعذر تحميل قائمة الزبائن." }, 500);
            }
            recipientIds.push(...(profiles ?? []).filter((profile) => !adminIds.has(profile.id)).map((profile) => profile.id));
            if (!profiles || profiles.length < 1000) break;
          }
        } else {
          const { data: products, error: productsError } = await admin.from("products")
            .select("product_code,category").eq("is_active", true);
          if (productsError) return respond({ error: "تعذر تحديد منتجات الفئة المطلوبة." }, 500);
          const productCodes = (products ?? []).filter((product) => {
            const code = String(product.product_code || "").toUpperCase();
            if (segment === "pubg") return code.startsWith("PUBG_");
            if (segment === "freefire") return code.startsWith("FREEFIRE_");
            if (segment === "jawaker") return code.startsWith("JAWAKER_");
            return product.category === segment;
          }).map((product) => product.product_code);
          if (productCodes.length) {
            const matchedUsers = new Set<string>();
            for (let offset = 0; offset < 100000; offset += 1000) {
              const { data: orders, error: ordersError } = await admin.from("orders")
                .select("user_id,product_code").in("product_code", productCodes)
                .order("created_at", { ascending: false }).order("id", { ascending: true }).range(offset, offset + 999);
              if (ordersError) return respond({ error: "تعذر تحديد الزبائن المهتمين بهذه الفئة." }, 500);
              for (const order of orders ?? []) if (order.user_id) matchedUsers.add(order.user_id);
              if (!orders || orders.length < 1000) break;
            }
            recipientIds = [...matchedUsers];
          }
        }
        const recipients = [...new Set(recipientIds)].map((recipient_id) => ({
          recipient_id, audience: "customer", kind: "store_announcement",
          title, body: message, entity_type: null, entity_id: null,
        }));
        if (!recipients.length) return respond({ success: true, sent_to: 0, segment });
        for (let offset = 0; offset < recipients.length; offset += 500) {
          const { error: insertError } = await admin.from("baran_notifications").insert(recipients.slice(offset, offset + 500));
          if (insertError) {
            console.error("baran-admin: announcement insert failed", insertError.message);
            return respond({ error: "تعذر إرسال الإعلان بالكامل. راجع سجل الإدارة قبل إعادة المحاولة لتجنب التكرار." }, 500);
          }
        }
        await admin.from("admin_audit_log").insert({
          admin_id: user.id, action: "broadcast_announcement",
          entity_type: "baran_notifications",
          details: { title, recipients: recipients.length, segment },
        });
        return respond({ success: true, sent_to: recipients.length, segment });
      }

      if (body.action === "recovery_search") {
        const query = typeof body.search_query === "string" ? body.search_query.trim() : "";
        if (query.length < 3 || query.length > 120) return respond({ error: "اكتب 3 أحرف على الأقل للبحث عن الزبون." }, 400);
        let candidates: Array<{ id: string; full_name?: string | null; phone?: string | null; created_at?: string | null }> = [];
        if (query.includes("@")) {
          const { data: usersPage, error: usersError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
          if (usersError) return respond({ error: "تعذر البحث عن الحساب." }, 500);
          const match = (usersPage.users ?? []).find((item) => (item.email ?? "").toLowerCase() === query.toLowerCase());
          if (match) {
            const { data: profile } = await admin.from("profiles").select("id,full_name,phone,created_at").eq("id", match.id).maybeSingle();
            candidates = [profile ?? { id: match.id, full_name: null, phone: null, created_at: match.created_at }];
          }
        } else {
          const safeQuery = query.replace(/[%,().]/g, " ").replace(/\s+/g, " ").trim();
          if (safeQuery.length < 3) return respond({ error: "عبارة البحث غير صالحة." }, 400);
          const { data: profiles, error: profileError } = await admin.from("profiles")
            .select("id,full_name,phone,created_at")
            .or("full_name.ilike.%" + safeQuery + "%,phone.ilike.%" + safeQuery + "%")
            .order("created_at", { ascending: false }).limit(10);
          if (profileError) return respond({ error: "تعذر البحث عن حسابات الزبائن." }, 500);
          candidates = profiles ?? [];
        }
        const enrichedCandidates = await Promise.all(candidates.map(async (candidate) => {
          const [{ data: authResult }, { data: orders }, { data: deposits }] = await Promise.all([
            admin.auth.admin.getUserById(candidate.id),
            admin.from("orders").select("id,product_code,player_id,quantity,status,created_at,total_price_usd,total_price_syp")
              .eq("user_id", candidate.id).order("created_at", { ascending: false }).limit(5),
            admin.from("deposit_requests").select("amount,currency,transfer_reference,status,created_at")
              .eq("user_id", candidate.id).order("created_at", { ascending: false }).limit(5),
          ]);
          return { id: candidate.id, full_name: candidate.full_name ?? null, phone: candidate.phone ?? null,
            created_at: candidate.created_at ?? null, customer_email: authResult?.user?.email ?? null,
            orders: orders ?? [], deposits: deposits ?? [] };
        }));
        return respond({ customers: enrichedCandidates });
      }

      if (body.action === "recovery_send_reset") {
        const targetId = body.target_user_id;
        const notes = typeof body.verification_notes === "string" ? body.verification_notes.trim() : "";
        const allowedFacts = ["old_transfer_reference","previous_order_details","player_id","deposit_amount_date","account_creation_details"];
        const facts = Array.isArray(body.verified_facts)
          ? [...new Set(body.verified_facts.filter((fact): fact is string => typeof fact === "string" && allowedFacts.includes(fact)))]
          : [];
        if (typeof targetId !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId) ||
            notes.length < 30 || notes.length > 2000 || facts.length < 2) {
          return respond({ error: "يلزم تحديد الحساب وتوثيق ملاحظات التحقق واختيار حقيقتين مستقلتين على الأقل." }, 400);
        }
        const { data: targetData, error: targetError } = await admin.auth.admin.getUserById(targetId);
        const target = targetData?.user;
        if (targetError || !target?.email) return respond({ error: "لم يتم العثور على حساب ببريد مسجل." }, 404);
        const { data: recentReset, error: recentError } = await admin.from("account_recovery_audit")
          .select("created_at").eq("target_user_id", targetId).eq("action", "password_reset_sent")
          .order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (recentError) return respond({ error: "تعذر التحقق من سجل الاستعادة." }, 500);
        if (recentReset && Date.now() - new Date(recentReset.created_at).getTime() < 60_000) {
          return respond({ error: "تم إرسال رابط لهذا الحساب مؤخراً. انتظر دقيقة قبل إعادة الإرسال." }, 429);
        }
        const redirectTo = "https://baran-game.pages.dev/";
        const { error: resetError } = await userClient.auth.resetPasswordForEmail(target.email, { redirectTo });
        if (resetError) {
          console.error("baran-admin: password reset email failed", resetError.message);
          return respond({ error: "تعذر إرسال رابط الاستعادة إلى البريد المسجل." }, 502);
        }
        const { data: auditRow, error: auditError } = await admin.from("account_recovery_audit").insert({
          target_user_id: targetId, admin_id: user.id, action: "password_reset_sent", target_email: target.email,
          verified_facts: facts, verification_notes: notes,
        }).select("id,created_at,target_email,verified_facts,verification_notes").single();
        if (auditError) {
          console.error("baran-admin: recovery audit insert failed", auditError.message);
          return respond({ error: "أُرسل الرابط لكن تعذر حفظ سجل التدقيق. راجع سجل الوظيفة قبل إعادة الإرسال." }, 500);
        }
        return respond({ recovery: auditRow, message: "تم إرسال رابط إعادة التعيين إلى البريد المسجل." });
      }

      if (body.action === "feedback_mark_read") {
        const id = body.feedback_id;
        if (typeof id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
          return respond({ error: "معرّف تذكرة الدعم غير صحيح." }, 400);
        }
        const { data: updated, error: readError } = await admin.from("customer_feedback")
          .update({ admin_read_at: new Date().toISOString() })
          .eq("id", id).eq("feedback_type", "support").is("admin_read_at", null)
          .select("id,admin_read_at").maybeSingle();
        if (readError) {
          console.error("baran-admin: support ticket read update failed", readError.message);
          return respond({ error: "تعذر تحديد تذكرة الدعم كمقروءة." }, 500);
        }
        return respond({ success: true, feedback: updated ?? null });
      }

      if (body.action === "support_ticket_delete") {
        const id = body.feedback_id;
        if (typeof id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
          return respond({ error: "معرّف تذكرة الدعم غير صحيح." }, 400);
        }
        const { data: deleted, error: deleteError } = await admin.rpc("admin_delete_support_ticket", {
          p_admin_id: user.id,
          p_feedback_id: id,
        });
        if (deleteError) {
          console.error("baran-admin: support ticket delete failed", deleteError.message, deleteError.code);
          const status = deleteError.code === "P0002" ? 404 : deleteError.code === "42501" ? 403 : 500;
          return respond({ error: status === 404 ? "تذكرة الدعم غير موجودة." :
            status === 403 ? "صلاحية المدير غير كافية." : "تعذر حذف تذكرة الدعم." }, status);
        }
        return respond({ success: true, deleted });
      }

      if (body.action === "feedback_update") {
        const id = body.feedback_id;
        const nextStatus = body.feedback_status;
        const reply = typeof body.admin_reply === "string" ? body.admin_reply.trim() : "";
        if (typeof id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
            typeof nextStatus !== "string" || reply.length > 2000) {
          return respond({ error: "بيانات تحديث الرسالة غير صحيحة." }, 400);
        }
        const { data: updated, error: updateError } = await admin.rpc("admin_update_customer_feedback", {
          p_admin_id: user.id,
          p_feedback_id: id,
          p_status: nextStatus,
          p_reply: reply,
        });
        if (updateError) {
          console.error("baran-admin: feedback transaction failed", updateError.message, updateError.code);
          const status = updateError.code === "P0002" ? 404 :
            updateError.code === "42501" ? 403 :
            updateError.code === "22023" ? 400 : 500;
          return respond({ error: status === 404 ? "الرسالة غير موجودة." :
            status === 403 ? "صلاحية المدير غير كافية." :
            status === 400 ? "حالة غير مناسبة لنوع الرسالة أو بيانات غير صحيحة." :
            "تعذر حفظ الرد وتسجيل العملية." }, status);
        }
        return respond({ feedback: updated, notification_created: updated?.notification_created === true, audit_logged: true });
      }

      if (body.action === "pricing_policy_update") {
        const productMarkup = body.product_markup_percent;
        if (typeof productMarkup !== "number" || !Number.isFinite(productMarkup) || productMarkup < 0 || productMarkup > 100) {
          return respond({ error: "تحقق من هامش الربح الافتراضي للاقتراحات." }, 400);
        }
        // The retained RPC signature includes legacy FX arguments, but the new
        // server function ignores them and updates only the suggestion markup.
        // Pass neutral values so the admin path no longer reads or depends on
        // the retired protected-rate settings.
        const { data: pricingPolicy, error: pricingPolicyError } = await admin.rpc("admin_update_pricing_policy", {
          p_admin_id: user.id,
          p_market_exchange_rate: 0,
          p_fx_buffer_percent: 0,
          p_product_markup_percent: productMarkup,
        });
        if (pricingPolicyError) {
          console.error("baran-admin: pricing policy update failed", pricingPolicyError.message);
          return respond({ error: pricingPolicyError.message || "تعذر حفظ سياسة التسعير." }, 400);
        }
        return respond({ pricing_policy: pricingPolicy });
      }

      if (body.action === "pricing_suggestion_approve") {
        const productId = typeof body.product_id === "string" ? body.product_id : "";
        const priceSyp = body.price_syp;
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(productId) ||
            typeof priceSyp !== "number" || !Number.isFinite(priceSyp) || priceSyp <= 0 || priceSyp > 1000000000000) {
          return respond({ error: "بيانات اعتماد سعر البيع غير صحيحة." }, 400);
        }
        const { data: approval, error: approvalError } = await admin.rpc("admin_approve_product_syp_price", {
          p_admin_id: user.id,
          p_product_id: productId,
          p_price_syp: priceSyp,
        });
        if (approvalError) {
          console.error("baran-admin: SYP price suggestion approval failed", approvalError.message);
          return respond({ error: approvalError.message || "تعذر اعتماد سعر البيع المقترح." }, 409);
        }
        return respond({ approval });
      }

      if (body.action === "exchange_rate_update") {
        const rate = body.exchange_rate;
        if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0 || rate > 100000000) {
          return respond({ error: "أدخل سعر صرف صحيحاً أكبر من صفر." }, 400);
        }
        const { data: settings, error: rateError } = await admin
          .from("store_settings")
          .update({ exchange_rate: rate, updated_at: new Date().toISOString(), updated_by: user.id })
          .eq("id", "main")
          .select("exchange_rate,updated_at")
          .single();
        if (rateError) {
          console.error("baran-admin: exchange rate update failed", rateError.message);
          return respond({ error: "تعذر تحديث سعر الصرف." }, 400);
        }
        return respond({ exchange_rate: Number(settings.exchange_rate), updated_at: settings.updated_at });
      }

      if (body.action === "product_bulk_save") {
        if (!Array.isArray(body.products) || body.products.length < 1 || body.products.length > 30) {
          return respond({ error: "أرسل من 1 إلى 30 منتجاً." }, 400);
        }
        const categories = ["game", "ai", "vpn", "gift_card", "app"];
        const { data: settings, error: settingsError } = await admin
          .from("store_settings").select("exchange_rate").eq("id", "main").single();
        if (settingsError) return respond({ error: "تعذر قراءة سعر الصرف الحالي." }, 500);
        const results: Array<{ product_code: string; status: string; name?: string }> = [];
        for (const item of body.products) {
          const code = typeof item?.product_code === "string" ? item.product_code.trim().toUpperCase() : "";
          const name = typeof item?.name === "string" ? item.name.trim() : "";
          const description = typeof item?.description === "string" ? item.description.trim() : "";
          const category = item?.category;
          const sortOrder = item?.sort_order ?? 100;
          if (!/^[A-Z0-9][A-Z0-9_-]{1,59}$/.test(code) || name.length < 2 || name.length > 120 ||
              description.length > 500 || !categories.includes(category) ||
              !Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
            results.push({ product_code: code || "غير معروف", status: "invalid" });
            continue;
          }
          const { data: existing, error: lookupError } = await admin.from("products")
            .select("product_code").eq("product_code", code).maybeSingle();
          if (lookupError) {
            results.push({ product_code: code, status: "error" });
            continue;
          }
          if (existing) {
            results.push({ product_code: code, status: "skipped_duplicate", name });
            continue;
          }
          const { error: insertError } = await admin.from("products").insert({
            product_code: code, category, name, description,
            price_usd: null, price_syp: null, is_active: false,
            sort_order: sortOrder, updated_at: new Date().toISOString()
          });
          results.push({ product_code: code, status: insertError ? "error" : "created", name });
          if (insertError) console.error("baran-admin: bulk product insert failed", code, insertError.message);
        }
        const created = results.filter((x) => x.status === "created").length;
        const skipped = results.filter((x) => x.status === "skipped_duplicate").length;
        const failed = results.filter((x) => x.status !== "created" && x.status !== "skipped_duplicate").length;
        return respond({ results, created, skipped, failed, exchange_rate: Number(settings.exchange_rate) });
      }

      if (body.action === "product_save") {
        const categories = ["game", "ai", "vpn", "gift_card", "app"];
        const code = typeof body.product_code === "string" ? body.product_code.trim().toUpperCase() : "";
        const name = typeof body.name === "string" ? body.name.trim() : "";
        const description = typeof body.description === "string" ? body.description.trim() : "";
        const usd = body.price_usd === null || body.price_usd === undefined || body.price_usd === "" ? null : body.price_usd;
        const hasExplicitSyp = body.price_syp !== undefined && body.price_syp !== null && body.price_syp !== "";
        const explicitSyp = hasExplicitSyp ? Number(body.price_syp) : null;
        const markupPercent = body.markup_percent === undefined ? 4 : Number(body.markup_percent);
        const sortOrder = body.sort_order ?? 100;
        if (body.product_id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.product_id)) {
          return respond({ error: "معرّف المنتج غير صحيح." }, 400);
        }
        if (explicitSyp !== null && (!Number.isFinite(explicitSyp) || explicitSyp <= 0 || explicitSyp > 1000000000000)) {
          return respond({ error: "أدخل سعر بيع صحيحاً بالليرة السورية." }, 400);
        }
        let syp: number | null = explicitSyp;
        if (!hasExplicitSyp && body.product_id) {
          const { data: existingProduct, error: existingProductError } = await admin.from("products")
            .select("price_syp").eq("id", body.product_id).maybeSingle();
          if (existingProductError || !existingProduct) {
            return respond({ error: "تعذر قراءة سعر البيع المحفوظ للمنتج." }, 404);
          }
          syp = existingProduct.price_syp === null ? null : Number(existingProduct.price_syp);
          if (syp === null || !Number.isFinite(syp) || syp <= 0) {
            return respond({ error: "المنتج لا يملك سعر بيع محفوظاً؛ أدخل سعره بالليرة قبل الحفظ." }, 409);
          }
        } else if (!hasExplicitSyp && !body.product_id) {
          return respond({ error: "أدخل سعر البيع بالليرة السورية قبل إنشاء المنتج؛ لا نشتق سعر البيع من سعر الدولار." }, 409);
        }
        if (!/^[A-Z0-9][A-Z0-9_-]{1,59}$/.test(code)) {
          return respond({ error: "رمز المنتج يجب أن يكون من 2 إلى 60 حرفاً إنجليزياً أو رقماً." }, 400);
        }
        if (!categories.includes(body.category ?? "")) return respond({ error: "اختر تصنيفاً صحيحاً." }, 400);
        if (name.length < 2 || name.length > 120 || description.length > 500) {
          return respond({ error: "تحقق من اسم المنتج والوصف." }, 400);
        }
        if ((usd !== null && (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0 || usd > 100000000)) ||
            !Number.isFinite(markupPercent) || markupPercent < 0 || markupPercent > 100 ||
            !Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
          return respond({ error: "إذا توفر السعر فأدخل قيمة صحيحة أكبر من صفر، وتحقق من ترتيب العرض." }, 400);
        }
        const values = {
          product_code: code,
          category: body.category,
          name,
          description,
          price_usd: usd,
          price_syp: syp,
          markup_percent: markupPercent,
          is_active: body.is_active !== false,
          sort_order: sortOrder,
          updated_at: new Date().toISOString(),
        };
        let saved;
        let saveError;
        if (body.product_id) {
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.product_id)) {
            return respond({ error: "معرّف المنتج غير صحيح." }, 400);
          }
          const result = await admin.from("products").update(values).eq("id", body.product_id)
            .select("id,product_code,category,name,description,price_usd,price_syp,markup_percent,is_active,sort_order,created_at,updated_at").single();
          saved = result.data;
          saveError = result.error;
        } else {
          const result = await admin.from("products").insert(values)
            .select("id,product_code,category,name,description,price_usd,price_syp,markup_percent,is_active,sort_order,created_at,updated_at").single();
          saved = result.data;
          saveError = result.error;
        }
        if (saveError) {
          console.error("baran-admin: product save failed", saveError.message);
          const duplicate = saveError.code === "23505";
          return respond({ error: duplicate ? "رمز المنتج مستخدم مسبقاً." : "تعذر حفظ المنتج." }, duplicate ? 409 : 400);
        }
        return respond({ product: saved });
      }

      if (body.action === "product_status") {
        if (typeof body.product_id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.product_id) ||
            typeof body.is_active !== "boolean") {
          return respond({ error: "بيانات حالة المنتج غير صحيحة." }, 400);
        }
        const { data: updated, error: statusError } = await admin.from("products")
          .update({ is_active: body.is_active, updated_at: new Date().toISOString() })
          .eq("id", body.product_id)
          .select("id,is_active")
          .single();
        if (statusError) {
          console.error("baran-admin: product status failed", statusError.message);
          return respond({ error: "تعذر تحديث حالة المنتج." }, 400);
        }
        return respond({ product: updated });
      }

      if (body.action === "supplier_api_config_save") {
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        if (typeof body.supplier_id !== "string" || !uuidPattern.test(body.supplier_id) ||
            typeof body.adapter_key !== "string" ||
            (body.api_base_url !== null && body.api_base_url !== undefined && typeof body.api_base_url !== "string") ||
            (body.low_balance_threshold !== undefined && (typeof body.low_balance_threshold !== "number" || !Number.isFinite(body.low_balance_threshold))) ||
            !["USD","SYP"].includes(body.balance_currency ?? "")) {
          return respond({ error: "تحقق من بيانات إعداد ربط المورد." }, 400);
        }
        const { data, error } = await admin.rpc("baran_admin_save_supplier_api_config", {
          p_admin_id: user.id,
          p_supplier_id: body.supplier_id,
          p_adapter_key: body.adapter_key,
          p_api_base_url: body.api_base_url ?? null,
          p_health_path: body.health_path ?? null,
          p_balance_path: body.balance_path ?? null,
          p_create_order_path: body.create_order_path ?? null,
          p_order_status_path: body.order_status_path ?? null,
          p_auth_secret_name: body.auth_secret_name ?? null,
          p_auth_header_name: body.auth_header_name ?? "Authorization",
          p_auth_prefix: body.auth_prefix ?? "Bearer ",
          p_low_balance_threshold: body.low_balance_threshold ?? 0,
          p_balance_currency: body.balance_currency,
          p_integration_enabled: body.integration_enabled === true,
        });
        if (error) {
          console.error("baran-admin: supplier API config save failed", error.message);
          return respond({ error: error.message || "تعذر حفظ إعدادات الربط." }, 400);
        }
        return respond({ supplier_integration_config: data });
      }

      if (body.action === "supplier_api_simulate") {
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        if (typeof body.supplier_id !== "string" || !uuidPattern.test(body.supplier_id)) {
          return respond({ error: "اختر مورداً صحيحاً للفحص." }, 400);
        }
        const { data, error } = await admin.rpc("baran_admin_supplier_simulation", {
          p_admin_id: user.id, p_supplier_id: body.supplier_id,
        });
        if (error) {
          console.error("baran-admin: supplier simulation failed", error.message);
          return respond({ error: error.message || "تعذر إجراء الفحص التجريبي." }, 400);
        }
        return respond({ simulation: data });
      }

      if (body.action === "supplier_order_refund") {
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        const reason = typeof body.failure_reason === "string" ? body.failure_reason.trim() : "";
        if (typeof body.order_id !== "string" || !uuidPattern.test(body.order_id) ||
            reason.length < 3 || reason.length > 500) {
          return respond({ error: "يجب تحديد الطلب وسبب الفشل المؤكد." }, 400);
        }
        const { data, error } = await admin.rpc("baran_refund_failed_supplier_order_authorized", {
          p_order_id: body.order_id, p_reason: reason, p_actor_id: user.id,
        });
        if (error) {
          console.error("baran-admin: supplier order refund failed", error.message);
          return respond({ error: error.message || "تعذر إعادة المبلغ." }, 400);
        }
        return respond({ refund: data });
      }

      if (body.action === "supplier_save") {
        return respond({
          error: "إدارة الموردين العامة متوقفة نهائياً. المورد المعتمد الوحيد هو HomsCard."
        }, 410);
      }

      if (body.action === "supplier_product_save") {
        const { data: approvedSupplier, error: supplierLookupError } = await admin
          .from("suppliers").select("id,name,is_active").eq("id", body.supplier_id).maybeSingle();
        if (supplierLookupError || !approvedSupplier ||
            String(approvedSupplier.name || "").trim().toLowerCase() !== "homscard" ||
            approvedSupplier.is_active !== true) {
          return respond({ error: "يمكن ربط المنتجات بالمورد المعتمد HomsCard فقط." }, 409);
        }
        if (typeof body.supplier_id !== "string" || typeof body.product_id !== "string" ||
            typeof body.unit_cost !== "number" || !Number.isFinite(body.unit_cost) || body.unit_cost < 0 ||
            !["USD","SYP"].includes(body.currency ?? "") ||
            (body.supplier_sku ?? "").toString().length > 120 ||
            (body.notes ?? "").toString().length > 1000) {
          return respond({ error: "بيانات سعر المورد غير صحيحة." }, 400);
        }
        const rawSchema=body.input_schema??[];
        if(!Array.isArray(rawSchema)||rawSchema.length>12)return respond({error:"يمكن تعريف 12 حقلاً كحد أقصى."},400);
        const allowedFieldKeys=new Set(["key","label","type","required","placeholder","min_length","max_length","options"]);
        const seenFieldKeys=new Set<string>();
        const inputSchema=[];
        for(const field of rawSchema){
          if(!field||typeof field!=="object"||Array.isArray(field)||Object.keys(field).some((key)=>!allowedFieldKeys.has(key))||
             typeof field.key!=="string"||!/^[a-z][a-z0-9_]{1,39}$/.test(field.key)||seenFieldKeys.has(field.key)||
             typeof field.label!=="string"||field.label.trim().length<2||field.label.trim().length>60||
             !["text","number","email","select"].includes(field.type)||
             (field.required!==undefined&&typeof field.required!=="boolean")||
             (field.placeholder!==undefined&&(typeof field.placeholder!=="string"||field.placeholder.length>80))||
             (field.min_length!==undefined&&(!Number.isInteger(field.min_length)||field.min_length<0||field.min_length>200))||
             (field.max_length!==undefined&&(!Number.isInteger(field.max_length)||field.max_length<1||field.max_length>200))||
             (field.min_length!==undefined&&field.max_length!==undefined&&field.min_length>field.max_length)||
             (field.type==="select"&&(!Array.isArray(field.options)||field.options.length<1||field.options.length>30||field.options.some((option:any)=>typeof option!=="string"||option.trim().length<1||option.length>60)))||
             (field.type!=="select"&&field.options!==undefined)){
            return respond({error:"تعريف أحد حقول الطلب غير صالح. راجع key وlabel وtype والخيارات."},400);
          }
          seenFieldKeys.add(field.key);
          inputSchema.push({key:field.key,label:field.label.trim(),type:field.type,required:field.required===true,
            ...(field.placeholder?{placeholder:field.placeholder}:{}),
            ...(field.min_length!==undefined?{min_length:field.min_length}:{}),
            ...(field.max_length!==undefined?{max_length:field.max_length}:{}),
            ...(field.type==="select"?{options:field.options.map((option:string)=>option.trim())}:{})});
        }
        const values = { supplier_id:body.supplier_id, product_id:body.product_id,
          supplier_sku:(body.supplier_sku ?? "").toString().trim() || null,
          unit_cost:body.unit_cost, currency:body.currency, is_preferred:body.is_preferred === true,
          lead_time_hours: Number.isInteger(body.lead_time_hours) && (body.lead_time_hours ?? -1) >= 0 ? body.lead_time_hours : null,
          notes:(body.notes ?? "").toString().trim(), input_schema:inputSchema, updated_at:new Date().toISOString() };
        const result = await admin.from("supplier_products").upsert(values,{onConflict:"supplier_id,product_id"})
          .select("id,supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,lead_time_hours,notes,input_schema,updated_at").single();
        if (result.error) return respond({ error: "تعذر حفظ سعر المورد. تأكد من المورد والمنتج." }, 400);
        await admin.from("admin_audit_log").insert({admin_id:user.id,action:"supplier_product_save",entity_type:"product",
          entity_id:body.product_id,details:{supplier_id:body.supplier_id,unit_cost:body.unit_cost,currency:body.currency}});
        return respond({ supplier_product:result.data });
      }

      if (body.action === "order_fulfillment_update") {
        const allowedSupplierStatuses = ["not_sent","sent","accepted","processing","completed","failed"];
        if (typeof body.order_id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.order_id) ||
            (body.supplier_id !== null && body.supplier_id !== undefined &&
              (typeof body.supplier_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.supplier_id))) ||
            !allowedSupplierStatuses.includes(body.supplier_status ?? "") ||
            (body.supplier_reference ?? "").toString().length > 160 ||
            (body.internal_notes ?? "").toString().length > 2000 ||
            (body.supplier_unit_cost !== null && body.supplier_unit_cost !== undefined &&
              (typeof body.supplier_unit_cost !== "number" || !Number.isFinite(body.supplier_unit_cost) || body.supplier_unit_cost < 0)) ||
            (body.supplier_unit_cost !== null && body.supplier_unit_cost !== undefined &&
              !["USD","SYP"].includes(body.supplier_cost_currency ?? ""))) {
          return respond({ error:"بيانات متابعة المورد غير صحيحة." },400);
        }
        const { data: orderRow, error: orderLookupError } = await admin.from("orders")
          .select("id,quantity,exchange_rate").eq("id",body.order_id).maybeSingle();
        if (orderLookupError || !orderRow) return respond({error:"الطلب غير موجود أو تعذر قراءته."},404);
        let costRate: number | null = null;
        let totalCost: number | null = null;
        const unitCost = body.supplier_unit_cost === null || body.supplier_unit_cost === undefined
          ? null : body.supplier_unit_cost;
        const costCurrency = unitCost === null ? null : body.supplier_cost_currency!;
        if (unitCost !== null) {
          costRate = Number(orderRow.exchange_rate || 0);
          if (!Number.isFinite(costRate) || costRate <= 0) {
            const { data: rateRow, error: rateLookupError } = await admin.from("store_settings")
              .select("exchange_rate").eq("id","main").single();
            if (rateLookupError || !rateRow || Number(rateRow.exchange_rate) <= 0)
              return respond({error:"تعذر تحديد سعر الصرف لحفظ تكلفة المورد."},500);
            costRate = Number(rateRow.exchange_rate);
          }
          totalCost = Number((unitCost * Number(orderRow.quantity)).toFixed(4));
        }
        const result = await admin.from("order_fulfillment").upsert({
          order_id:body.order_id,supplier_id:body.supplier_id ?? null,
          supplier_reference:(body.supplier_reference ?? "").toString().trim() || null,
          supplier_status:body.supplier_status,
          internal_notes:(body.internal_notes ?? "").toString().trim(),
          supplier_unit_cost:unitCost,supplier_total_cost:totalCost,
          supplier_cost_currency:costCurrency,supplier_cost_exchange_rate:costRate,
          dispatch_state:body.supplier_status==="failed"?"failed":body.supplier_status==="completed"?"succeeded":body.supplier_status==="not_sent"?"not_queued":"awaiting_result",
          refund_status:body.supplier_status==="failed"?"pending":"not_required",
          failure_reason:body.supplier_status==="failed"?(body.internal_notes||"تم تأكيد فشل التنفيذ") : null,
          updated_by:user.id,updated_at:new Date().toISOString()
        },{onConflict:"order_id"}).select("order_id,supplier_id,supplier_reference,supplier_status,internal_notes,supplier_unit_cost,supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,updated_at").single();
        if(result.error) return respond({error:"تعذر حفظ متابعة المورد."},400);
        await admin.from("admin_audit_log").insert({admin_id:user.id,action:"order_fulfillment_update",
          entity_type:"order",entity_id:body.order_id,details:{supplier_id:body.supplier_id ?? null,
          supplier_status:body.supplier_status,supplier_unit_cost:unitCost,
          supplier_total_cost:totalCost,supplier_cost_currency:costCurrency,
          supplier_cost_exchange_rate:costRate}});
        return respond({fulfillment:result.data, refund_available:body.supplier_status==="failed"});
      }

      if (body.action === "order_status_update") {
        if (typeof body.order_id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.order_id) ||
            typeof body.new_status !== "string") return respond({ error:"بيانات تحديث الطلب غير صحيحة." },400);
        const { data, error } = await admin.rpc("admin_update_order_status",{
          p_admin_id:user.id,p_order_id:body.order_id,p_new_status:body.new_status,
          p_customer_message:typeof body.customer_message==="string"?body.customer_message.trim():""
        });
        if(error) return respond({ error:error.message },400);
        return respond({ order:data });
      }

      if (body.action === "treasury_add") {
        const allowedTypes = ["opening_balance","capital_in","capital_out","cash_in","cash_out","transfer_in","transfer_out","correction_in","correction_out"];
        if (!allowedTypes.includes(body.treasury_entry_type ?? "")) return respond({ error: "نوع حركة الخزينة غير صحيح." }, 400);
        if (!["USD","SYP"].includes(body.currency ?? "")) return respond({ error: "العملة غير صحيحة." }, 400);
        if (typeof body.title !== "string" || body.title.trim().length < 2 || body.title.trim().length > 160)
          return respond({ error: "اكتب وصفاً من حرفين إلى 160 حرفاً." }, 400);
        if (typeof body.amount !== "number" || !Number.isFinite(body.amount) || body.amount <= 0)
          return respond({ error: "أدخل مبلغاً صحيحاً أكبر من صفر." }, 400);
        if (body.reference !== undefined && (typeof body.reference !== "string" || body.reference.length > 120))
          return respond({ error: "المرجع يجب ألا يتجاوز 120 حرفاً." }, 400);
        if (body.notes !== undefined && (typeof body.notes !== "string" || body.notes.length > 500))
          return respond({ error: "الملاحظات يجب ألا تتجاوز 500 حرف." }, 400);
        const { data: entry, error } = await admin.rpc("admin_treasury_add", {
          p_admin_id: user.id, p_entry_type: body.treasury_entry_type,
          p_title: body.title.trim(), p_amount: body.amount, p_currency: body.currency,
          p_reference: body.reference ?? null, p_notes: body.notes ?? "",
        });
        if (error) return respond({ error: error.message }, 400);
        return respond({ entry });
      }

      if (body.action === "finance_add") {
        if (!["capital", "sale", "expense"].includes(body.entry_type ?? "")) {
          return respond({ error: "Invalid finance entry type" }, 400);
        }
        if (!["USD", "SYP"].includes(body.currency ?? "")) {
          return respond({ error: "Invalid currency" }, 400);
        }
        if (typeof body.title !== "string" || body.title.trim().length < 2 || body.title.trim().length > 160) {
          return respond({ error: "اكتب وصفاً من حرفين إلى 160 حرفاً." }, 400);
        }
        const isSale = body.entry_type === "sale";
        if (isSale) {
          if (typeof body.product_name !== "string" || body.product_name.trim().length < 1 ||
              body.product_name.trim().length > 160 ||
              !Number.isInteger(body.quantity) || (body.quantity ?? 0) < 1 ||
              typeof body.unit_sale_price !== "number" || !Number.isFinite(body.unit_sale_price) || body.unit_sale_price <= 0 ||
              typeof body.unit_cost_price !== "number" || !Number.isFinite(body.unit_cost_price) || body.unit_cost_price < 0) {
            return respond({ error: "بيانات البيع أو تكلفة الشراء غير صحيحة." }, 400);
          }
        } else if (typeof body.amount !== "number" || !Number.isFinite(body.amount) || body.amount <= 0) {
          return respond({ error: "أدخل مبلغاً صحيحاً أكبر من صفر." }, 400);
        }

        const { data: entry, error: financeAddError } = await admin.rpc("admin_finance_add", {
          p_admin_id: user.id,
          p_entry_type: body.entry_type,
          p_title: body.title.trim(),
          p_product_name: isSale ? body.product_name!.trim() : null,
          p_amount: isSale ? null : body.amount,
          p_quantity: isSale ? body.quantity : null,
          p_unit_sale_price: isSale ? body.unit_sale_price : null,
          p_unit_cost_price: isSale ? body.unit_cost_price : null,
          p_currency: body.currency,
        });
        if (financeAddError) {
          console.error("baran-admin: finance add failed", financeAddError.message);
          return respond({ error: financeAddError.message }, 400);
        }
        return respond({ entry });
      }

      if (!body.request_id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.request_id)) {
        return respond({ error: "Invalid request ID" }, 400);
      }
      if (body.decision !== "approved" && body.decision !== "rejected") {
        return respond({ error: "Invalid decision" }, 400);
      }

      // The owner/admin gateway has already authenticated the user.
      // This RPC is now executable only by service_role and independently checks admin membership for p_reviewer_id.
      const { data, error } = await admin.rpc("admin_review_deposit", {
        p_request_id: body.request_id,
        p_decision: body.decision,
        p_reviewer_id: user.id,
      });
      if (error) {
        const conflict = /already reviewed/i.test(error.message);
        return respond({ error: conflict ? "This request has already been reviewed" : error.message }, conflict ? 409 : 400);
      }
      return respond(data);
    }

    return respond({ error: "Method not allowed" }, 405);
  } catch (error) {
    console.error("baran-admin request failed", error instanceof Error ? error.message : String(error));
    return respond({ error: "Unexpected server error" }, 500);
  }
});
