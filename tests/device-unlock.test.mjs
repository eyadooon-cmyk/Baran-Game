import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../device-unlock.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("device PIN is salted and derived with PBKDF2", () => {
  assert.match(source, /PBKDF2/);
  assert.match(source, /iterations:310000/);
  assert.match(source, /salt:b64u\(salt\),hash/);
  assert.doesNotMatch(source, /localStorage\.setItem\([^\n]*pin\s*[,)]/);
});

test("biometric unlock requires platform authenticator user verification", () => {
  assert.match(source, /authenticatorAttachment:"platform"/);
  assert.match(source, /userVerification:"required"/);
  assert.match(source, /navigator\.credentials\.create/);
  assert.match(source, /navigator\.credentials\.get/);
});

test("assertions validate challenge, origin, relying party and signature", () => {
  for (const fragment of [
    'client.type!=="webauthn.get"',
    "client.challenge!==b64u(challenge)",
    "client.origin!==location.origin",
    'crypto.subtle.digest("SHA-256",new TextEncoder().encode(location.hostname))',
    "crypto.subtle.verify(verifyAlgorithm,key,signature,signed)"
  ]) assert.ok(source.includes(fragment), "missing validation: " + fragment);
});

test("quick unlock remains device-local and password fallback stays available", () => {
  assert.match(source, /convenience lock/i);
  assert.match(source, /does not replace server-side Supabase authentication/i);
  assert.match(html, /id="lockPassword"/);
  assert.match(html, /submitLock\(\)/);
  assert.match(html, /device-unlock\.js\?v=/);
});

test("Google session restore only uses quick unlock when configured", () => {
  assert.match(html, /localStorage\.getItem\("baran\.deviceUnlock\.v1\."\+welcomeUser\.id\)/);
});

test("settings status updates do not retrigger the MutationObserver indefinitely", () => {
  assert.match(source, /el\s*&&\s*el\.textContent!==text\)el\.textContent=text/);
  assert.match(source, /new MutationObserver\(setupPanel\)\.observe\(settings,\{childList:true,subtree:true\}\)/);
});

test("device password reauthentication includes a fresh Turnstile CAPTCHA token", () => {
  const turnstile = readFileSync(new URL("../baran-turnstile-auth.js", import.meta.url), "utf8");
  assert.match(turnstile, /device:""/);
  assert.match(turnstile, /window\.baranEnsureTurnstile=async function/);
  assert.match(source, /baranEnsureTurnstile\("device","baranDeviceTurnstile"\)/);
  assert.match(source, /baranTurnstileToken\("device"\)/);
  assert.match(source, /signInWithPassword\(\{email,password,options:\{captchaToken\}\}\)/);
});

test("native lock screen is biometric-first with a password fallback", () => {
  assert.match(source, /baranNativeLockPanel/);
  assert.match(source, /فتح بالبصمة/);
  assert.match(source, /الدخول بكلمة المرور/);
  assert.match(source, /baran-lock-pin/);
  assert.match(source, /baran-lock-emblem/);
  assert.match(source, /baranLockSignOut/);
});
test("native PIN entry validates six to twelve digits", () => {
  assert.ok(source.includes('if(!/^\\d{6,12}$/.test(pin))'));
});

test("PIN and password are grouped behind a clear alternative sign-in action", () => {
  assert.match(source, /baranLockAlternativesToggle/);
  assert.match(source, /طريقة أخرى؟ استخدم PIN أو كلمة المرور/);
  assert.match(source, /id="baranLockAlternatives" hidden/);
  assert.match(source, /إخفاء طرق الدخول الأخرى/);
  assert.match(source, /فتح باستخدام PIN/);
  assert.match(source, /الدخول بكلمة المرور/);
});
