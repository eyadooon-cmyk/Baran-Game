import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const community = readFileSync(new URL("../community.js", import.meta.url), "utf8");
const enhancements = readFileSync(new URL("../notification-enhancements.js", import.meta.url), "utf8");
const center = readFileSync(new URL("../communication-center.js", import.meta.url), "utf8");

test("notification bell opens a compact notification-only dropdown; full inbox remains a separate destination", () => {
  const start = html.indexOf("function openCustomerNotifications(){");
  const end = html.indexOf("\nfunction openFullNotificationCenter(", start);
  assert.ok(start >= 0 && end > start);
  const opener = html.slice(start, end);
  assert.match(opener, /modal\.classList\.remove\("hidden"\)/);
  assert.match(opener, /loadCustomerNotifications\(\)/);
  assert.doesNotMatch(opener, /center\.openTab/);
  assert.match(html, /function openFullNotificationCenter\(\)/);
  assert.match(html, /showSection\("customerNotificationsPage",null\)/);
  assert.match(html, /if\(id==="customerNotificationsPage"&&currentUser&&typeof loadMyNotifications==="function"\)void loadMyNotifications\(\)/);
  assert.doesNotMatch(html, /openTab\("notifications"\)/);
  assert.match(html, /more\.onclick=\(\)=>openFullNotificationCenter\(\)/);
  assert.match(html, /entity_type\|\|\"\"\)\.toLowerCase\(\)!==\"direct_chat\"/);
});

test("customer notification actions refresh one canonical inbox rather than a hidden legacy modal", () => {
  const start = html.indexOf("async function markCustomerNotificationRead(");
  const end = html.indexOf("\nfunction openCustomerNotifications(", start);
  assert.ok(start >= 0 && end > start);
  const markRead = html.slice(start, end);
  assert.match(markRead, /await loadMyNotifications\(\)/);
  assert.doesNotMatch(markRead, /await loadCustomerNotifications\(\)/);
  const refreshStart = enhancements.indexOf("function refreshInbox()");
  const refreshEnd = enhancements.indexOf("\n  function startRealtime", refreshStart);
  const refresh = enhancements.slice(refreshStart, refreshEnd);
  assert.match(refresh, /window\.loadMyNotifications\(\)/);
  assert.doesNotMatch(refresh, /window\.loadCustomerNotifications\(\)/);
});

test("search, filters, read-all and archive controls are mounted on the visible customer inbox", () => {
  assert.match(center, /createToolbar\("myNotifications","customer"\)/);
  assert.match(center, /#myNotifications \.notification-item/);
  assert.match(center, /const audiences=kind==="admin"\?\["admin"\]:\["customer","admin"\]/);
  assert.match(center, /#customerNotificationsPage \.baran-comm-filters/);
  assert.match(center, /#customerNotificationsPage #myNotifications \.notification-item\.unread/);
});

test("support, order, wallet and other notification destinations retain the existing router", () => {
  assert.match(community, /async function openBaranNotificationTarget\(item,audience\)/);
  assert.match(community, /if\(entityType==="direct_chat"\)/);
  assert.match(community, /if\(isAdmin&&isOrderTarget\)/);
  assert.match(community, /if\(isAdmin&&isSupportTarget\)/);
  assert.match(community, /if\(!isAdmin&&section==="support"\)/);
});


test("customer notifications are structurally separate from the support workspace", () => {
  const page = html.indexOf('id="customerNotificationsPage"');
  const support = html.indexOf('id="support"');
  const inbox = html.indexOf('id="myNotifications"');
  assert.ok(page >= 0 && support > page && inbox > page && inbox < support, "standalone notification page must precede and be separate from support");
  assert.match(html, /if\(id==="support"&&typeof window\.mountBaranCustomerCommunicationCenter==="function"\)window\.mountBaranCustomerCommunicationCenter\(\)/);
  const customerCenter = center.slice(center.indexOf("function mountCustomer(){"),center.indexOf("\nfunction mount(){"));
  assert.match(customerCenter, /\["messages","الرسائل المباشرة"/);
  assert.match(customerCenter, /\["tickets","تذاكر الدعم"/);
  assert.doesNotMatch(customerCenter,/\["notifications"/);
  assert.match(customerCenter, /move\(ticket,panes\.tickets\.pane\);move\(history,panes\.tickets\.pane\)/);
});
