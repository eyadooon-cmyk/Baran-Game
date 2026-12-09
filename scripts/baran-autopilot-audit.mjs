#!/usr/bin/env node
/**
 * BARAN Autopilot repository audit.
 * Dependency-free, read-only: it never deletes source files or changes production data.
 * Broken workflow references are release blockers; duplicate blocks are reported for review.
 */
import { readdir, readFile, stat, appendFile } from "node:fs/promises";
import { join, relative, extname } from "node:path";
import { createHash } from "node:crypto";

const root = process.cwd();
async function walk(dir, out = []) {
  let entries = [];
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if ([".git", "node_modules", ".wrangler"].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}
const workflows = (await walk(join(root, ".github", "workflows"))).filter((p) => /\.(yml|yaml)$/.test(p)).sort();
const allFiles = await walk(root);
const relativeSet = new Set(allFiles.map((p) => relative(root, p).replaceAll("\\", "/")));
const failures = [];
const reports = [];
const workflowTests = new Map();
let explicitRefs = 0;

for (const path of workflows) {
  const rel = relative(root, path).replaceAll("\\", "/");
  const content = await readFile(path, "utf8");
  const tests = new Set();
  for (const match of content.matchAll(/(?:node\s+--test|playwright\s+test)\s+([^#\r\n]+)/g)) {
    const tail = match[1].trim().replace(/\\\s*$/g, "");
    for (const token of tail.split(/\s+/)) {
      const clean = token.replace(/^["']|["']$/g, "").replace(/[;,]$/, "");
      if (!clean.startsWith("tests/")) continue;
      if (clean.includes("*")) {
        const prefix = clean.slice(0, clean.indexOf("*"));
        const suffix = clean.slice(clean.lastIndexOf("*") + 1);
        const matches = [...relativeSet].filter((f) => f.startsWith(prefix) && f.endsWith(suffix));
        if (!matches.length) failures.push(rel + ": workflow test glob matched no files: " + clean);
        for (const file of matches) tests.add(file);
      } else {
        explicitRefs++;
        if (!relativeSet.has(clean)) failures.push(rel + ": referenced test file does not exist: " + clean);
        else tests.add(clean);
      }
    }
  }
  workflowTests.set(rel, tests);
  const pinned = content.match(/^\s*ref:\s*([a-f0-9]{40})\s*$/m);
  if (pinned) failures.push(rel + ": checkout is pinned to raw commit SHA (" + pinned[1] + "); replace with a reviewed branch/commit input.");
}

for (const [broadName, broadTests] of workflowTests) {
  if (!/release-safety-gates\.ya?ml$/.test(broadName)) continue;
  for (const [name, tests] of workflowTests) {
    if (name === broadName || tests.size === 0) continue;
    const overlap = [...tests].filter((t) => broadTests.has(t));
    if (overlap.length) reports.push("workflow overlap: " + name + " repeats " + overlap.length + " test(s) already included by " + broadName);
  }
}

// Exact repeated 8-line blocks are advisory only: common helpers/contracts may be intentional.
const sourceFiles = allFiles.filter((p) => {
  const rel = relative(root, p).replaceAll("\\", "/");
  return (extname(p) === ".js" || extname(p) === ".css") && !rel.startsWith(".github/");
});
const blocks = new Map();
for (const path of sourceFiles) {
  const rel = relative(root, path).replaceAll("\\", "/");
  const lines = (await readFile(path, "utf8")).split(/\r?\n/);
  const normalized = lines.map((line) => line.trim().replace(/\s+/g, " "));
  for (let i = 0; i <= normalized.length - 8; i++) {
    const block = normalized.slice(i, i + 8);
    if (block.some((line) => line.length < 18 || line.startsWith("//") || line.startsWith("/*") || line.startsWith("*"))) continue;
    const key = createHash("sha1").update(block.join("\n")).digest("hex");
    const list = blocks.get(key) || [];
    list.push(rel + ":" + (i + 1));
    blocks.set(key, list);
  }
}
const duplicateCandidates = [...blocks.values()]
  .filter((list) => new Set(list.map((v) => v.split(":")[0])).size > 1)
  .sort((a, b) => b.length - a.length).slice(0, 20);

const summary = [
  "## BARAN Autopilot audit",
  "",
  "- Workflows scanned: **" + workflows.length + "**",
  "- Workflow test references checked: **" + explicitRefs + "**",
  "- JS/CSS source files scanned: **" + sourceFiles.length + "**",
  "- Cross-file duplicate-block candidates (top 20 shown): **" + duplicateCandidates.length + "**",
  "- Repeated workflow coverage warnings: **" + reports.length + "**",
  "- Blocking findings: **" + failures.length + "**",
  "",
  "### Workflow overlap candidates",
  ...(reports.length ? reports.map((v) => "- " + v) : ["- None detected."]),
  "",
  "### Exact duplicate-code candidates (advisory; never auto-deleted)",
  ...(duplicateCandidates.length ? duplicateCandidates.map((v) => "- " + v.join(" ↔ ")) : ["- None detected."]),
  "",
  "### Blocking findings",
  ...(failures.length ? failures.map((v) => "- " + v) : ["- None."]),
  "",
  "Duplicate candidates are report-only: semantic equivalence and runtime reachability require review before removal."
].join("\n");

console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
if (failures.length) process.exitCode = 1;
