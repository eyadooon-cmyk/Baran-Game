import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const security = await readFile(new URL("../account-security.js", import.meta.url), "utf8");
const admin = await readFile(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");

test("email signup and Google OAuth always return to the canonical production origin", () => {
  assert.match(html, /window\.BARAN_AUTH_REDIRECT_URL="https:\/\/baran-game\.pages\.dev\//);
  assert.match(html, /emailRedirectTo:redirect/);
  assert.match(html, /options:\{redirectTo:window\.BARAN_AUTH_REDIRECT_URL\}/);
  assert.doesNotMatch(html, /emailRedirectTo:window\.location\.origin|redirectTo:window\.location\.origin/);
});

test("customer password recovery always returns to the canonical production origin", () => {
  assert.match(security, /const redirectTo=window\.BARAN_AUTH_REDIRECT_URL\|\|"https:\/\/baran-game\.pages\.dev\//);
  assert.doesNotMatch(security, /redirectTo=window\.location\.origin/);
});

test("admin-issued password recovery links do not route users to the legacy GitHub Pages host", () => {
  assert.match(admin, /const redirectTo = "https:\/\/baran-game\.pages\.dev\//);
  assert.doesNotMatch(admin, /eyadooon-cmyk\.github\.io\/Baran-Game/);
});
