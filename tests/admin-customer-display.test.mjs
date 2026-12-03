import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const operations = await readFile(new URL("../admin-operations.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("admin customer list never displays an email as the customer name", () => {
  assert.match(operations, /if\(name&&!name\.includes\("@"\)\)return name;/);
  assert.match(operations, /return id\?"عضو BARAN #"\+id\.slice\(0,6\)\.toUpperCase\(\):"عضو BARAN"/);
  assert.match(html, /admin-operations\.js\?v=20261203-name-only-display-v1/);
});
