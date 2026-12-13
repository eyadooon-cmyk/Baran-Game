import { createClient } from "npm:@supabase/supabase-js@2";
import { buildProfileRequest, createHomsCardHmacTimestamp, normalizeHomsCardProfile, parseRetryAfterSeconds, persistBalanceSnapshot } from "./core.mjs";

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
  let signatureValid: boolean | null = false;
  try {
    const result = await admin.rpc("baran_verify_homscard_balance_signature", {
      p_timestamp: timestamp, p_body: rawBody, p_signature: signature,
    });
    if (result.error) {
      console.error("BARAN_HOMSCARD_BALANCE_SIGNATURE_CHECK_FAILED", result.error.message);
      return json({ success: false, error: "Signature verification unavailable" }, 503);
    }
    signatureValid = result.data === true;
  } catch (error) {
    console.error("BARAN_HOMSCARD_BALANCE_SIGNATURE_CHECK_FAILED",
      error instanceof Error ? error.message : "unknown error");
    return json({ success: false, error: "Signature verification unavailable" }, 503);
  }
  if (signatureValid !== true) return json({ success: false, error: "Unauthorized" }, 401);

  let config: any;
  try {
    const result = await admin.rpc("baran_homscard_balance_poll_claim");
    if (result.error || !result.data?.success) {
      console.error("BARAN_HOMSCARD_BALANCE_CLAIM_FAILED", result.error?.message ?? "missing claim data");
      return json({ success: false, error: "Supplier balance monitor claim is unavailable" }, 503);
    }
    config = result.data;
  } catch (error) {
    console.error("BARAN_HOMSCARD_BALANCE_CLAIM_FAILED",
      error instanceof Error ? error.message : "unknown error");
    return json({ success: false, error: "Supplier balance monitor claim is unavailable" }, 503);
  }
  if (config.claimed !== true) {
    return json({
      success: true,
      skipped: true,
      reason: config.reason ?? "poll_not_claimed",
      retry_at: config.retry_at ?? null,
    });
  }

  const recordFailure = async (errorCode: string, httpStatus: number | null, retryAfterSeconds = 0) => {
    try {
      const { error } = await admin.rpc("baran_supplier_record_balance_failure", {
        p_supplier_id: config.supplier_id,
        p_http_status: httpStatus,
        p_error_code: errorCode.slice(0, 80),
        p_retry_after_seconds: retryAfterSeconds,
      });
      if (error) console.error("BARAN_HOMSCARD_BALANCE_FAILURE_RECORD_FAILED", error.message);
    } catch (error) {
      console.error("BARAN_HOMSCARD_BALANCE_FAILURE_RECORD_FAILED",
        error instanceof Error ? error.message : "unknown error");
    }
  };
  const recordHealthFailure = async (httpStatus: number | null, errorCode: string) => {
    try {
      const { error } = await admin.rpc("baran_supplier_record_health_check", {
        p_supplier_id: config.supplier_id,
        p_is_healthy: false,
        p_http_status: httpStatus,
        p_error_message: "HomsCard profile balance poll failed: " + errorCode,
      });
      if (error) console.error("BARAN_HOMSCARD_BALANCE_HEALTH_RECORD_FAILED", error.message);
    } catch (error) {
      console.error("BARAN_HOMSCARD_BALANCE_HEALTH_RECORD_FAILED",
        error instanceof Error ? error.message : "unknown error");
    }
  };

  if (!apiToken) {
    // Local secret configuration is not evidence that the supplier API is offline.
    await recordFailure("supplier_api_token_missing", null);
    return json({ success: false, error: "Supplier API credential is unavailable" }, 503);
  }

  let supplierTransportInFlight = false;
  try {
    if (config.auth_secret_name !== "HOMSCARD_API_TOKEN" ||
        typeof config.auth_header_name !== "string" ||
        !/^[A-Za-z0-9-]{1,40}$/.test(config.auth_header_name)) {
      await recordFailure("invalid_supplier_auth_configuration", null);
      return json({ success: false, error: "Supplier authentication configuration is invalid" }, 503);
    }
    let request;
    try {
      request = buildProfileRequest(String(config.api_base_url ?? ""), String(config.balance_path ?? ""));
    } catch {
      await recordFailure("invalid_supplier_profile_endpoint", null);
      return json({ success: false, error: "Supplier profile endpoint configuration is invalid" }, 503);
    }
    const randomTimestamp = new Uint32Array(1);
    crypto.getRandomValues(randomTimestamp);
    const requestTimestamp = createHomsCardHmacTimestamp(Date.now() / 1000, randomTimestamp[0]);
    const headers: Record<string, string> = {
      [config.auth_header_name]: String(config.auth_prefix ?? "") + apiToken,
      "Accept": "application/json",
    };
    const hmacSecret = Deno.env.get("HOMSCARD_HMAC_SECRET") ?? "";
    if (hmacSecret) {
      headers["X-Timestamp"] = requestTimestamp;
      headers["X-Signature"] = await signSupplierRequest(requestTimestamp, request.signingPath, hmacSecret);
    }

    supplierTransportInFlight = true;
    const response = await fetch(request.url, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    supplierTransportInFlight = false;
    if (response.status === 429) {
      const retryAfter = parseRetryAfterSeconds(response.headers.get("Retry-After"));
      await recordFailure("rate_limited", response.status, retryAfter);
      return json({ success: false, status: "rate_limited", retry_after_seconds: retryAfter }, 429);
    }
    if (!response.ok) {
      await recordFailure("supplier_http_" + response.status, response.status);
      // Auth, permission, missing-route, and rate-limit responses prove the host replied;
      // only upstream/server or request-timeout failures degrade transport health.
      if (response.status === 408 || response.status === 425 || response.status >= 500) {
        await recordHealthFailure(response.status, "supplier_http_" + response.status);
      }
      return json({ success: false, status: "supplier_http_error", http_status: response.status }, 502);
    }

    supplierTransportInFlight = true;
    const raw = await response.text();
    supplierTransportInFlight = false;
    if (!raw || raw.length > 100000) {
      // Malformed profile data does not prove the supplier transport is offline.
      await recordFailure("invalid_profile_response_size", response.status);
      return json({ success: false, error: "Supplier profile response is invalid" }, 502);
    }
    let payload: unknown;
    try { payload = JSON.parse(raw); }
    catch {
      await recordFailure("invalid_profile_json", response.status);
      return json({ success: false, error: "Supplier profile response is invalid" }, 502);
    }

    let profile;
    try { profile = normalizeHomsCardProfile(payload, String(config.balance_currency ?? "")); }
    catch {
      const errorCode = String((payload as any)?.error?.code ?? "invalid_profile_data").slice(0, 80);
      // Keep transport health separate from profile schema/validation errors.
      await recordFailure(errorCode, response.status);
      return json({ success: false, error: "Supplier profile balance could not be validated" }, 502);
    }

    const persistence = await persistBalanceSnapshot(
      (name: string, args: Record<string, unknown>) => admin.rpc(name as never, args as never),
      config.supplier_id,
      profile,
      response.status,
    );
    if (!persistence.success) {
      console.error("BARAN_HOMSCARD_BALANCE_PERSISTENCE_FAILED", JSON.stringify({
        stage: persistence.stage, error: persistence.error, failureRecorded: persistence.failureRecorded,
      }));
      return json({ success: false, error: "Supplier balance snapshot could not be saved" }, 500);
    }
    const balanceResult = persistence.balanceResult;

    return json({
      success: true,
      status: balanceResult?.status ?? "recorded",
      balance: profile.balance,
      currency: profile.currency,
      checked_at: new Date().toISOString(),
      source: "scheduled_profile_poll",
    });
  } catch (error) {
    const code = error instanceof Error && error.name === "TimeoutError" ? "supplier_timeout" :
      supplierTransportInFlight ? "supplier_network_error" : "local_worker_error";
    await recordFailure(code, null);
    // Only failures while fetching/reading the supplier response affect transport health.
    // Local HMAC/configuration/runtime errors must not falsely mark HomsCard offline.
    if (supplierTransportInFlight) await recordHealthFailure(null, code);
    console.error("BARAN_HOMSCARD_BALANCE_POLL_FAILED", code);
    return json({ success: false, error: "Supplier balance check failed" }, 502);
  }
});
