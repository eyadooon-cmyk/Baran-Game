import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const community = await readFile(new URL("../community.js", import.meta.url), "utf8");

test("customer notification bell verifies the active Supabase session before private-table reads", () => {
  const start = html.indexOf("async function loadCustomerNotifications()");
  const end = html.indexOf("async function markCustomerNotificationRead(", start);
  assert.ok(start >= 0 && end > start, "notification loader must remain present");
  const loader = html.slice(start, end);
  const sessionCheck = loader.indexOf("await sb.auth.getSession()");
  const privateRead = loader.indexOf('sb.from("baran_notifications")');
  assert.ok(sessionCheck >= 0 && privateRead > sessionCheck, "session must be verified before notification queries");
  assert.match(loader, /authState\.session\.user\?\.id!==expectedUserId/);
  assert.match(loader, /currentUser\?\.id!==expectedUserId/);
});

test("community notification loader rejects stale UI users before private-table reads", () => {
  const start = community.indexOf("async function loadMyNotifications()");
  const end = community.indexOf("\nasync function ", start + 10);
  assert.ok(start >= 0 && end > start, "community notification loader must remain present");
  const loader = community.slice(start, end);
  const sessionCheck = loader.indexOf("await sb.auth.getSession()");
  const privateRead = loader.indexOf('sb.from("baran_notifications")');
  assert.ok(sessionCheck >= 0 && privateRead > sessionCheck, "session must be verified before notification queries");
  assert.match(loader, /authState\.session\.user\?\.id!==expectedUserId/);
  assert.match(loader, /currentUser\?\.id!==expectedUserId/);
});

test("installed app cannot remain stuck on the session boot screen when auth restoration stalls", () => {
  const start = html.indexOf("async function restoreSession()");
  const end = html.indexOf("\nasync function initializeBaranSupabase()", start);
  assert.ok(start >= 0 && end > start, "session restoration must remain present");
  const restore = html.slice(start, end);
  const timeoutStart = html.indexOf("function withSessionBootTimeout(");
  assert.ok(timeoutStart >= 0 && timeoutStart < start, "startup timeout helper must be defined before session restoration");
  const timeoutHelper = html.slice(timeoutStart, start);
  assert.match(restore, /withSessionBootTimeout\(sb\.auth\.getSession\(\)/);
  assert.match(restore, /withSessionBootTimeout\(sb\.auth\.getUser\(\)/);
  assert.match(timeoutHelper, /انتهت مهلة/);
  assert.match(restore, /showGuestStore\(\)/);
  assert.match(restore, /withSessionBootTimeout\(sb\.auth\.updateUser/);
  assert.match(restore, /sb\.auth\.signOut\(\{scope:"local"\}\)\.catch/);
  assert.doesNotMatch(restore, /catch\(error\)\s*\{\s*showLogin\(/);
});


test("PWA startup does not block HTML parsing on the Supabase CDN", () => {
  assert.match(html, /window\.baranSupabaseReady = new Promise/);
  assert.match(html, /script\.async=true/);
  assert.match(html, /https:\/\/cdn\.jsdelivr\.net[\s\S]*?https:\/\/unpkg\.com/);
  assert.doesNotMatch(html, /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js/);
});

test("PWA initializes the authenticated client only after the SDK is ready", () => {
  assert.match(html, /let sb=null/);
  assert.match(html, /async function initializeBaranSupabase\(\)/);
  assert.match(html, /await withSessionBootTimeout\(window\.baranSupabaseReady/);
  assert.match(html, /window\.baranSupabaseClient=sb/);
  assert.match(html, /await restoreSession\(\)/);
  assert.doesNotMatch(html, /Independent PWA boot failsafe/);
  assert.doesNotMatch(html, /},18000\)/);
});