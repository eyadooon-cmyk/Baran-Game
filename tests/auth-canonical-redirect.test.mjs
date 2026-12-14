import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const security = await readFile(new URL("../account-security.js", import.meta.url), "utf8");
const admin = await readFile(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
const originGuard = await readFile(new URL("../baran-auth-origin-guard.js", import.meta.url), "utf8");

test("email signup and Google OAuth always return to the canonical production origin", () => {
  assert.ok(html.includes('window.BARAN_AUTH_REDIRECT_URL="https://baran-game.pages.dev/"'));
  assert.ok(html.includes("emailRedirectTo:redirect"));
  assert.ok(html.includes("options:{redirectTo:window.BARAN_AUTH_REDIRECT_URL}"));
  assert.ok(!html.includes("emailRedirectTo:window.location.origin"));
  assert.ok(!html.includes("redirectTo:window.location.origin"));
});

test("customer password recovery always returns to the canonical production origin", () => {
  assert.ok(security.includes('const redirectTo=window.BARAN_AUTH_REDIRECT_URL||"https://baran-game.pages.dev/"'));
  assert.ok(!security.includes("redirectTo=window.location.origin"));
});

test("admin-issued password recovery links do not route users to the legacy GitHub Pages host", () => {
  assert.ok(admin.includes('const redirectTo = "https://baran-game.pages.dev/"'));
  assert.ok(!admin.includes("eyadooon-cmyk.github.io/Baran-Game"));
});

test("legacy GitHub Pages is redirected before Supabase auth state is initialized", () => {
  const guardScript = html.indexOf('src="./baran-auth-origin-guard.js');
  const sdkInitialization = html.indexOf("window.baranSupabaseReady = new Promise");
  assert.ok(guardScript >= 0 && sdkInitialization > guardScript);
  assert.ok(originGuard.includes('location.hostname!=="eyadooon-cmyk.github.io"'));
  assert.ok(originGuard.includes('location.replace("https://baran-game.pages.dev"+canonicalPath+location.search+location.hash)'));
});

test("unconfirmed email sign-in failures show a safe resend-confirmation path", () => {
  assert.ok(html.includes('authCode==="email_not_confirmed"'));
  assert.ok(html.includes('id="resendConfirmationButton"'));
  assert.ok(html.includes("sb.auth.resend({"));
  assert.ok(html.includes('type:"signup"'));
  assert.ok(html.includes("emailRedirectTo:window.BARAN_AUTH_REDIRECT_URL"));
  assert.ok(html.includes('document.getElementById("resendConfirmationButton")?.classList.add("hidden")'));
});

test("resend confirmation is wired without adding inline event handlers", () => {
  assert.ok(html.includes('id="resendConfirmationButton" class="full secondary hidden" type="button"'));
  assert.ok(!/id="resendConfirmationButton"[^>]*on(click|change|submit)=/i.test(html));
  assert.ok(html.includes('addEventListener("click",resendSignupConfirmation)'));
});
