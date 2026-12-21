import { createClient } from "npm:@supabase/supabase-js@2";
import { buildProfileRequest, normalizeHomsCardProfile, parseRetryAfterSeconds, persistBalanceSnapshot, readBoundedRequestText, readBoundedResponseText } from "./core.mjs";
import { allocateHomsCardHmacTimestamp } from "../_shared/homscard-hmac-timestamp.mjs";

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
  if (!url || !serviceKey) return json({ success: false, error: "Worker server configuration is incomplete" }, 503);

  let rawBody: string;
  try {
    rawBody = await readBoundedRequestText(req, 2000);
  } catch (error) {
    if (error instanceof RangeError) return json({ success: false, error: "Payload too large" }, 413);
    return json({ success: false, error: "Invalid request body" }, 400);
  }
  let body: any;
  try { body = rawBody ? JSON.parse(rawBody) : null; }
  catch { return json({ success: false, error: "Invalid JSON" }, 400); }
  if (!body || typeof body !== "object" || body.source !== "cron") {
    return json({ success: false, error: "Invalid worker payload" }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const timestamp = req.headers.get("x-baran-timestamp") ?? "";
  const signature = req.headers.get("x-baran-signature") ?? "";
  let signatureValid = false;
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
  if (!signatureValid) return json({ success: false, error: "Unauthorized" }, 401);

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
    return json({ success: true, skipped: true, reason: config.reason ?? "poll_not_claimed", retry_at: config.retry_at ?? null });
  }
  if (typeof config.supplier_id !== "string" || typeof config.claim_token !== "string" ||
      config.claim_token.length < 20 || config.claim_token.length > 200) {
    console.error("BARAN_HOMSCARD_BALANCE_CLAIM_INVALID", "claim token or supplier id missing");
    return json({ success: false, error: "Supplier balance monitor claim is invalid" }, 503);
  }

  const recordFailure = async (errorCode: string, httpStatus: number | null, retryAfterSeconds = 0, transportFailed = false) => {
    try {
      const { data, error } = await admin.rpc("baran_supplier_record_balance_failure", {
        p_supplier_id: config.supplier_id,
        p_claim_token: config.claim_token,
        p_http_status: httpStatus,
        p_error_code: errorCode.slice(0, 80),
        p_retry_after_seconds: retryAfterSeconds,
        p_transport_failed: transportFailed,
      });
      if (error || data?.recorded !== true) {
        console.error("BARAN_HOMSCARD_BALANCE_FAILURE_RECORD_FAILED", error?.message ?? data?.error ?? "claim rejected");
      }
    } catch (error) {
      console.error("BARAN_HOMSCARD_BALANCE_FAILURE_RECORD_FAILED",
        error instanceof Error ? error.message : "unknown error");
    }
  };

  if (!apiToken) {
    await recordFailure("supplier_api_token_missing", null);
    return json({ success: false, error: "Supplier API credential is unavailable" }, 503);
  }

  try {
    if (config.auth_secret_name !== "HOMSCARD_API_TOKEN" ||
        config.auth_header_name !== "api-token") {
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
    const headers: Record<string, string> = {
      [config.auth_header_name]: String(config.auth_prefix ?? "") + apiToken,
      "Accept": "application/json",
    };
    const hmacSecret = Deno.env.get("HOMSCARD_HMAC_SECRET") ?? "";
    if (hmacSecret) {
      const requestTimestamp = await allocateHomsCardHmacTimestamp((name, args) => admin.rpc(name, args), "GET", request.signingPath);
      headers["X-Timestamp"] = requestTimestamp;
      headers["X-Signature"] = await signSupplierRequest(requestTimestamp, request.signingPath, hmacSecret);
    }

    let response: Response;
    try {
      response = await fetch(request.url, {
        method: "GET",
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      const timeout = error instanceof Error && error.name === "TimeoutError";
      const code = timeout ? "supplier_timeout" : "supplier_network_error";
      await recordFailure(code, null, 0, true);
      console.error("BARAN_HOMSCARD_BALANCE_POLL_FAILED", code);
      return json({ success: false, error: "Supplier balance check failed" }, 502);
    }
    if (response.status === 429) {
      const retryAfter = parseRetryAfterSeconds(response.headers.get("Retry-After"));
      await recordFailure("rate_limited", response.status, retryAfter, false);
      return json({ success: false, status: "rate_limited", retry_after_seconds: retryAfter }, 429);
    }
    if (!response.ok) {
      const transportFailed = response.status === 408 || response.status === 425 || response.status >= 500;
      await recordFailure("supplier_http_" + response.status, response.status, 0, transportFailed);
      return json({ success: false, status: "supplier_http_error", http_status: response.status }, 502);
    }

    let raw: string;
    try {
      raw = await readBoundedResponseText(response, 100000);
    } catch (error) {
      const oversized = error instanceof RangeError;
      const streamFailed = error instanceof Error && error.name === "SupplierResponseStreamError";
      await recordFailure(
        streamFailed ? "supplier_response_stream_failed" :
          oversized ? "invalid_profile_response_size" : "invalid_profile_response_body",
        response.status, 0, streamFailed,
      );
      return json({ success: false, error: "Supplier profile response is invalid" }, 502);
    }
    if (!raw) {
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
      await recordFailure(errorCode, response.status);
      return json({ success: false, error: "Supplier profile balance could not be validated" }, 502);
    }

    const persistence = await persistBalanceSnapshot(
      (name: string, args: Record<string, unknown>) => admin.rpc(name as never, args as never),
      config.supplier_id,
      config.claim_token,
      profile,
      response.status,
    );
    if (!persistence.success) {
      console.error("BARAN_HOMSCARD_BALANCE_PERSISTENCE_FAILED", JSON.stringify({
        stage: persistence.stage, error: persistence.error, failureRecorded: persistence.failureRecorded,
      }));
      return json({ success: false, error: "Supplier balance snapshot could not be saved" }, 500);
    }

    return json({
      success: true,
      status: persistence.balanceResult?.status ?? "recorded",
      currency: profile.currency,
      checked_at: new Date().toISOString(),
      source: "scheduled_profile_poll",
    });
  } catch (error) {
    const code = "local_worker_error";
    await recordFailure(code, null, 0, false);
    console.error("BARAN_HOMSCARD_BALANCE_POLL_FAILED", code);
    return json({ success: false, error: "Supplier balance check failed" }, 502);
  }
});
