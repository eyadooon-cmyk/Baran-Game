import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const security = await readFile(new URL("../account-security.js", import.meta.url), "utf8");
const admin = await readFile(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
const originGuard = await readFile(new URL("../baran-auth-origin-guard.js", import.meta.url), "utf8");

test("email signup and Google OAuth always return to the canonical production origin", () => {
  assert.match(html, /window\\.BARAN_AUTH_REDIRECT_URL="https:\\/\\/baran-game\\.pages\\.dev\\//);
  assert.match(html, /emailRedirectTo:redirect/);
  assert.match(html, /options:\\{redirectTo:window\\.BARAN_AUTH_REDIRECT_URL\\}/);
  assert.doesNotMatch(html, /emailRedirectTo:window\\.location\\.origin|redirectTo:window\\.location\\.origin/);
});

test("customer password recovery always returns to the canonical production origin", () => {
  assert.match(security, /const redirectTo=window\\.BARAN_AUTH_REDIRECT_URL\\|\\|"https:\\/\\/baran-game\\.pages\\.dev\\//);
  assert.doesNotMatch(security, /redirectTo=window\\.location\\.origin/);
});

test("admin-issued password recovery links do not route users to the legacy GitHub Pages host", () => {
  assert.match(admin, /const redirectTo = "https:\\/\\/baran-game\\.pages\\.dev\\//);
  assert.doesNotMatch(admin, /eyadooon-cmyk\\.github\\.io\\/Baran-Game/);
});

test("legacy GitHub Pages is redirected before Supabase auth state is initialized", () => {
  const guardScript = html.indexOf('src="./baran-auth-origin-guard.js');
  const sdkInitialization = html.indexOf("window.baranSupabaseReady = new Promise");
  assert.ok(guardScript >= 0 && sdkInitialization > guardScript, "legacy redirect script must load before the auth SDK");
  assert.match(originGuard, /location\\.hostname!=="eyadooon-cmyk\\.github\\.io"/);
  assert.match(originGuard, /location\\.replace\\("https:\\/\\/baran-game\\.pages\\.dev"\\+canonicalPath\\+location\\.search\\+location\\.hash\\)/);
});

test("unconfirmed email sign-in failures show a safe resend-confirmation path", () => {
  assert.match(html, /authCode==="email_not_confirmed"/);
  assert.match(html, /id="resendConfirmationButton"/);
  assert.match(html, /sb\\.auth\\.resend\\(\\{/);
  assert.match(html, /type:"signup"[\\s\\S]*?emailRedirectTo:window\\.BARAN_AUTH_REDIRECT_URL/);
  assert.match(html, /document\\.getElementById\\("resendConfirmationButton"\\)\\?\\.classList\\.add\\("hidden"\\)/);
});

test("resend confirmation is wired without adding inline event handlers", () => {
  assert.match(html, /id="resendConfirmationButton" class="full secondary hidden" type="button"/);
  assert.doesNotMatch(html, /id="resendConfirmationButton"[^>]*on(click|change|submit)=/i);
  assert.match(html, /addEventListener\\("click",resendSignupConfirmation\\)/);
});
