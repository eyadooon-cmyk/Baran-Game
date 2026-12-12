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
  assert.match(route.slice(monitor, deposit), /showAdminPanel\("security"\)/);
});

test("unknown admin notifications stay in security inbox instead of opening the assistant overview", () => {
  const fallback = route.slice(route.lastIndexOf('if(isAdmin){'));
  assert.match(fallback, /showAdminPanel\("security"\)/);
  assert.doesNotMatch(fallback, /showAdminPanel\("overview"\)/);
});

test("supplier cards expose stable IDs so supplier notifications focus the exact supplier", async () => {
  const adminOperations = readFileSync(new URL("../admin-operations.js", import.meta.url), "utf8");
  assert.match(adminOperations, /card\.dataset\.supplierId=String\(s\.id\|\|""\)/);
  assert.match(adminOperations, /card\.dataset\.notificationEntityId=String\(s\.id\|\|""\)/);
});


test("tapping a notification opens its linked destination directly without an intermediate detail sheet", () => {
  const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const start = index.indexOf("function buildBaranNotificationCard(");
  const end = index.indexOf("async function loadCustomerNotifications(", start);
  assert.ok(start >= 0 && end > start, "notification card builder must exist");
  const builder = index.slice(start, end);
  assert.match(builder, /const open=\(\)=>openBaranNotificationTarget\(item,audience\)/);
  assert.match(builder, /card\.onclick=open/);
  assert.match(builder, /card\.onkeydown=/);
  assert.doesNotMatch(builder, /showBaranNotificationDetails\(item,audience\)/);
  assert.doesNotMatch(builder, /openButton/);
});

test("notification message stays collapsed by default and can expand without triggering navigation", () => {
  const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const start = index.indexOf("function buildBaranNotificationCard(");
  const end = index.indexOf("async function loadCustomerNotifications(", start);
  const builder = index.slice(start, end);
  assert.match(builder, /document\.createElement\("details"\);message\.className="notification-message"/);
  assert.match(builder, /message\.append\(messageSummary,body\)/);
  assert.match(builder, /message\.addEventListener\("click",event=>event\.stopPropagation\(\)\)/);
  assert.match(builder, /message\.addEventListener\("keydown",event=>event\.stopPropagation\(\)\)/);
  assert.match(builder, /message\.addEventListener\("toggle"/);
  assert.match(builder, /card\.append\(head,message,footer\)/);
  assert.doesNotMatch(builder, /message\.open=true/);
  const styles = readFileSync(new URL("../baran-notification-detail.css", import.meta.url), "utf8");
  assert.match(styles, /\.notification-message-summary/);
  assert.match(styles, /\.notification-message\[open\]/);
  assert.match(styles, /-webkit-line-clamp:2/);
});

test("notification inbox uses compact rows and an internally scrollable list", () => {
  const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(index, /\.notification-list\{[^}]*overflow-y:auto/s);
  const styles = readFileSync(new URL("../baran-notification-detail.css", import.meta.url), "utf8");
  assert.match(styles, /\.notification-item\{[^}]*gap:6px/s);
  assert.match(styles, /\.notification-item-footer button\.notification-open-action/);
});

test("notification message is organized inline and expands/collapses without opening the detail sheet", () => {
  const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const start = index.indexOf("function buildBaranNotificationCard(");
  const end = index.indexOf("async function loadCustomerNotifications(", start);
  const builder = index.slice(start, end);
  assert.match(builder, /document\.createElement\("details"\);message\.className="notification-message"/);
  assert.match(builder, /message\.append\(messageSummary,body\)/);
  assert.match(builder, /message\.addEventListener\("click",event=>event\.stopPropagation\(\)\)/);
  assert.match(builder, /message\.addEventListener\("keydown",event=>event\.stopPropagation\(\)\)/);
  assert.match(builder, /message\.addEventListener\("toggle"/);
  assert.match(builder, /card\.append\(head,message,footer\)/);
  assert.match(builder, /showBaranNotificationDetails\(item,audience\)/);
  const styles = readFileSync(new URL("../baran-notification-detail.css", import.meta.url), "utf8");
  assert.match(styles, /\.notification-message-summary/);
  assert.match(styles, /\.notification-message\[open\]/);
});


test("order notification opens the exact order card in the native tracking list", () => {
  const operations = readFileSync(new URL("../admin-operations.js", import.meta.url), "utf8");
  const start = operations.indexOf("function renderOpsOrders(orders){");
  const end = operations.indexOf("\nfunction ", start + 10);
  assert.ok(start >= 0 && end > start, "admin order renderer must exist");
  const renderer = operations.slice(start, end);
  assert.match(renderer, /document\.createElement\("details"\)/);
  assert.match(renderer, /card\.dataset\.notificationEntityId=order\.id/);
  assert.match(renderer, /card\.append\(summary,content\)/);
  const community = readFileSync(new URL("../community.js", import.meta.url), "utf8");
  assert.match(community, /if\(exact\?\.tagName==="DETAILS"\)exact\.open=true/);
  const styles = readFileSync(new URL("../baran-order-tracking.css", import.meta.url), "utf8");
  assert.match(styles, /\.ops-order-summary/);
  assert.match(styles, /\.ops-order-card\[open\]/);
});
