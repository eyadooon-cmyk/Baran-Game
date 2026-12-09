import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const lazy = await readFile(new URL("../baran-admin-lazy-tools.js", import.meta.url), "utf8");
const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");

const expectedPanels = [
  "finance", "overview", "users", "payment-gateway", "shamcash-control",
  "visitor-analytics", "ai-inspector", "notifications-center", "financial-support",
  "wallet-finance", "customer-experience", "orders", "baro", "baro-orders",
  "baro-finance", "homscard", "suppliers", "promotions", "loyalty", "security",
  "recovery", "staff-management", "guest-support", "support"
];

test("all admin section routes resolve to exactly one existing panel", () => {
  const panelIds = [...new Set([...index.matchAll(/data-admin-panel=["']([^"']+)["']/g)].map(match => match[1]))];
  assert.deepEqual(panelIds, expectedPanels, "admin panel inventory changed; review section coverage deliberately");
  assert.equal(new Set(panelIds).size, panelIds.length, "admin panel identifiers must be unique");

  const routeIds = [...index.matchAll(/showAdminPanel(?:\?\.)?\(\s*["']([^"']+)["']/g)].map(match => match[1]);
  for (const routeId of new Set(routeIds)) {
    const normalized = routeId === "user-directory" ? "users" : routeId;
    assert.ok(panelIds.includes(normalized), "admin route has no matching panel: " + routeId);
  }
});

test("mobile admin entry controls used by the browser inspector exist in the real markup", () => {
  for (const id of ["adminNavButton", "adminDrawerButton", "menuToggle", "admin", "adminHub"]) {
    assert.match(index, new RegExp(`id=["']${id}["']`), "missing admin inspection selector: " + id);
  }
});

test("admin module loading remains behind the server-confirmed authorization gate", () => {
  assert.match(loader, /if\(window\.baranAdminModuleAuthorization!==true\)return false/);
  assert.match(loader, /window\.addEventListener\("baran-admin-authorized",loadBaranAdminModules\)/);
  assert.ok(index.indexOf('await callAdminApi("POST",{action:"admin_check"})') < index.indexOf("window.baranAdminModuleAuthorization=true"));
  assert.match(lazy, /id==="wallet-finance"\|\|id==="staff-management"\|\|id==="shamcash-control"\)&&currentUser\.id!==/);
});

test("owner-only admin panels retain their explicit owner check", () => {
  assert.match(lazy, /\(id==="wallet-finance"\|\|id==="staff-management"\|\|id==="shamcash-control"\)&&currentUser\.id!==/);
});
