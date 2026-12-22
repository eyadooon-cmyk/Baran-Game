import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const financeCss = await readFile(new URL("../finance-center-redesign.css", import.meta.url), "utf8");
const adminCss = await readFile(new URL("../admin-store-support-ui.css", import.meta.url), "utf8");
const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");

test("wide finance pricing preview is contained in a local horizontal scroller", () => {
  assert.match(financeCss, /#financePricingPreview\s*\{[^}]*overflow-x:auto/i);
  assert.match(financeCss, /#financePricingPreview table\s*\{[^}]*min-width:\s*760px/i);
  assert.match(financeCss, /#financePricingPreview th,[\s\S]*?#financePricingPreview td\s*\{[^}]*white-space:nowrap/i);
});

test("admin mobile layout guard constrains nested grids and controls without hiding overflow globally", () => {
  assert.match(adminCss, /#admin \.admin-subpanel[\s\S]*?min-width:0/);
  assert.match(adminCss, /\.finance-grid,\.ops-grid,\.baro-mgmt-grid/);
  assert.match(adminCss, /#admin \.admin-subpanel table\s*\{[^}]*overflow-x:auto/i);
  assert.match(adminCss, /#admin \.admin-subpanel #financePricingPreview table\s*\{[^}]*display:table/i);
  assert.match(adminCss, /#homscardIntelligenceCenter pre,[\s\S]*?white-space:pre-wrap/i);
  assert.doesNotMatch(adminCss, /#admin\s*\{[^}]*overflow-x:\s*hidden/i);
});

test("mobile overflow styles are loaded only through the existing authorized admin style loader", () => {
  assert.match(loader, /\.\/finance-center-redesign\.css/);
  assert.match(loader, /\.\/admin-store-support-ui\.css/);
  assert.match(loader, /finance-center-redesign\.css\?v=20261209-mobile-overflow-v1/);
  assert.match(loader, /admin-store-support-ui\.css\?v=20261222-security-notice-redesign-v2/);
  assert.match(loader, /baranAdminModuleAuthorization!==true/);
});
