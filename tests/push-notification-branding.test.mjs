import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../service-worker.js", import.meta.url), "utf8");
const register = readFileSync(new URL("../supabase/functions/baran-push-register/index.ts", import.meta.url), "utf8");

test("phone push notifications use BARAN store branding", () => {
  assert.match(worker, /title: "BARAN GAME"/);
  assert.match(worker, /icon: new URL\("\.\/assets\/baran-logo-original\.png"/);
  assert.match(worker, /badge: new URL\("\.\/assets\/baran-logo-original\.png"/);
});

test("push subscriptions accept only the canonical BARAN production origin", () => {
  assert.match(register, /CANONICAL_ORIGIN = "https:\/\/baran-game\.pages\.dev"/);
  assert.match(register, /new Set\(\[CANONICAL_ORIGIN\]\)/);
  assert.doesNotMatch(register, /eyadooon-cmyk\.github\.io/);
});
