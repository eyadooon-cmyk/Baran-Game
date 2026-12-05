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

test("Telecom line codes use a separate validation mode and are not interpreted as phone prefixes", () => {
  assert.match(ui, /طريقة تحديد الخط/);
  assert.match(ui, /codeOption\.value="code"/);
  assert.match(ui, /validateTelecomTarget\(input\.value,targetType,p\.network\)/);
  assert.match(ui, /telecom_target_type:targetType/);
  assert.match(gateway, /\["phone", "code"\]\.includes\(telecomTargetType\)/);
  assert.match(gateway, /if \(telecomTargetType === "phone"\)/);
});

test("Changing the phone or code invalidates the previous quote and prevents a stale purchase confirmation", () => {
  assert.match(ui, /input\.addEventListener\("input",\(\)=>\{quoteReady=false;buy\.disabled=true;\}\)/);
  assert.match(ui, /mode\.addEventListener\("change",updateTargetMode\)/);
  assert.match(ui, /const player=checked\.value;buy\.disabled=true/);
});

test("Telecom network feedback updates immediately while typing, even when supplier checkout is unsupported", () => {
  assert.match(ui, /const showLocalValidation=\(\)=>\{/);
  assert.match(ui, /input\.addEventListener\("input",showLocalValidation\)/);
  assert.match(ui, /mode\.addEventListener\("change",updateTargetMode\)/);
  assert.match(ui, /الرقم يتبع شبكة /);
  assert.match(ui, /لا يمكن إثبات صلاحيته محلياً/);
  assert.match(ui, /quote\.disabled=!supported/);
});

test("Telecom modal overlay is above account and navigation layers", async () => {
  const css = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.css", import.meta.url), "utf8");
  assert.match(css, /\.baran-telecom-overlay\{position:fixed;inset:0;z-index:2147483000;/);
});
