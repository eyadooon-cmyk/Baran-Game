import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const community = readFileSync(new URL("../community.js", import.meta.url), "utf8");
const start = community.indexOf("async function openBaranNotificationTarget(");
const end = community.indexOf("\nfunction renderAdminNotifications(", start);
assert.ok(start >= 0 && end > start, "notification target handler must exist");
const route = community.slice(start, end);

test("direct chat notifications are resolved before broad support text matching", () => {
  const direct = route.indexOf('if(entityType==="direct_chat")');
  const broad = route.indexOf("const isSupportTarget=");
  assert.ok(direct >= 0 && broad > direct);
  assert.match(route.slice(direct, broad), /openBaranDirectChatNotification/);
});

test("supplier notifications open the supplier workspace and never the overview assistant", () => {
  const supplier = route.indexOf('if(isAdmin&&entityType==="supplier")');
  const orders = route.indexOf("if(isAdmin&&isOrderTarget)");
  assert.ok(supplier >= 0 && orders > supplier);
  assert.match(route.slice(supplier, orders), /showAdminPanel\("suppliers"\)/);
  assert.match(route.slice(supplier, orders), /opsSuppliers/);
});

test("admin monitoring notifications do not fall through to the generic overview", () => {
  const monitor = route.indexOf('if(isAdmin&&kind.includes("monitor"))');
  const deposit = route.indexOf("if(isAdmin&&isDepositTarget)");
  assert.ok(monitor >= 0 && deposit > monitor);
  assert.match(route.slice(monitor, deposit), /showAdminPanel\("notifications-center"\)/);
});

test("unknown admin notifications stay in notifications center instead of opening the assistant overview", () => {
  const fallback = route.slice(route.lastIndexOf('if(isAdmin){'));
  assert.match(fallback, /showAdminPanel\("notifications-center"\)/);
  assert.doesNotMatch(fallback, /showAdminPanel\("overview"\)/);
});
