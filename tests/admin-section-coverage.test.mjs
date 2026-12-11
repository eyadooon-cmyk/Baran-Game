import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ADMIN_PANEL_IDS } from "./e2e/admin-panel-registry.mjs";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const lazy = await readFile(new URL("../baran-admin-lazy-tools.js", import.meta.url), "utf8");
const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");

test("all admin section routes resolve to exactly one existing panel", () => {
  const panelIds = [...index.matchAll(/<[^>]*>/g)]
    .map(match => match[0])
    .filter(tag => /\bclass=["'][^"']*\badmin-subpanel\b[^"']*["']/.test(tag))
    .map(tag => tag.match(/data-admin-panel=["']([^"']+)["']/)?.[1])
    .filter(Boolean);
  assert.deepEqual([...panelIds].sort(), [...ADMIN_PANEL_IDS].sort(), "admin panel inventory changed; review section coverage deliberately");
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
  assert.match(lazy, /if\(!admin\|\|!currentUser\)return Promise\.resolve\(\)/);
});

test("owner-only admin panels retain their explicit owner check", () => {
  assert.ok(lazy.includes('if((id==="wallet-finance"||id==="staff-management"||id==="shamcash-control")&&currentUser.id!=='));
});
