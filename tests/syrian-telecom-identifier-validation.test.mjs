import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const ui = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");

test("Syrian mobile validation is local and recognizes Syriatel and MTN prefixes", () => {
  assert.match(ui, /function normalizeSyrianMobileNumber\(value\)/);
  assert.match(ui, /startsWith\("00963"\)/);
  assert.match(ui, /startsWith\("963"\)/);
  assert.ok(ui.includes('["90","93","98","99"].includes(prefix)'));
  assert.ok(ui.includes('["94","95","96"].includes(prefix)'));
  assert.match(ui, /٠-٩/);
  assert.match(ui, /۰-۹/);
});

test("Telecom checkout exposes phone number only", () => {
  const checkout = ui.slice(ui.indexOf("function showTelecomPurchase"), ui.indexOf("function openTelecomDetails"));
  assert.match(checkout, /رقم الهاتف/);
  assert.doesNotMatch(checkout, /كود الخط|codeOption|mode\\.addEventListener/);
  assert.match(checkout, /const targetType="phone"/);
});

test("Changing the phone invalidates the previous quote and prevents a stale purchase confirmation", () => {
  assert.match(ui, /input\\.addEventListener\\("input",showLocalValidation\\)/);
  assert.match(ui, /const player=checked\\.value;buy\\.disabled=true/);
});

test("Telecom network badge updates locally while typing, without an API request", () => {
  const checkout = ui.slice(ui.indexOf("function showTelecomPurchase"), ui.indexOf("function openTelecomDetails"));
  assert.match(checkout, /const showLocalValidation=\(\)=>\{/);
  assert.match(checkout, /networkStatus\\.textContent="✓ "\+/);
  assert.match(checkout, /networkStatus\\.classList\\.add\\("is-valid"\\)/);
  assert.match(checkout, /networkStatus\\.classList\\.add\\("is-invalid"\\)/);
  const localCheck=checkout.slice(checkout.indexOf("const showLocalValidation=()=>{"),checkout.indexOf('input.addEventListener("input",showLocalValidation)'));
  assert.doesNotMatch(localCheck, /invoke\\(|fetch\\(/);
});

test("Telecom modal overlay is above account and navigation layers", async () => {
  const css = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.css", import.meta.url), "utf8");
  assert.match(css, /\\.baran-telecom-overlay\\{position:fixed;inset:0;z-index:2147483000;/);
});
