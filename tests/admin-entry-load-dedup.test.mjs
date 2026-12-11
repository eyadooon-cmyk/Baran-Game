import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("top navigation delegates admin entry to showSection only once", () => {
  const handler = index.match(/<button id="adminNavButton"[^>]*onclick="([^"]+)"/)?.[1];
  assert.equal(handler, "showSection('admin',this)");
});

test("drawer admin entry does not issue a second overview request", () => {
  const body = index.match(/function navigateDrawer\(id\)\{([\s\S]*?)\n\}/)?.[1] || "";
  assert.match(body, /showSection\(id,null\)/);
  assert.doesNotMatch(body, /loadAdminPanel\s*\(/);
});

test("admin section owns the single normal navigation load", () => {
  const start = index.indexOf('case "admin": {');
  const end = index.indexOf('case "staffTasks"', start);
  const body = start >= 0 && end > start ? index.slice(start, end) : "";
  assert.match(body, /await showAdminPanel\(adminPanelId\)/);
  assert.match(body, /await showAdminPanel\("overview"\)/);
});
