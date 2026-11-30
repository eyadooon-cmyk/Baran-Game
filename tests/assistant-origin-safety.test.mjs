import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const admin = readFileSync(new URL("../supabase/functions/baran-admin-assistant/index.ts", import.meta.url), "utf8");
const moderator = readFileSync(new URL("../supabase/functions/baran-moderator-assistant/index.ts", import.meta.url), "utf8");

test("admin assistant CORS matches the deployed Cloudflare Pages origin", () => {
  assert.ok(admin.includes('const allowedOrigin = "https://baran-game.pages.dev";'));
  assert.ok(admin.includes('"Access-Control-Allow-Origin": allowedOrigin'));
  assert.ok(!admin.includes("https://eyadooon-cmyk.github.io"));
});

test("moderator assistant CORS matches the deployed Cloudflare Pages origin", () => {
  assert.ok(moderator.includes('const ORIGIN = "https://baran-game.pages.dev";'));
  assert.ok(moderator.includes('"Access-Control-Allow-Origin": ORIGIN'));
  assert.ok(!moderator.includes("https://eyadooon-cmyk.github.io"));
});
