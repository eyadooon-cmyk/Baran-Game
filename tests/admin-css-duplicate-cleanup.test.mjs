import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const css = await readFile(new URL("../admin-store-support-ui.css", import.meta.url), "utf8");

test("admin form controls have one shared sizing rule", () => {
  const selector = "#admin .admin-subpanel :is(input,select,textarea)";
  const occurrences = css.split(selector).length - 1;
  assert.equal(occurrences, 1, "duplicate admin control sizing rule returned");
  const rule = css.match(/#admin \.admin-subpanel :is\(input,select,textarea\)\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(rule, /min-width:\s*0/);
  assert.match(rule, /max-width:\s*100%/);
});
