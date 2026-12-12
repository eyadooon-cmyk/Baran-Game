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
      base.username || base.password || base.search || base.hash ||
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
  const balance = Number(profile.balance);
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

export async function persistBalanceSnapshot(rpc, supplierId, profile, httpStatus) {
  const invoke = async (name, args) => {
    try {
      return await rpc(name, args);
    } catch (error) {
      return { error: { message: error instanceof Error ? error.message : String(error) } };
    }
  };
  const recordFailure = async (code) => {
    const failure = await invoke("baran_supplier_record_balance_failure", {
      p_supplier_id: supplierId, p_http_status: httpStatus,
      p_error_code: code, p_retry_after_seconds: 0,
    });
    return !failure?.error;
  };

  const health = await invoke("baran_supplier_record_health_check", {
    p_supplier_id: supplierId, p_is_healthy: true,
    p_http_status: httpStatus, p_error_message: null,
  });
  if (health?.error) {
    return { success: false, stage: "health_record", error: health.error.message ?? "health_record_failed",
      failureRecorded: await recordFailure("health_record_failed") };
  }

  const balance = await invoke("baran_supplier_record_balance", {
    p_supplier_id: supplierId, p_balance: profile.balance,
    p_currency: profile.currency,
    p_details: { source: "homscard_scheduled_profile_poll", discount: profile.discount, http_status: httpStatus },
  });
  if (balance?.error) {
    return { success: false, stage: "balance_record", error: balance.error.message ?? "balance_record_failed",
      failureRecorded: await recordFailure("balance_record_failed") };
  }
  return { success: true, balanceResult: balance?.data ?? null };
}

export function createHomsCardHmacTimestamp(nowSeconds, randomValue) {
  const now = Math.floor(Number(nowSeconds));
  const random = Math.floor(Number(randomValue));
  if (!Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(random) || random < 0) {
    throw new TypeError("Invalid HomsCard HMAC timestamp inputs");
  }
  return String(now - (random % 240));
}
