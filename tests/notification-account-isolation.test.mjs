import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const register = readFileSync(new URL("../supabase/functions/baran-push-register/index.ts", import.meta.url), "utf8");

test("notification inbox loads every audience belonging to the authenticated recipient", () => {
  const start = html.indexOf("async function loadCustomerNotifications()");
  const end = html.indexOf("async function markCustomerNotificationRead(", start);
  assert.ok(start >= 0 && end > start);
  const loader = html.slice(start, end);
  assert.match(loader, /select\("id,audience,kind,title,body,entity_type,entity_id,read_at,created_at"\)/);
  assert.match(loader, /\.eq\("recipient_id",expectedUserId\)/);
  assert.doesNotMatch(loader, /\.eq\("audience",audience\)/);
  assert.match(loader, /buildBaranNotificationCard\(item,item\.audience\|\|"customer"\)/);
});

test("push registration transfers a shared endpoint to the authenticated account before upsert", () => {
  const transfer = register.indexOf('.delete().eq("endpoint", sub.endpoint).neq("user_id", authData.user.id)');
  const upsert = register.indexOf('.upsert({', transfer);
  assert.ok(transfer >= 0 && upsert > transfer, "old account ownership must be removed before the new account is saved");
  assert.match(register, /previousOwnerError/);
});

test("logout unregisters this account's push subscription before ending its session", () => {
  const start = html.indexOf("async function signOut()");
  const end = html.indexOf("\nasync function copyShamCashReceiver", start);
  assert.ok(start >= 0 && end > start);
  const logout = html.slice(start, end);
  assert.match(logout, /await unregisterBaranPushNotifications\(\);[\s\S]*?await sb\.auth\.signOut/);
  assert.doesNotMatch(logout, /Keep this device subscription available/);
});

test("realtime notification updates refresh the unified communication-center inbox", () => {
  const enhancements = readFileSync(new URL("../notification-enhancements.js", import.meta.url), "utf8");
  const start = enhancements.indexOf("function refreshInbox()");
  const end = enhancements.indexOf("\n  function startRealtime", start);
  assert.ok(start >= 0 && end > start);
  const refresh = enhancements.slice(start, end);
  assert.match(refresh, /window\.loadCustomerNotifications\(\)/);
  assert.match(refresh, /window\.loadMyNotifications\(\)/);
});

test("unified inbox includes admin and customer rows for the same authenticated recipient", () => {
  const community = readFileSync(new URL("../community.js", import.meta.url), "utf8");
  const start = community.indexOf("async function loadMyNotifications()");
  const end = community.indexOf("async function openBaranNotificationTarget", start);
  assert.ok(start >= 0 && end > start);
  const loader = community.slice(start, end);
  assert.match(loader, /select\("id,audience,kind,title,body,entity_type,entity_id,read_at,created_at"\)/);
  assert.match(loader, /\.eq\("recipient_id",expectedUserId\)/);
  assert.doesNotMatch(loader, /\.eq\("audience","customer"\)/);
  assert.match(loader, /item\.audience==="admin"/);
  assert.match(loader, /buildBaranNotificationCard\(item,item\.audience\|\|"customer"\)/);
});

test("changed notification scripts use cache-busted asset versions", () => {
  assert.match(html, /notification-enhancements\.js\?v=20261212-inbox-refresh-v1/);
  assert.match(html, /community\.js\?v=20261212-unified-inbox-v1/);
});

test("unsubscribing removes all stale account bindings for the exact browser endpoint", () => {
  const removeStart = register.indexOf('if (body.action === "remove")');
  const removeEnd = register.indexOf("const sub = body.subscription", removeStart);
  assert.ok(removeStart >= 0 && removeEnd > removeStart);
  const removeBlock = register.slice(removeStart, removeEnd);
  assert.match(removeBlock, /\.delete\(\)\.eq\("endpoint", endpoint\)/);
  assert.doesNotMatch(removeBlock, /\.eq\("user_id", authData\.user\.id\)/);
});
