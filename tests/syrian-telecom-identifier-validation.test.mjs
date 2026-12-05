import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const ui = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");

test("Syrian mobile validation is local and recognizes Syriatel and MTN prefixes", () => {
  assert.ok(ui.includes("function normalizeSyrianMobileNumber(value)"));
  assert.ok(ui.includes('startsWith("00963")'));
  assert.ok(ui.includes('startsWith("963")'));
  assert.ok(ui.includes('["90","93","98","99"].includes(prefix)'));
  assert.ok(ui.includes('["94","95","96"].includes(prefix)'));
  assert.ok(ui.includes("/[٠-٩]/"));
  assert.ok(ui.includes("/[۰-۹]/"));
});

test("Telecom checkout exposes phone number only", () => {
  const checkout = ui.slice(ui.indexOf("function showTelecomPurchase"), ui.indexOf("function openTelecomDetails"));
  assert.ok(checkout.includes("رقم الهاتف"));
  assert.ok(!checkout.includes("كود الخط"));
  assert.ok(!checkout.includes("codeOption"));
  assert.ok(checkout.includes('const targetType="phone"'));
});

test("Changing the phone invalidates the previous quote and prevents a stale purchase confirmation", () => {
  assert.ok(ui.includes('input.addEventListener("input",showLocalValidation)'));
  assert.ok(ui.includes("const player=checked.value;"));
  assert.ok(ui.includes("buy.disabled=true"));
});

test("Telecom network badge updates locally while typing, without an API request", () => {
  const checkout = ui.slice(ui.indexOf("function showTelecomPurchase"), ui.indexOf("function openTelecomDetails"));
  assert.ok(checkout.includes("const showLocalValidation=()=>{"));
  assert.ok(checkout.includes('networkStatus.textContent="✓ "+'));
  assert.ok(checkout.includes('el("div","baran-telecom-input-row")'));
  assert.ok(checkout.includes('networkStatus.classList.add("is-valid")'));
  assert.ok(checkout.includes('networkStatus.classList.add("is-invalid")'));
  const localCheck=checkout.slice(checkout.indexOf("const showLocalValidation=()=>{"),checkout.indexOf('input.addEventListener("input",showLocalValidation)'));
  assert.ok(!localCheck.includes("invoke("));
  assert.ok(!localCheck.includes("fetch("));
});

test("Telecom modal overlay is above account and navigation layers", async () => {
  const css = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.css", import.meta.url), "utf8");
  assert.ok(css.includes(".baran-telecom-overlay{position:fixed;inset:0;z-index:2147483000;"));
});
