import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const customerOrders = await readFile(new URL("../admin-operations.js", import.meta.url), "utf8");
const financeMigration = await readFile(new URL("../supabase/migrations/20261204182500_allow_precise_usd_order_finance_entries.sql", import.meta.url), "utf8");

test("customer order history removes duplicate transitions and duplicate order cards", () => {
  assert.match(customerOrders, /new Map\(\(loadedOrders\|\|\[\]\)\.map\(order=>\[order\.id,order\]\)\)/);
  assert.match(customerOrders, /const uniqueEvents=new Map\(\)/);
  assert.match(customerOrders, /event\.order_id,event\.old_status,event\.new_status,event\.customer_message,event\.created_at/);
});

test("successful customer orders are labelled clearly as done", () => {
  assert.match(customerOrders, /completed:"تم بنجاح"/);
});

test("USD finance rows preserve eight-decimal precision while SYP remains two decimals", () => {
  assert.match(financeMigration, /currency = 'USD'[\s\S]*amount = round\(quantity::numeric \* unit_sale_price, 8\)[\s\S]*cost_amount = round\(quantity::numeric \* unit_cost_price, 8\)/);
  assert.match(financeMigration, /currency = 'SYP'[\s\S]*amount = round\(quantity::numeric \* unit_sale_price, 2\)[\s\S]*cost_amount = round\(quantity::numeric \* unit_cost_price, 2\)/);
});
