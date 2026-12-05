import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const ui = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");
const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");

test("Syrian mobile validation normalizes local and international numbers and recognizes only known prefixes", () => {
  assert.match(gateway, /function detectSyrianMobileNetwork/);
  assert.match(gateway, /startsWith\("00963"\)/);
  assert.match(gateway, /startsWith\("963"\)/);
  assert.ok(gateway.includes('if (["90", "93", "98", "99"].includes(prefix)) return "syriatel";'));
  assert.ok(gateway.includes('if (["94", "95", "96"].includes(prefix)) return "mtn";'));
  assert.match(gateway, /٠-٩/);
  assert.match(gateway, /۰-۹/);
});

test("Telecom phone numbers must match the network of the live supplier product before quote or order", () => {
  assert.match(gateway, /detectedNetwork !== supplierTelecomNetwork/);
  assert.match(gateway, /SYRIAN_MOBILE_NETWORK_MISMATCH/);
  assert.match(gateway, /INVALID_SYRIAN_MOBILE_NUMBER/);
  assert.match(gateway, /telecomTargetType === "phone"/);
});

test("Telecom checkout exposes phone number only while server validates phone network", () => {
  const checkout = ui.slice(ui.indexOf("function showTelecomPurchase"), ui.indexOf("function openTelecomDetails"));
  assert.match(checkout, /رقم الهاتف/);
  assert.doesNotMatch(checkout, /كود الخط|codeOption|mode\\.addEventListener/);
  assert.match(checkout, /const targetType="phone"/);
  assert.match(gateway, /telecomTargetType === "phone"/);
});

test("Changing the phone invalidates the previous quote and prevents a stale purchase confirmation", () => {
  assert.match(ui, /input\.addEventListener\("input",showLocalValidation\)/);
  assert.match(ui, /const player=checked\.value;buy\.disabled=true/);
});

test("Telecom network feedback updates immediately while typing, even when supplier checkout is unsupported", () => {
  assert.match(ui, /const showLocalValidation=\(\)=>\{/);
  assert.match(ui, /input\.addEventListener\("input",showLocalValidation\)/);
  assert.match(ui, /networkStatus\.textContent="✓ "\+/);
  assert.match(ui, /networkStatus\.classList\.add\("is-valid"\)/);
  assert.match(ui, /networkStatus\.classList\.add\("is-invalid"\)/);
  assert.match(ui, /quote\.disabled=!supported/);
  const localCheck=ui.slice(ui.indexOf("const showLocalValidation=()=>{"),ui.indexOf('input.addEventListener("input",showLocalValidation)'));
  assert.doesNotMatch(localCheck, /invoke\(|fetch\(/);
});

test("Telecom modal overlay is above account and navigation layers", async () => {
  const css = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.css", import.meta.url), "utf8");
  assert.match(css, /\.baran-telecom-overlay\{position:fixed;inset:0;z-index:2147483000;/);
});
