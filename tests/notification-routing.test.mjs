import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../direct-chat.js", import.meta.url), "utf8");
const community = readFileSync(new URL("../community.js", import.meta.url), "utf8");
const guest = readFileSync(new URL("../baran-guest-support-admin.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const center = readFileSync(new URL("../communication-center.js", import.meta.url), "utf8");
const assistant = readFileSync(new URL("../baran-assistant.js", import.meta.url), "utf8");

test("customer direct-chat notifications open the exact conversation ID", () => {
  assert.match(chat, /async function launchCustomerNotification\(id\)[\s\S]*?api\("GET",\{conversation_id:String\(id\)\}\)/);
  assert.match(chat, /openBaranDirectChatNotification=async function\(item,audience\)[\s\S]*?launchCustomerNotification\(String\(item\.entity_id\)\)/);
  assert.match(chat, /deferCustomerThreadLoad=true;openPage\(false\);deferCustomerThreadLoad=false/);
});

test("admin customer-registration alerts open the matching customer record", () => {
  assert.match(community, /isAdmin&&entityType==="customer"&&entityId[\s\S]*?showAdminPanel\("users"\)[\s\S]*?data-customer-id=/);
});

test("guest-support alerts open the matching guest ticket thread", () => {
  assert.match(community, /entityType==="baran_guest_support_tickets"&&entityId[\s\S]*?openBaranGuestSupportNotification/);
  assert.match(guest, /card\.dataset\.ticketId=String\(t\.id\)/);
  assert.match(guest, /openBaranGuestSupportNotification=async function\(id\)[\s\S]*?openGuestAdminThread\(ticket\)/);
});

test("customer support is organized into a dedicated messaging workspace", () => {
  assert.ok(center.includes("baranCustomerCommunicationCenter"));
  assert.ok(center.includes("customer-comm-tabs"));
  assert.ok(center.includes('pane.id="customer-comm-pane-"+id'));
  assert.ok(center.includes("openBaranDirectChatCustomer"));
  assert.ok(chat.includes("window.openBaranDirectChatCustomer=()=>openPage(false)"));
});

test("floating customer support robot opens the assistant tab directly", () => {
  assert.match(assistant, /showSection\("support", null\)[\s\S]*?BaranCustomerCommunicationCenter\?\.openTab\)[\s\S]*?BaranCustomerCommunicationCenter\.openTab\("assistant"\)/);
  assert.match(center, /window\.BaranCustomerCommunicationCenter=\{[\s\S]*?openTab\(id\)[\s\S]*?activate\(id\)/);
  assert.match(center, /activeTab\(\)[\s\S]*?aria-selected/);
});

test("floating support robot closes on the second tap", () => {
  assert.match(assistant, /if \(isSupportVisible && fab\?\.classList\.contains\("is-open"\)\) \{[\s\S]*?closeBaranSupportAssistant\(\);[\s\S]*?return;/);
  assert.match(assistant, /function closeBaranSupportAssistant\(\)[\s\S]*?fab\.classList\.remove\("is-open"\)[\s\S]*?setAttribute\("aria-expanded", "false"\)/);
});

test("admin messages workspace exposes the direct-chat inbox", () => {
  assert.ok(center.includes('bcc-direct-chat-launch') && center.includes('window.openBaranDirectChatInbox'));
  assert.ok(chat.includes('window.openBaranDirectChatInbox=()=>openPage(true)'));
});

test("customer notification bell opens its compact alert dropdown; full inbox is separate", () => {
  const open = html.slice(html.indexOf("function openCustomerNotifications(){"), html.indexOf("function openFullNotificationCenter(", html.indexOf("function openCustomerNotifications(){")));
  assert.match(open, /modal\.classList\.remove\("hidden"\)/);
  assert.match(open, /loadCustomerNotifications\(\)/);
  assert.doesNotMatch(open, /BaranCustomerCommunicationCenter/);
  const full = html.slice(html.indexOf("function openFullNotificationCenter("), html.indexOf("function closeCustomerNotifications(", html.indexOf("function openFullNotificationCenter(")));
  assert.match(full, /showSection\("customerNotificationsPage",null\)/);
  assert.match(html, /if\(id==="customerNotificationsPage"&&currentUser&&typeof loadMyNotifications==="function"\)void loadMyNotifications\(\)/);
  assert.doesNotMatch(full, /openTab\("notifications"\)/);
  assert.match(html, /more\.onclick=\(\)=>openFullNotificationCenter\(\)/);
});

test("push deep links remain pending while locked and explain how to resume", () => {
  assert.match(html, /if\(lockScreen&&!lockScreen\.classList\.contains\("hidden"\)\)\{/);
  assert.match(html, /وصلك إشعار\. افتح قفل التطبيق أولاً/);
  assert.match(html, /رابط الإشعار محفوظ، لكن واجهة التطبيق لم تفتح بعد/);
  assert.match(html, /function showBaranPushDeepLinkNotice\(messageText\)/);
  assert.match(html, /showApp\(data\.user\);[\s\S]*?await openBaranPushNotificationFromUrl\(\)/);
});

test("customer support notifications select the tickets tab in the unified center", () => {
  assert.match(community, /if\(!isAdmin&&section==="support"\)[\s\S]*?openTab\("tickets"\)/);
});
