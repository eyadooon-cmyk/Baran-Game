#!/usr/bin/env node
/**
 * Prevent new inline HTML debt. Existing handlers/styles are grandfathered:
 * a PR may keep or reduce the current count, but may not increase it.
 */
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";

const base = process.env.BARAN_BASE_SHA;
if (!base) {
  console.error("::error::BARAN_BASE_SHA is required for the inline-markup growth check.");
  process.exit(1);
}

function git(args, encoding = "utf8") {
  return execFileSync("git", args, { encoding, stdio: ["ignore", "pipe", "pipe"] });
}
function listHtml(ref) {
  const raw = git(ref === "HEAD"
    ? ["ls-files", "-z", "--", "*.html"]
    : ["ls-tree", "-r", "--name-only", "-z", ref, "--", "*.html"], "buffer");
  return raw.toString("utf8").split("\0").filter(Boolean);
}
function metrics(source) {
  const scriptTags = [...source.matchAll(/<script\b([^>]*)>/gi)];
  return {
    inlineEventHandlers: [...source.matchAll(/\son[a-z][\w:-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi)].length,
    inlineStyleAttributes: [...source.matchAll(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi)].length,
    inlineStyleBlocks: [...source.matchAll(/<style\b/gi)].length,
    inlineScriptBlocks: scriptTags.filter(match => !/\bsrc\s*=/i.test(match[1])).length
  };
}
async function currentFile(path) {
  try { return await readFile(path, "utf8"); } catch { return ""; }
}
function baseFile(path) {
  try { return git(["show", base + ":" + path]); } catch { return ""; }
}

const baseFiles = listHtml(base);
const currentFiles = listHtml("HEAD");
const allFiles = [...new Set([...baseFiles, ...currentFiles])].sort();
const totals = { base: {}, current: {} };
const perFileChanges = [];
for (const path of allFiles) {
  const before = metrics(baseFile(path));
  const after = metrics(await currentFile(path));
  for (const key of Object.keys(before)) {
    totals.base[key] = (totals.base[key] || 0) + before[key];
    totals.current[key] = (totals.current[key] || 0) + after[key];
    if (after[key] !== before[key]) perFileChanges.push({ path, metric: key, before: before[key], after: after[key], delta: after[key] - before[key] });
  }
}
const increases = Object.keys(totals.base)
  .filter(key => totals.current[key] > totals.base[key])
  .map(key => ({ metric: key, before: totals.base[key], after: totals.current[key], increase: totals.current[key] - totals.base[key] }));
const report = {
  base,
  htmlFilesCompared: allFiles.length,
  totals,
  perFileChanges,
  increases,
  policy: "No new inline event handlers, style attributes, style blocks, or inline script blocks. Existing debt may stay flat or decrease."
};
console.log(JSON.stringify(report, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const summary = [
    "## Inline HTML debt guard",
    "",
    "- HTML files compared: **" + allFiles.length + "**",
    ...Object.keys(totals.base).map(key => "- " + key + ": **" + totals.base[key] + "** → **" + totals.current[key] + "**"),
    "- New inline debt metrics: **" + increases.length + "**"
  ];
  const { appendFile } = await import("node:fs/promises");
  await appendFile(process.env.GITHUB_STEP_SUMMARY, summary.join("\n") + "\n");
}
if (increases.length) {
  for (const item of increases) console.error("::error::" + item.metric + " increased from " + item.before + " to " + item.after + " across tracked HTML files.");
  process.exit(1);
}
console.log("Inline HTML debt did not grow.");
