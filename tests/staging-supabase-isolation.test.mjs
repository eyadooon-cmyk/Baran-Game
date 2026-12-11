import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const runtimeFiles = [
  "index.html",
  "customer-center.js",
  "baran-visitor-analytics.js",
  "baran-guest-support.js",
  "baran-guest-support-admin.js",
  "baran-turnstile-auth.js",
  "admin-work-plan.html",
  "baran-ai-control-center.html"
];

test("staging runtime config targets only the isolated Supabase project", () => {
  const config = read("baran-runtime-config.js");
  assert.match(config, /environment:\s*"staging"/);
  assert.match(config, /tjvuqgcyvbowyfenrpau/);
  assert.match(config, /sb_publishable_/);
  assert.match(config, /turnstileSiteKey/);
  assert.match(config, /baran-game\.pages\.dev/);
});

test("browser runtime files do not hardcode production Supabase endpoints or keys", () => {
  for (const path of runtimeFiles) {
    const source = read(path);
    assert.doesNotMatch(source, /yabpmdzsiuyxxkcqakfs\.supabase\.co/, path);
    assert.doesNotMatch(source, /sb_publishable_lAcsTuoMnqyAv8jAz-SCVg_Jyc6T6Un/, path);
    assert.doesNotMatch(source, /0x4AAAAAAGNY2P5q5hGyUECS/, path);
  }
});

test("all isolated runtime consumers read the shared config", () => {
  for (const path of runtimeFiles) {
    const source = read(path);
    assert.match(source, /BARAN_RUNTIME_CONFIG/, path);
  }
});

test("staging storefront is excluded from search indexing", () => {
  const html = read("index.html");
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  assert.doesNotMatch(html, /rel="canonical" href="https:\/\/baran-game\.pages\.dev/);
});
