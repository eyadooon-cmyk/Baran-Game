/**
 * Derives one-way HomsCard credential fingerprints in memory.
 *
 * Raw credentials are accepted only as function inputs, never returned,
 * logged, serialized, or retained by this module.
 */
const encoder = new TextEncoder();

async function fingerprint(secret, field) {
  if (typeof secret !== "string" || secret.length === 0 || secret.length > 8192) {
    throw new TypeError(`Invalid ${field}`);
  }
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  const hex = Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return `sha256:${hex}`;
}

export async function buildHomsCardCredentialMetadata(input) {
  if (!input || typeof input !== "object") {
    return { ok: false, reason: "invalid_input" };
  }
  try {
    const credentialKeyFingerprint = await fingerprint(input.apiToken, "apiToken");
    const hasHmacSecret = typeof input.hmacSecret === "string" && input.hmacSecret.length > 0;
    if (input.hmacSecret != null && typeof input.hmacSecret !== "string") {
      return { ok: false, reason: "invalid_hmac_secret" };
    }
    const requestHmacKeyFingerprint = hasHmacSecret
      ? await fingerprint(input.hmacSecret, "hmacSecret")
      : null;
    return {
      ok: true,
      metadata: Object.freeze({
        credentialKeyFingerprint,
        requestHmacKeyFingerprint,
        // The supplier uses a custom api-token header. Do not call it Bearer.
        requestAuthScheme: hasHmacSecret ? "hmac-sha256" : "unknown",
      }),
    };
  } catch {
    // Do not echo secret values or cryptographic input details in errors.
    return { ok: false, reason: "invalid_credential_material" };
  }
}
