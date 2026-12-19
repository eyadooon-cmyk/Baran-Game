import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const assistant = readFileSync(new URL("../supabase/functions/baran-assistant/index.ts", import.meta.url), "utf8");

test("customer assistant has no BARO manual database dependency", () => {
  assert.doesNotMatch(assistant, /leo_manual_|baro_manual_|manual_products|BARO اليدوي/);
  assert.doesNotMatch(assistant, /manualOrdersResult|manualProductsResult/);
});

test("Free Fire answers are sourced from the active automatic product catalog", () => {
  assert.match(assistant, /admin\.from\("products"\)/);
  assert.match(assistant, /if \(asksFreeFire\)[\s\S]{0,300}chosen = products\.filter/);
  assert.match(assistant, /normalizeArabic\(String\(p\.product_code \|\| ""\) \+ " " \+ String\(p\.name \|\| ""\)\)\.includes\("freefire"\)/);
});

test("customer assistant retains automatic orders, wallets, deposits, and support flow", () => {
  assert.match(assistant, /admin\.from\("orders"\)/);
  assert.match(assistant, /admin\.from\("wallets"\)/);
  assert.match(assistant, /admin\.from\("deposit_requests"\)/);
  assert.match(assistant, /customer_feedback/);
  assert.match(assistant, /recent_orders: orders/);
  assert.match(assistant, /active_products: products/);
});
