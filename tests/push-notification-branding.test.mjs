import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../service-worker.js", import.meta.url), "utf8");
const register = readFileSync(new URL("../supabase/functions/baran-push-register/index.ts", import.meta.url), "utf8");

test("phone push notifications use BARAN store branding", () => {
  assert.ok(worker.includes('title: "BARAN GAME"'));
  assert.ok(worker.includes('icon: new URL("./assets/baran-logo-original.png"'));
  assert.ok(worker.includes('badge: new URL("./assets/baran-logo-original.png"'));
});

test("push subscriptions accept only the canonical BARAN production origin", () => {
  assert.ok(register.includes('const CANONICAL_ORIGIN = "https://baran-game.pages.dev";'));
  assert.ok(register.includes("new Set([CANONICAL_ORIGIN])"));
  assert.ok(!register.includes("eyadooon-cmyk.github.io"));
});
