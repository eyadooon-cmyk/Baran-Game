import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { analyzeCssSources } from "../scripts/lib/baran-css-cascade.mjs";

const css = await readFile(new URL("../baran-wide-layout.css", import.meta.url), "utf8");

test("storefront layout rules do not repeat exact same-context declarations", () => {
  const report = analyzeCssSources([{ path: "baran-wide-layout.css", content: css }]);
  const targets = new Set([
    "#appShell>main>section|box-sizing",
    "#appShell>main>section|width",
    "#appShell>main>section|max-width",
    "#appShell>main>section:not(#home)|width",
    "#appShell>main>#home|width",
    "#appShell>main .baran-service-product-grid|grid-template-columns"
  ]);
  const remaining = report.duplicateDeclarations.filter(item => targets.has(item.selector + "|" + item.property));
  assert.deepEqual(remaining, [], "a reviewed storefront layout duplicate returned");
});
