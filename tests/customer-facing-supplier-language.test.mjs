import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const admin = readFileSync(new URL("../admin-operations.js", import.meta.url), "utf8");
const community = readFileSync(new URL("../community.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("customer order tracking uses a customer-safe label for awaiting_supplier", () => {
  const start = admin.indexOf("async function loadMyOrders()");
  const end = admin.indexOf("\nfunction ", start + 10);
  assert.ok(start >= 0 && end > start);
  const customerOrders = admin.slice(start, end);
  assert.match(customerOrders, /awaiting_supplier:"قيد التجهيز"/);
  assert.doesNotMatch(customerOrders, /awaiting_supplier:"بانتظار المورد"/);
});

test("customer notification sanitizer removes supplier terms and internal status tokens", () => {
  assert.match(community, /function customerSafeNotificationText\(value\)/);
  assert.match(community, /awaiting_supplier\/gi,"قيد التجهيز"/);
  assert.match(community, /HomsCard\/gi,"فريق المعالجة"/);
  assert.match(community, /المورد\(\?:ين\)\?/);
});

test("main notification card sanitizes customer title and body only", () => {
  const start = index.indexOf("function buildBaranNotificationCard(");
  const end = index.indexOf("async function loadCustomerNotifications(", start);
  assert.ok(start >= 0 && end > start);
  const builder = index.slice(start, end);
  assert.match(builder, /audience==="customer"&&typeof customerSafeNotificationText==="function"/);
  assert.match(builder, /customerSafeNotificationText\(rawMessageText\)/);
});

test("community fallback notification card sanitizes customer title and body only", () => {
  assert.match(community, /const isCustomer=\(item\.audience\|\|"customer"\)==="customer"/);
  assert.match(community, /isCustomer\?customerSafeNotificationText\(item\.title/);
  assert.match(community, /isCustomer\?customerSafeNotificationText\(item\.body/);
});

test("admin notification cards and admin order labels retain internal supplier details", () => {
  const start = index.indexOf("function buildBaranNotificationCard(");
  const end = index.indexOf("async function loadCustomerNotifications(", start);
  const builder = index.slice(start, end);
  assert.match(builder, /audience==="customer"&&typeof customerSafeNotificationText/);
  assert.match(admin, /function renderOpsOrders\(orders\)/);
  assert.match(admin, /awaiting_supplier:"بانتظار المورد"/);
});
