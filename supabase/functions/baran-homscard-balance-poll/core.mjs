export function parseRetryAfterSeconds(value: string | null, nowMs = Date.now()): number {
  if (!value) return 0;
  const seconds = Number(value.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(3600, Math.ceil(seconds));
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return 0;
  return Math.min(3600, Math.max(0, Math.ceil((date - nowMs) / 1000)));
}

export function buildProfileRequest(baseUrl: string, balancePath: string): { url: string; signingPath: string } {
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

export function normalizeHomsCardProfile(payload: unknown, configuredCurrency: string): {
  balance: number; currency: string; discount: number | null;
} {
  if (!payload || typeof payload !== "object" || (payload as any).status !== "OK") {
    throw new TypeError("HomsCard profile response is not successful");
  }
  const profile = (payload as any).data;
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
