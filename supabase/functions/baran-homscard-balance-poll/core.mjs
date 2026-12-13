export function parseRetryAfterSeconds(value, nowMs = Date.now()) {
  if (!value) return 0;
  const seconds = Number(value.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(3600, Math.ceil(seconds));
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return 0;
  return Math.min(3600, Math.max(0, Math.ceil((date - nowMs) / 1000)));
}

export function buildProfileRequest(baseUrl, balancePath) {
  const base = new URL(baseUrl);
  if (base.protocol !== "https:" || base.hostname !== "homscard.com" ||
      base.username || base.password || base.search || base.hash || base.port ||
      base.pathname.replace(/\/$/, "") !== "/reseller") {
    throw new TypeError("Unsupported HomsCard API base URL");
  }
  if (balancePath !== "/profile.php") throw new TypeError("Unsupported HomsCard balance endpoint");
  const signingPath = "/reseller/profile.php";
  return { url: base.origin + signingPath, signingPath };
}

export function normalizeHomsCardProfile(payload, configuredCurrency) {
  if (!payload || typeof payload !== "object" || payload.status !== "OK") {
    throw new TypeError("HomsCard profile response is not successful");
  }
  const profile = payload.data;
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    throw new TypeError("HomsCard profile data is missing");
  }
  if (profile.balance === null || profile.balance === undefined || String(profile.balance).trim() === "") {
    throw new TypeError("HomsCard balance is missing");
  }
  const rawBalance = profile.balance;
  let balance;
  if (typeof rawBalance === "number") {
    balance = rawBalance;
  } else if (typeof rawBalance === "string" && /^\\d+(?:\\.\\d+)?$/.test(rawBalance.trim())) {
    balance = Number(rawBalance.trim());
  } else {
    throw new TypeError("HomsCard balance must be a decimal number");
  }
  if (!Number.isFinite(balance) || balance < 0) throw new TypeError("HomsCard balance is invalid");
  const currency = String(configuredCurrency ?? "").trim().toUpperCase();
  if (!["USD", "SYP"].includes(currency)) throw new TypeError("Configured supplier currency is invalid");
  const upstreamCurrency = String(profile.currency ?? "").trim().toUpperCase();
  if (upstreamCurrency && upstreamCurrency !== currency) {
    throw new TypeError("HomsCard profile currency does not match supplier configuration");
  }
  const discountValue = profile.discount === null || profile.discount === undefined || String(profile.discount).trim() === "" ? Number.NaN : Number(profile.discount);
  return { balance, currency, discount: Number.isFinite(discountValue) ? discountValue : null };
}

export async function persistBalanceSnapshot(rpc, supplierId, claimToken, profile, httpStatus) {
  const invoke = async (name, args) => {
    try {
      return await rpc(name, args);
    } catch (error) {
      return { error: { message: error instanceof Error ? error.message : String(error) } };
    }
  };
  const success = await invoke("baran_supplier_commit_balance_poll_success", {
    p_supplier_id: supplierId,
    p_claim_token: claimToken,
    p_balance: profile.balance,
    p_currency: profile.currency,
    p_http_status: httpStatus,
    p_details: {
      source: "homscard_scheduled_profile_poll",
      discount: profile.discount,
      http_status: httpStatus,
    },
  });
  if (success?.error || success?.data?.success !== true) {
    const code = success?.error?.message ?? success?.data?.error ?? "balance_commit_failed";
    const failure = await invoke("baran_supplier_record_balance_failure", {
      p_supplier_id: supplierId,
      p_claim_token: claimToken,
      p_http_status: httpStatus,
      p_error_code: String(code).slice(0, 80),
      p_retry_after_seconds: 0,
      p_transport_failed: false,
    });
    return {
      success: false,
      stage: "atomic_balance_commit",
      error: code,
      failureRecorded: !failure?.error && failure?.data?.recorded === true,
    };
  }
  return { success: true, balanceResult: success.data };
}

export function createHomsCardHmacTimestamp(nowSeconds, randomValue) {
  const now = Math.floor(Number(nowSeconds));
  const random = Math.floor(Number(randomValue));
  if (!Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(random) || random < 0) {
    throw new TypeError("Invalid HomsCard HMAC timestamp inputs");
  }
  return String(now - (random % 240));
}


export async function readBoundedResponseText(response, maxBytes = 100000) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new TypeError("Invalid response size limit");
  const declaredLength = Number(response.headers?.get?.("Content-Length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    try { await response.body?.cancel(); } catch { /* best-effort cancellation */ }
    throw new RangeError("Supplier response exceeds size limit");
  }
  if (!response.body) throw new TypeError("Supplier response body is missing");
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      let chunk;
      try {
        chunk = await reader.read();
      } catch (error) {
        const failure = new Error(error instanceof Error ? error.message : "Supplier response stream failed");
        failure.name = "SupplierResponseStreamError";
        throw failure;
      }
      const { done, value } = chunk;
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* best-effort cancellation */ }
        throw new RangeError("Supplier response exceeds size limit");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* stream may already be released */ }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}


export async function readBoundedRequestText(request, maxBytes = 2000) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new TypeError("Invalid request size limit");
  const declaredLength = Number(request.headers?.get?.("Content-Length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    try { await request.body?.cancel(); } catch { /* best-effort cancellation */ }
    throw new RangeError("Request body exceeds size limit");
  }
  if (!request.body) throw new TypeError("Request body is missing");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* best-effort cancellation */ }
        throw new RangeError("Request body exceeds size limit");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* stream may already be released */ }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
