import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../baran-push-invite.css", import.meta.url), "utf8");

test("push invitation is a compact top banner, not a blocking modal", () => {
  assert.ok(html.includes('class="baran-welcome-overlay baran-push-invite-top hidden"'));
  assert.ok(css.includes(".baran-push-invite-top{inset:max(8px,env(safe-area-inset-top))"));
  assert.ok(html.includes("baran-push-invite.css?v=20261222-one-time-v1"));
  assert.ok(html.includes('role="region" aria-label="تفعيل إشعارات BARAN GAME"'));
  assert.ok(!html.includes('id="baranPushInvite" class="baran-welcome-overlay hidden" role="dialog"'));
});

test("push invitation is shown once per signed-in account on this browser", () => {
  assert.ok(html.includes('const inviteKey="baran_push_invite_shown_v1:"+String(currentUser.id||"")'));
  assert.ok(html.includes('if(localStorage.getItem(inviteKey)==="1")return;'));
  assert.ok(html.includes('localStorage.setItem(inviteKey,"1")'));
  assert.ok(html.includes('Notification.permission==="granted")return;'));
});

test("push invitation is triggered after login and after the first welcome is closed", () => {
  const showApp = html.slice(html.indexOf("function showApp(user){"), html.indexOf("\nfunction openSignupScreen(){"));
  const closeWelcome = html.slice(html.indexOf("function closeBaranFirstWelcome(){"), html.indexOf("\nfunction showBaranPushInvite(){"));
  assert.ok(showApp.includes("showBaranPushInvite()"));
  assert.ok(closeWelcome.includes("showBaranPushInvite"));
});

test("dismissing the invitation does not schedule another automatic reminder", () => {
  const dismiss = html.slice(html.indexOf("function dismissBaranPushInvite(){"), html.indexOf("\nasync function enableBaranPushFromInvite(){"));
  assert.ok(dismiss.includes('invite.classList.add("hidden")'));
  assert.ok(!dismiss.includes("setTimeout"));
  assert.ok(!html.includes("baran_push_invite_dismissed_until"));
});
