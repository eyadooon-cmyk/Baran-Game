import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildHomsCardCredentialMetadata } from "../../supabase/functions/_shared/homscard-credential-fingerprint.mjs";

const sha256 = value => "sha256:" + createHash("sha256").update(value, "utf8").digest("hex");

test("fingerprints custom api-token credential without assuming Bearer", async () => {
  const apiToken = "test-api-token-value";
  const result = await buildHomsCardCredentialMetadata({ apiToken });
  assert.equal(result.ok, true);
  assert.equal(result.metadata.credentialKeyFingerprint, sha256(apiToken));
  assert.equal(result.metadata.requestHmacKeyFingerprint, null);
  assert.equal(result.metadata.requestAuthScheme, "unknown");
  assert.equal(JSON.stringify(result).includes(apiToken), false);
});

test("fingerprints optional HMAC secret separately", async () => {
  const apiToken = "test-api-token-value";
  const hmacSecret = "test-hmac-secret-value";
  const result = await buildHomsCardCredentialMetadata({ apiToken, hmacSecret });
  assert.equal(result.ok, true);
  assert.equal(result.metadata.credentialKeyFingerprint, sha256(apiToken));
  assert.equal(result.metadata.requestHmacKeyFingerprint, sha256(hmacSecret));
  assert.equal(result.metadata.requestAuthScheme, "hmac-sha256");
  assert.equal(JSON.stringify(result).includes(apiToken), false);
  assert.equal(JSON.stringify(result).includes(hmacSecret), false);
});

test("rejects absent, empty, or oversized api-token values without exposing input", async () => {
  for (const apiToken of [null, "", "x".repeat(8193)]) {
    const result = await buildHomsCardCredentialMetadata({ apiToken });
    assert.deepEqual(result, { ok: false, reason: "invalid_credential_material" });
    if (typeof apiToken === "string" && apiToken.length > 0) {
      assert.equal(JSON.stringify(result).includes(apiToken), false);
    }
  }
});

test("rejects non-string HMAC material without exposing input", async () => {
  const result = await buildHomsCardCredentialMetadata({ apiToken: "valid-token", hmacSecret: 12345 });
  assert.deepEqual(result, { ok: false, reason: "invalid_hmac_secret" });
});
