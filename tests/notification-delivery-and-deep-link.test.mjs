import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const dispatch = await readFile(new URL("../supabase/functions/baran-push-dispatch/index.ts", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const community = await readFile(new URL("../community.js", import.meta.url), "utf8");
const serviceWorker = await readFile(new URL("../service-worker.js", import.meta.url), "utf8");

test("push delivery state writes are verified and retried instead of silently ignored", () => {
  const helperStart = dispatch.indexOf("async function persistDeliveryState(");
  const helperEnd = dispatch.indexOf("\n}\n", helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helper = dispatch.slice(helperStart, helperEnd);
  assert.match(helper, /\.select\("id"\)/);
  assert.match(helper, /\.maybeSingle\(\)/);
  assert.match(helper, /if \(!error && data\?\.id\) return true/);
  assert.match(helper, /attempt < 3/);
  assert.match(helper, /push delivery state persistence failed/);
  assert.doesNotMatch(dispatch.slice(dispatch.indexOf("let sent ="), dispatch.indexOf("return json(result")), /\.from\("baran_push_delivery_logs"\)\.update/);
});

test("provider acceptance with an unpersisted log is surfaced as a retryable server error", () => {
  assert.match(dispatch, /accepted_unrecorded/);
  assert.match(dispatch, /log_persistence_failures/);
  assert.match(dispatch, /return json\(result, logPersistenceFailures > 0 \? 503 : 200\)/);
  assert.match(dispatch, /push accepted by provider but delivery state is not durable/);
});

test("notification preferences are fail-closed when the preference read errors", () => {
  const start = dispatch.indexOf("const { data: preferences, error: preferencesError }");
  const category = dispatch.indexOf("const textForCategory", start);
  assert.ok(start >= 0 && category > start);
  const preferenceBlock = dispatch.slice(start, category);
  assert.match(preferenceBlock, /if \(preferencesError\)/);
  assert.match(preferenceBlock, /return json\(\{ error: "Could not verify notification preferences" \}, 503\)/);
});

test("intentional push skips expose a structured reason in edge logs", () => {
  for (const reason of ["private_chat_open", "category_muted", "quiet_hours", "no_subscriptions"]) {
    assert.ok(dispatch.includes('reason: "' + reason + '"'), "missing structured skip reason: " + reason);
  }
  assert.match(dispatch, /BARAN_PUSH_SKIPPED/);
});

test("password login resumes a notification deep link after the app opens", () => {
  const start = html.indexOf("async function signIn(){");
  const end = html.indexOf("\nfunction ", start + 10);
  assert.ok(start >= 0 && end > start);
  const login = html.slice(start, end);
  const show = login.indexOf("showApp(data.user)");
  const resume = login.indexOf("await openBaranPushNotificationFromUrl()");
  assert.ok(show >= 0 && resume > show, "login must resume the push target after showApp");
});

test("deep-link parameters remain available until the notification is loaded and routed", () => {
  const start = html.indexOf("async function openBaranPushNotificationFromUrlOnce(){");
  const end = html.indexOf("\nfunction openBaranPushNotificationFromUrl(){", start);
  assert.ok(start >= 0 && end > start);
  const handler = html.slice(start, end);
  const clear = handler.lastIndexOf("clearPushTargetFromUrl();");
  const fetch = handler.indexOf('.eq("id",notificationId).eq("recipient_id",currentUser.id)');
  const route = handler.indexOf("await openBaranNotificationTarget(item,item.audience||audience)");
  assert.ok(fetch >= 0 && route > fetch && clear > route, "URL cleanup must follow successful recipient-scoped fetch and routing");
  assert.match(handler, /Keep the deep link and show the actual failure on mobile/);
  assert.match(handler, /\.eq\("recipient_id",currentUser\.id\)/);
});

test("service-worker notification clicks stay within BARAN origin and scope", () => {
  const start = serviceWorker.indexOf('self.addEventListener("notificationclick"');
  const end = serviceWorker.indexOf('\nself.addEventListener("install"', start);
  assert.ok(start >= 0 && end > start);
  const click = serviceWorker.slice(start, end);
  assert.match(click, /target\.origin !== scopeUrl\.origin/);
  assert.match(click, /target\.pathname\.startsWith\(scopeUrl\.pathname\)/);
  assert.match(click, /searchParams\.set\("baran_notification"/);
  assert.match(click, /client\.navigate\(targetUrl\)/);
  assert.match(click, /clients\.openWindow\(targetUrl\)/);
});

test("admin notification deep links wait for the asynchronous admin authorization started by showApp", () => {
  const showAppStart = html.indexOf("function showApp(user){");
  const signInStart = html.indexOf("async function signIn(){");
  assert.ok(showAppStart >= 0 && signInStart > showAppStart);
  const showApp = html.slice(showAppStart, signInStart);
  assert.match(showApp, /window\.baranAdminAccessPromise=checkAdminAccess\(\)/);
  const routerStart = community.indexOf("async function openBaranNotificationTarget(item,audience){");
  assert.ok(routerStart >= 0);
  const router = community.slice(routerStart);
  const wait = router.indexOf("if(isAdmin&&!baranAdminPanelAuthorized){");
  const route = router.indexOf('showSection("admin",null)');
  assert.ok(wait >= 0 && route > wait, "admin authorization must be awaited before any admin route");
  assert.match(router.slice(wait, route), /await accessCheck/);
  assert.match(router.slice(wait, route), /throw new Error\("تعذر التحقق من صلاحية لوحة الإدارة/);
});


test("failed notification deep links show a visible retry instead of silently remaining on home", () => {
  assert.match(html, /baranPushDeepLinkNotice/);
  assert.match(html, /إعادة محاولة فتح الإشعار/);
  assert.match(html, /لم نعثر على إشعار الاختبار ضمن هذا الحساب/);
  assert.match(html, /Keep the deep link and show the actual failure on mobile/);
  assert.match(html, /function showBaranPushDeepLinkNotice\(messageText\)/);
  assert.match(html, /if\(lockScreen&&!lockScreen\.classList\.contains\("hidden"\)\)\{/);
  assert.match(html, /وصلك إشعار\. افتح قفل التطبيق أولاً/);
  assert.match(html, /رابط الإشعار محفوظ، لكن واجهة التطبيق لم تفتح بعد/);
});

test("admin monitor notification routing verifies that the admin section actually opened", () => {
  const start = community.indexOf('if(isAdmin&&kind.includes("monitor")){');
  const end = community.indexOf("\n  // Dedicated admin deposit route", start);
  assert.ok(start >= 0 && end > start);
  const monitorRoute = community.slice(start, end);
  assert.match(monitorRoute, /activeSection\?\.id!=="admin"/);
  assert.match(monitorRoute, /وحدات لوحة الإدارة لم تكتمل جاهزيتها بعد/);
  assert.match(monitorRoute, /await showAdminPanel\("security"\)/);
});


test("Supabase SIGNED_IN events resume pending notification links after the app mounts", () => {
  const listenerStart = html.indexOf("sb.auth.onAuthStateChange((event,session)=>{");
  const listenerEnd = html.indexOf("\n    });", listenerStart);
  assert.ok(listenerStart >= 0 && listenerEnd > listenerStart);
  const listener = html.slice(listenerStart, listenerEnd);
  assert.match(listener, /event==="SIGNED_IN"&&session\?\.user/);
  assert.match(listener, /window\.setTimeout\(\(\)=>\{/);
  assert.match(listener, /currentUser\?\.id!==session\.user\.id/);
  assert.match(listener, /appShell\.classList\.contains\("hidden"\)/);
  assert.match(listener, /openBaranPushNotificationFromUrl\(\)\.catch/);
});

test("notification deep-link resume calls share one in-flight routing promise", () => {
  assert.match(html, /async function openBaranPushNotificationFromUrlOnce\(\)/);
  const start = html.indexOf("function openBaranPushNotificationFromUrl(){");
  const end = html.indexOf("\nfunction showGuestAccountPrompt", start);
  assert.ok(start >= 0 && end > start);
  const wrapper = html.slice(start, end);
  assert.match(wrapper, /if\(window\.baranPushDeepLinkPromise\)return window\.baranPushDeepLinkPromise/);
  assert.match(wrapper, /openBaranPushNotificationFromUrlOnce\(\)/);
  assert.match(wrapper, /window\.baranPushDeepLinkPromise=guarded/);
  assert.match(wrapper, /window\.baranPushDeepLinkPromise=null/);
});
