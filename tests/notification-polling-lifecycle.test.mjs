import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const start = index.indexOf("function startBaranNotificationPolling()");
const end = index.indexOf("const BARAN_VAPID_PUBLIC_KEY", start);
assert.ok(start >= 0 && end > start, "notification polling lifecycle must exist");
const polling = index.slice(start, end);
const signOutStart = index.indexOf("async function signOut()");
const signOutEnd = index.indexOf("async function copyShamCashReceiver", signOutStart);
const signOut = index.slice(signOutStart, signOutEnd);

test("notification polling runs only while the app is visible and the user is signed in", () => {
  assert.match(polling, /if\(!currentUser\|\|document\.visibilityState!=="visible"\)return/);
  assert.match(polling, /if\(currentUser&&document\.visibilityState==="visible"&&typeof loadMyNotifications==="function"\)loadMyNotifications\(\)/);
  assert.doesNotMatch(polling, /loadCustomerNotifications\(\)/);
  assert.match(polling, /\},45000\)/);
});

test("notification polling stops in the background and resumes once on return", () => {
  assert.match(polling, /document\.addEventListener\("visibilitychange"/);
  assert.match(polling, /if\(!currentUser\|\|document\.visibilityState!=="visible"\)\{\s*stopBaranNotificationPolling\(\)/);
  assert.match(polling, /if\(!baranCustomerNotificationPoll\)startBaranNotificationPolling\(\)/);
  assert.match(polling, /clearInterval\(baranCustomerNotificationPoll\)/);
});

test("login starts notification polling and logout stops it", () => {
  assert.match(index, /if\(typeof startBaranNotificationPolling==="function"\)startBaranNotificationPolling\(\)/);
  assert.match(index, /if\(typeof stopBaranNotificationPolling==="function"\)stopBaranNotificationPolling\(\)/);
  assert.match(signOut, /stopBaranNotificationPolling\(\)/);
});
