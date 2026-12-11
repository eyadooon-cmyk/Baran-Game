import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCssSources } from "../scripts/lib/baran-css-cascade.mjs";

test("CSS cascade audit identifies conflicting high-risk controls with source locations", () => {
  const result = analyzeCssSources([
    {
      path: "admin-a.css",
      content: ".admin-subpanel button { min-height: 40px !important; color: white; }"
    },
    {
      path: "admin-b.css",
      content: ".admin-subpanel button { min-height: 48px !important; color: white; }"
    }
  ]);

  assert.equal(result.summary.parseErrorCount, 0);
  assert.equal(result.summary.sameContextConflictCount, 1);
  assert.equal(result.summary.highRiskConflictCount, 1);
  assert.equal(result.highRiskConflicts[0].selector, ".admin-subpanel button");
  assert.equal(result.highRiskConflicts[0].property, "min-height");
  assert.deepEqual(result.highRiskConflicts[0].values, ["40px !important", "48px !important"]);
  assert.deepEqual(
    result.highRiskConflicts[0].occurrences.map(item => item.file),
    ["admin-a.css", "admin-b.css"]
  );
  assert.equal(result.summary.duplicateDeclarationGroupCount, 1);
});

test("CSS cascade audit separates responsive overrides from same-context conflicts", () => {
  const result = analyzeCssSources([
    {
      path: "base.css",
      content: ".admin-subpanel button { min-height: 44px; }"
    },
    {
      path: "mobile.css",
      content: "@media (max-width: 768px) { .admin-subpanel button { min-height: 48px; } }"
    }
  ]);

  assert.equal(result.summary.sameContextConflictCount, 0);
  assert.equal(result.summary.crossContextOverrideCount, 1);
  assert.deepEqual(result.crossContextOverrides[0].contexts, ["root", "@media (max-width: 768px)"]);
});

test("CSS cascade audit reports malformed CSS with file and source location", () => {
  const result = analyzeCssSources([
    { path: "broken.css", content: ".panel { color: red;" }
  ]);

  assert.equal(result.summary.parseErrorCount, 1);
  assert.equal(result.parseErrors[0].file, "broken.css");
  assert.ok(result.parseErrors[0].line >= 1);
});
