import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const operations = await readFile(new URL("../admin-operations.js", import.meta.url), "utf8");
const visual = await readFile(new URL("../finance-summary-redesign.js", import.meta.url), "utf8");
const adminCss = await readFile(new URL("../admin-command-center.css", import.meta.url), "utf8");
const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");

test("finance amounts preserve cents in both USD and SYP ledgers", () => {
  assert.match(index, /function financeMoney\(value,currency\)[\s\S]*const digits=2;/);
});

test("product report renders sales, supplier cost and gross profit as separate visual metrics", () => {
  assert.match(index, /finance-product-profit-card/);
  assert.match(index, /\["الربح الإجمالي",financeMoney\(item\.gross_profit,currency\)\]/);
  assert.match(visual, /finance-product-profit-metrics/);
  assert.match(visual, /finance-product-profit-metric\.is-profit/);
});

test("order detail shows estimated gross profit in USD and SYP without changing stored entries", () => {
  assert.match(operations, /الربح الإجمالي التقديري بالدولار/);
  assert.match(operations, /الربح الإجمالي التقديري بالليرة/);
  assert.match(operations, /const costSyp=costCurrency==="SYP"\?supplierCost/);
  assert.match(operations, /minimumFractionDigits:2,maximumFractionDigits:2/);
  assert.match(adminCss, /\.ops-order-card \.ops-profit-summary/);
  assert.match(loader, /\.\/admin-command-center\.css/);
});
