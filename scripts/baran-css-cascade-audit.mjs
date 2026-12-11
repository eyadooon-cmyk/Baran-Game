#!/usr/bin/env node
/**
 * Read-only CSS cascade audit. Reports conflicting declarations with their
 * source file, line, and at-rule context. Findings are advisory; no CSS is
 * deleted or rewritten automatically.
 */
import { execFileSync } from "node:child_process";
import { readFile, mkdir, writeFile, appendFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { analyzeCssSources } from "./lib/baran-css-cascade.mjs";

const root = process.cwd();
const outputPath = resolve(root, process.env.BARAN_CSS_AUDIT_OUTPUT || "artifacts/baran-css-cascade-audit.json");

function git(args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

const trackedCss = git(["ls-files", "-z", "--", "*.css"]).split("\0").filter(Boolean);
const sources = [];
for (const path of trackedCss) {
  sources.push({ path, content: await readFile(resolve(root, path), "utf8") });
}

const trackedHtml = git(["ls-files", "-z", "--", "*.html"]).split("\0").filter(Boolean);
for (const path of trackedHtml) {
  const html = await readFile(resolve(root, path), "utf8");
  const inlineStyleBlocks = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)];
  for (let index = 0; index < inlineStyleBlocks.length; index++) {
    sources.push({
      path: path + "#style-" + String(index + 1).padStart(2, "0"),
      content: inlineStyleBlocks[index][1]
    });
  }
}

const analysis = analyzeCssSources(sources);
const baselinePath = resolve(root, "tests/fixtures/css-cascade-baseline.json");
const baseline = JSON.parse(await readFile(baselinePath, "utf8"));
const gatedMetrics = [
  "sameContextConflictCount",
  "highRiskConflictCount",
  "crossContextOverrideCount",
  "duplicateDeclarationGroupCount",
  "importantDeclarationCount"
];
const baselineFailures = [];
const baselineComparison = {
  baselineCommit: baseline.baselineCommit,
  status: "passed",
  metrics: {}
};
for (const metric of gatedMetrics) {
  const current = analysis.summary[metric];
  const approved = baseline.metrics?.[metric];
  if (!Number.isInteger(current) || !Number.isInteger(approved) || approved < 0) {
    baselineFailures.push("Invalid CSS cascade baseline metric: " + metric);
    baselineComparison.status = "failed";
    continue;
  }
  const delta = current - approved;
  baselineComparison.metrics[metric] = { baseline: approved, current, delta };
  if (delta > 0) {
    baselineFailures.push(metric + " grew from " + approved + " to " + current + " (+" + delta + ")");
    baselineComparison.status = "failed";
  }
}
const report = {
  generatedAt: new Date().toISOString(),
  mode: "read-only-baseline-gate",
  policy: "Conflicts are evidence for review, never automatic deletion. The regression gate blocks growth beyond the approved baseline; different media/supports contexts are reported separately as context overrides.",
  baselineComparison,
  summary: analysis.summary,
  parseErrors: analysis.parseErrors,
  highRiskConflicts: analysis.highRiskConflicts,
  sameContextConflicts: analysis.sameContextConflicts,
  crossContextOverrides: analysis.crossContextOverrides,
  duplicateDeclarations: analysis.duplicateDeclarations
};

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n");

const summary = [
  "## BARAN CSS cascade audit",
  "",
  "- CSS sources including inline style blocks: **" + report.summary.sourceCount + "**",
  "- Parsed declarations: **" + report.summary.declarationCount.toLocaleString("en-US") + "**",
  "- Same-context conflicting declaration groups: **" + report.summary.sameContextConflictCount + "**",
  "- High-risk conflicts (layout/controls/admin): **" + report.summary.highRiskConflictCount + "**",
  "- Cross-context overrides: **" + report.summary.crossContextOverrideCount + "**",
  "- Duplicate declaration groups: **" + report.summary.duplicateDeclarationGroupCount + "**",
  "- Parse errors: **" + report.summary.parseErrorCount + "**",
  "- Conflict-growth gate: **" + baselineComparison.status + "** (approved baseline " + baselineComparison.baselineCommit + ")",
  "",
  "### Highest-risk conflicts"
];

for (const item of report.highRiskConflicts.slice(0, 20)) {
  summary.push("- `" + item.selector + "` — `" + item.property + "` in " + item.context + ": " + item.values.join(" vs "));
  for (const occurrence of item.occurrences.slice(0, 4)) {
    summary.push("  - " + occurrence.file + ":" + occurrence.line + " → " + occurrence.value + (occurrence.important ? " !important" : ""));
  }
}
summary.push("", "Full evidence: `" + outputPath.replace(root + "/", "") + "`. No source files were changed by this audit.");
console.log(summary.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary.join("\n") + "\n");
if (baselineFailures.length) {
  for (const failure of baselineFailures) console.error("::error::CSS cascade regression: " + failure);
  process.exitCode = 1;
}
if (analysis.parseErrors.length) {
  for (const error of analysis.parseErrors) {
    console.error("::error file=" + error.file + ",line=" + (error.line || 1) + "::CSS parse error: " + error.message);
  }
  process.exitCode = 1;
}
