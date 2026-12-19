import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const start = index.indexOf("function filterBaranAdminOrders()");
const end = index.indexOf("\nasync function loadAdminPanel", start);
assert.ok(start >= 0 && end > start, "admin order renderer and filters must exist");
const orders = index.slice(start, end);

test("admin orders render compact cards with secondary details collapsed", () => {
  assert.match(orders, /class="baran-order-card"/);
  assert.match(orders, /<details class="baran-order-details"><summary>/);
  assert.match(orders, /تفاصيل الطلب والزبون/);
  assert.match(orders, /data-baran-order-card/);
});

test("admin order list sorts newest first and provides live search and status filters", () => {
  assert.match(orders, /sort\(\(a,b\)=>Date\.parse\(b\.created_at\|\|0\)-Date\.parse\(a\.created_at\|\|0\)\)/);
  assert.match(orders, /opsOrdersSearch/);
  assert.match(orders, /opsOrdersStatus/);
  assert.match(orders, /matchesQuery/);
  assert.match(orders, /matchesStatus/);
});

test("admin order summaries count states without changing order or fulfillment data", () => {
  assert.match(orders, /opsOrdersMetrics/);
  assert.match(orders, /counts\.pending\+\+/);
  assert.match(orders, /counts\.processing\+\+/);
  assert.match(orders, /counts\.completed\+\+/);
  assert.match(orders, /counts\.failed\+\+/);
  assert.doesNotMatch(orders, /\.update\(|\.insert\(|baran_create_homscard_selected_order/);
});

test("admin orders panel keeps refresh read-only and exposes compact controls", () => {
  const panel = index.slice(index.indexOf('data-admin-panel="orders"'), index.indexOf('data-admin-panel="homscard"'));
  assert.match(panel, /opsOrdersMetrics/);
  assert.match(panel, /opsOrdersSearch/);
  assert.match(panel, /opsOrdersStatus/);
  assert.match(panel, /data-baran-orders-refresh/);
  assert.match(index, /data-baran-order-filter/);
  assert.ok(index.includes('document.addEventListener("click"'));
});
