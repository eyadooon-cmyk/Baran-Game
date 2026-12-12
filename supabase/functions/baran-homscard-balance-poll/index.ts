import { createClient } from "npm:@supabase/supabase-js@2";
import { buildProfileRequest, normalizeHomsCardProfile, parseRetryAfterSeconds } from "./core.mjs";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function signSupplierRequest(timestamp: string, path: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key,
    new TextEncoder().encode(timestamp + "\nGET\n" + path + "\n"));
  return toHex(signature);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiToken = Deno.env.get("HOMSCARD_API_TOKEN");
  if (!url || !serviceKey) {
    return json({ success: false, error: "Worker server configuration is incomplete" }, 503);
  }

  const rawBody = await req.text();
  if (rawBody.length > 2000) return json({ success: false, error: "Payload too large" }, 413);
  let body: any;
  try { body = rawBody ? JSON.parse(rawBody) : null; }
  catch { return json({ success: false, error: "Invalid JSON" }, 400); }
  if (!body || typeof body !== "object" || body.source !== "cron") {
    return json({ success: false, error: "Invalid worker payload" }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const timestamp = req.headers.get("x-baran-timestamp") ?? "";
  const signature = req.headers.get("x-baran-signature") ?? "";
  const { data: signatureValid, error: signatureError } = await admin.rpc(
    "baran_verify_homscard_balance_signature",
    { p_timestamp: timestamp, p_body: rawBody, p_signature: signature },
  );
  if (signatureError || signatureValid !== true) return json({ success: false, error: "Unauthorized" }, 401);

  const { data: config, error: configError } = await admin.rpc("baran_homscard_balance_poll_config");
  if (configError || !config?.success || !config.supplier_id) {
    console.error("BARAN_HOMSCARD_BALANCE_CONFIG_FAILED", configError?.message ?? "missing config");
    return json({ success: false, error: "Supplier balance monitor configuration is unavailable" }, 503);
  }
  if (config.integration_enabled !== true || config.supplier_active !== true) {
    return json({ success: true, skipped: true, reason: config.integration_enabled !== true ? "supplier_integration_disabled" : "supplier_inactive" });
  }
  if (config.balance_poll_retry_after_until) {
    const retryAt = Date.parse(config.balance_poll_retry_after_until);
    if (Number.isFinite(retryAt) && retryAt > Date.now()) {
      return json({ success: true, skipped: true, reason: "supplier_retry_after", retry_at: config.balance_poll_retry_after_until });
    }
  }

  const recordFailure = async (errorCode: string, httpStatus: number | null, retryAfterSeconds = 0) => {
    const { error } = await admin.rpc("baran_supplier_record_balance_failure", {
      p_supplier_id: config.supplier_id,
      p_http_status: httpStatus,
      p_error_code: errorCode.slice(0, 80),
      p_retry_after_seconds: retryAfterSeconds,
    });
    if (error) console.error("BARAN_HOMSCARD_BALANCE_FAILURE_RECORD_FAILED", error.message);
  };
  const recordHealthFailure = async (httpStatus: number | null, errorCode: string) => {
    const { error } = await admin.rpc("baran_supplier_record_health_check", {
      p_supplier_id: config.supplier_id,
      p_is_healthy: false,
      p_http_status: httpStatus,
      p_error_message: "HomsCard profile balance poll failed: " + errorCode,
    });
    if (error) console.error("BARAN_HOMSCARD_BALANCE_HEALTH_RECORD_FAILED", error.message);
  };

  if (!apiToken) {
    await recordFailure("supplier_api_token_missing", null);
    await recordHealthFailure(null, "supplier_api_token_missing");
    return json({ success: false, error: "Supplier API credential is unavailable" }, 503);
  }

  try {
    if (config.auth_secret_name !== "HOMSCARD_API_TOKEN" ||
        typeof config.auth_header_name !== "string" ||
        !/^[A-Za-z0-9-]{1,40}$/.test(config.auth_header_name)) {
      await recordFailure("invalid_supplier_auth_configuration", null);
      return json({ success: false, error: "Supplier authentication configuration is invalid" }, 503);
    }
    const request = buildProfileRequest(String(config.api_base_url ?? ""), String(config.balance_path ?? ""));
    const requestTimestamp = Math.floor(Date.now() / 1000).toString();
    const headers: Record<string, string> = {
      [config.auth_header_name]: String(config.auth_prefix ?? "") + apiToken,
      "Accept": "application/json",
    };
    const hmacSecret = Deno.env.get("HOMSCARD_HMAC_SECRET") ?? "";
    if (hmacSecret) {
      headers["X-Timestamp"] = requestTimestamp;
      headers["X-Signature"] = await signSupplierRequest(requestTimestamp, request.signingPath, hmacSecret);
    }

    const response = await fetch(request.url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 429) {
      const retryAfter = parseRetryAfterSeconds(response.headers.get("Retry-After"));
      await recordFailure("rate_limited", response.status, retryAfter);
      return json({ success: false, status: "rate_limited", retry_after_seconds: retryAfter }, 429);
    }
    if (!response.ok) {
      await recordFailure("supplier_http_" + response.status, response.status);
      await recordHealthFailure(response.status, "supplier_http_" + response.status);
      return json({ success: false, status: "supplier_http_error", http_status: response.status }, 502);
    }

    const raw = await response.text();
    if (!raw || raw.length > 100000) {
      await recordFailure("invalid_profile_response_size", response.status);
      await recordHealthFailure(response.status, "invalid_profile_response_size");
      return json({ success: false, error: "Supplier profile response is invalid" }, 502);
    }
    let payload: unknown;
    try { payload = JSON.parse(raw); }
    catch {
      await recordFailure("invalid_profile_json", response.status);
      await recordHealthFailure(response.status, "invalid_profile_json");
      return json({ success: false, error: "Supplier profile response is invalid" }, 502);
    }

    let profile;
    try { profile = normalizeHomsCardProfile(payload, String(config.balance_currency ?? "")); }
    catch {
      const errorCode = String((payload as any)?.error?.code ?? "invalid_profile_data").slice(0, 80);
      await recordFailure(errorCode, response.status);
      await recordHealthFailure(response.status, errorCode);
      return json({ success: false, error: "Supplier profile balance could not be validated" }, 502);
    }

    const [{ error: healthError }, { data: balanceResult, error: balanceError }] = await Promise.all([
      admin.rpc("baran_supplier_record_health_check", {
        p_supplier_id: config.supplier_id, p_is_healthy: true, p_http_status: response.status, p_error_message: null,
      }),
      admin.rpc("baran_supplier_record_balance", {
        p_supplier_id: config.supplier_id,
        p_balance: profile.balance,
        p_currency: profile.currency,
        p_details: { source: "homscard_scheduled_profile_poll", discount: profile.discount, http_status: response.status },
      }),
    ]);
    if (healthError || balanceError) {
      console.error("BARAN_HOMSCARD_BALANCE_RECORD_FAILED", healthError?.message ?? balanceError?.message ?? "unknown");
      return json({ success: false, error: "Supplier balance snapshot could not be saved" }, 500);
    }

    return json({
      success: true,
      status: balanceResult?.status ?? "recorded",
      balance: profile.balance,
      currency: profile.currency,
      checked_at: new Date().toISOString(),
      source: "scheduled_profile_poll",
    });
  } catch (error) {
    const code = error instanceof Error && error.name === "TimeoutError" ? "supplier_timeout" : "supplier_network_error";
    await recordFailure(code, null);
    await recordHealthFailure(null, code);
    console.error("BARAN_HOMSCARD_BALANCE_POLL_FAILED", code);
    return json({ success: false, error: "Supplier balance check failed" }, 502);
  }
});
