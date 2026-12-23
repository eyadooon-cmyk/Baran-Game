import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/baran-automerge-after-release.yml", import.meta.url), "utf8");

test("automerge validation exports an explicit false default and true only after required checks", () => {
  assert.match(workflow, /id: validate/);
  assert.match(workflow, /echo "should_merge=false" >> "\$GITHUB_OUTPUT"/);
  assert.match(workflow, /gh pr checks "\$PR_NUMBER" --repo "\$REPOSITORY" --required\s+echo "should_merge=true" >> "\$GITHUB_OUTPUT"/);
});

test("all privileged follow-up steps are gated on successful non-draft validation", () => {
  const gatedSteps = [
    "Require successful BARAN master engineering control for the exact tested commit",
    "Require successful CodeQL analysis for the exact tested commit",
    "Merge only after GitHub confirms required checks and ruleset",
  ];
  for (const name of gatedSteps) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const step = workflow.match(new RegExp("- name: " + escaped + "\\n\\s+if: steps\\.validate\\.outputs\\.should_merge == 'true'"));
    assert.ok(step, "Missing validation output gate for: " + name);
  }
});

test("merge step revalidates open, non-draft state and exact tested head immediately before merging", () => {
  const mergeStart = workflow.indexOf("- name: Merge only after GitHub confirms required checks and ruleset");
  const mergeStep = workflow.slice(mergeStart);
  assert.match(mergeStep, /isDraft == false/);
  assert.match(mergeStep, /state == "OPEN"/);
  assert.match(mergeStep, /headRefOid == \$sha/);
  assert.ok(mergeStep.indexOf("gh pr checks") < mergeStep.indexOf("gh pr merge"));
});
