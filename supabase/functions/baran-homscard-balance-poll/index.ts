import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function signHmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok");
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiToken = Deno.env.get("HOMSCARD_API_TOKEN");
  const supplierHmacSecret = Deno.env.get("HOMSCARD_HMAC_SECRET") ?? "";
  if (!supabaseUrl || !serviceKey || !apiToken) {
    return json({ success: false, error: "Worker configuration unavailable" }, 503);
  }

  const rawBody = await req.text();
  let body: unknown;
  try {
    body = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    return json({ success: false, error: "Invalid JSON" }, 400);
  }
  if (!body || typeof body !== "object" || (body as Record<string, unknown>).source !== "cron") {
    return json({ success: false, error: "Only the signed scheduler may invoke this worker" }, 403);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const timestamp = req.headers.get("x-baran-timestamp") ?? "";
  const signature = req.headers.get("x-baran-signature") ?? "";
  const { data: valid, error: verifyError } = await admin.rpc(
    "baran_verify_homscard_balance_signature",
    { p_timestamp: timestamp, p_body: rawBody, p_signature: signature },
  );
  if (verifyError || valid !== true) {
    console.warn("HOMSCARD_BALANCE_POLL_UNAUTHORIZED");
    return json({ success: false, error: "Unauthorized" }, 401);
  }

  const { data: supplier, error: supplierError } = await admin
    .from("suppliers")
    .select("id")
    .eq("name", "HomsCard")
    .maybeSingle();
  if (supplierError || !supplier?.id) {
    console.error("HOMSCARD_BALANCE_SUPPLIER_LOOKUP_FAILED", supplierError?.message ?? "missing supplier");
    return json({ success: false, error: "Supplier configuration unavailable" }, 503);
  }

  const { data: config, error: configError } = await admin
    .schema("private")
    .from("baran_supplier_api_configs")
    .select("integration_enabled,balance_currency")
    .eq("supplier_id", supplier.id)
    .eq("adapter_key", "homscard")
    .maybeSingle();
  if (configError || !config) {
    console.error("HOMSCARD_BALANCE_CONFIG_LOOKUP_FAILED", configError?.message ?? "missing config");
    return json({ success: false, error: "Supplier configuration unavailable" }, 503);
  }
  if (config.integration_enabled !== true) {
    return json({ success: true, skipped: true, reason: "integration_disabled" });
  }

  const path = "/reseller/profile.php";
  const requestHeaders: Record<string, string> = {
    "api-token": apiToken,
    "Accept": "application/json",
  };
  if (supplierHmacSecret) {
    const supplierTimestamp = Math.floor(Date.now() / 1000).toString();
    requestHeaders["X-Timestamp"] = supplierTimestamp;
    requestHeaders["X-Signature"] = await signHmac(
      supplierHmacSecret,
      supplierTimestamp + "\nGET\n" + path + "\n",
    );
  }

  let httpStatus: number | null = null;
  try {
    const response = await fetch("https://homscard.com" + path, {
      method: "GET",
      headers: requestHeaders,
      signal: AbortSignal.timeout(15000),
    });
    httpStatus = response.status;
    const raw = await response.text();
    let payload: any;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      throw new Error("استجابة المورد ليست JSON صالحاً");
    }
    if (!response.ok || payload?.status !== "OK" || !payload?.data || typeof payload.data !== "object") {
      const code = String(payload?.error?.code ?? "").slice(0, 80);
      throw new Error(
        response.status === 429
          ? "المورد فرض حدّ الطلبات؛ سيعاد الفحص في الدورة التالية دون إعادة فورية"
          : "فشل استعلام رصيد المورد" + (code ? " (" + code + ")" : ""),
      );
    }

    const profile = payload.data;
    const balance = Number(profile.balance);
    const currency = String(profile.currency ?? config.balance_currency ?? "USD").toUpperCase();
    if (!Number.isFinite(balance) || balance < 0 || !["USD", "SYP"].includes(currency)) {
      throw new Error("قيمة الرصيد أو العملة التي أعادها المورد غير صالحة");
    }

    const { error: healthError } = await admin.rpc("baran_supplier_record_health_check", {
      p_supplier_id: supplier.id,
      p_is_healthy: true,
      p_http_status: httpStatus,
      p_error_message: null,
    });
    if (healthError) throw new Error("تعذر حفظ حالة اتصال المورد");

    const { data: recorded, error: balanceError } = await admin.rpc("baran_supplier_record_balance", {
      p_supplier_id: supplier.id,
      p_balance: balance,
      p_currency: currency,
      p_details: { source: "homscard_scheduled_profile", discount: profile.discount ?? null },
    });
    if (balanceError || recorded?.success !== true) throw new Error("تعذر حفظ لقطة رصيد المورد");

    return json({
      success: true,
      provider: "HomsCard",
      balance,
      currency,
      status: recorded.status,
      checked_at: new Date().toISOString(),
      order_created: false,
      supplier_order_sent: false,
      wallet_changed: false,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : "فشل غير معروف في فحص رصيد المورد";
    const { error: logError } = await admin.rpc("baran_supplier_record_balance_error", {
      p_supplier_id: supplier.id,
      p_error: message,
      p_http_status: httpStatus,
    });
    const { error: healthError } = await admin.rpc("baran_supplier_record_health_check", {
      p_supplier_id: supplier.id,
      p_is_healthy: false,
      p_http_status: httpStatus,
      p_error_message: message,
    });
    if (logError) console.error("HOMSCARD_BALANCE_FAILURE_LOG_FAILED", logError.message);
    if (healthError) console.error("HOMSCARD_BALANCE_HEALTH_LOG_FAILED", healthError.message);
    console.error("HOMSCARD_BALANCE_POLL_FAILED", { http_status: httpStatus, message });
    return json({ success: false, error: "تعذر تحديث رصيد المورد؛ تم تسجيل الفشل ومنع الاعتماد على الرصيد القديم." }, 502);
  }
});
