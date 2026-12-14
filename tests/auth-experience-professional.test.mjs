import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const authCss = await readFile(new URL("../baran-auth-experience.css", import.meta.url), "utf8");

test("invalid login credentials are shown as a clear Arabic message without exposing provider text", () => {
  assert.ok(html.includes('message.includes("invalid login credentials")'));
  assert.ok(html.includes("البريد الإلكتروني أو كلمة المرور غير صحيحة. تأكد من البيانات وحاول مجدداً."));
  assert.ok(html.includes('say(baranAuthFriendlyError(error,"login"))'));
  assert.ok(!html.includes('say("تعذر تسجيل الدخول: "+error.message)'));
});

test("authentication errors have separate safe messages for confirmation, throttling, captcha and connectivity", () => {
  assert.ok(html.includes("بريدك الإلكتروني غير مؤكّد بعد."));
  assert.ok(html.includes("وصلت لعدد محاولات كبير خلال وقت قصير."));
  assert.ok(html.includes("تعذر إكمال التحقق الأمني."));
  assert.ok(html.includes("تعذر الاتصال بالخدمة حالياً."));
});

test("signup does not reveal whether an email is registered and preserves referral and password checks", () => {
  assert.ok(html.includes("إذا كان هذا البريد مرتبطاً بحساب، جرّب تسجيل الدخول أو استعادة كلمة المرور."));
  assert.ok(html.includes('note.textContent=baranAuthFriendlyError(error,"signup")'));
  assert.ok(html.includes('if(referralCode&&!/^BG-[0-9]{6}$/.test(referralCode))'));
  assert.ok(html.includes("passwordMeetsPolicy(password)"));
  assert.ok(html.includes("checkPasswordExposure(password)"));
  assert.ok(html.includes("emailRedirectTo:redirect"));
});

test("signup and password recovery have responsive premium styles independent of the login container", () => {
  assert.ok(html.includes('href="baran-auth-experience.css?v=1"'));
  assert.ok(authCss.includes("#signupScreen:not(.hidden)"));
  assert.ok(authCss.includes("#signupScreen.auth-card"));
  assert.ok(authCss.includes("#passwordRecoveryScreen.auth-card"));
  assert.ok(authCss.includes("padding:clamp(20px,4vw,34px) clamp(12px,3vw,16px) clamp(32px,6vw,54px)"));
});
