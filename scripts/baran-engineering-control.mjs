#!/usr/bin/env node
/**
 * BARAN Engineering Control — read-only architecture inventory.
 * Produces evidence for safe refactoring; never edits source, deletes files,
 * touches production data, or decides that duplicate code is safe to remove.
 */
import { readdir, readFile, mkdir, writeFile, stat } from "node:fs/promises";
import { join, relative, extname, resolve } from "node:path";

const root = process.cwd();
const ignored = new Set([".git", "node_modules", ".wrangler", "dist", "build", "coverage", "artifacts"]);
async function walk(dir, out = []) {
  let entries = [];
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if (ignored.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}
const files = await walk(root);
const records = [];
for (const path of files) {
  const info = await stat(path);
  const rel = relative(root, path).replaceAll("\\", "/");
  records.push({ path: rel, bytes: info.size, extension: extname(path).toLowerCase() });
}
const bySize = [...records].sort((a, b) => b.bytes - a.bytes);
const counts = Object.fromEntries([".html", ".js", ".mjs", ".css", ".ts", ".sql", ".yml", ".yaml"].map(ext => [
  ext, records.filter(file => file.extension === ext).length
]));
const index = records.find(file => file.path === "index.html");
let htmlMetrics = { inlineScripts: 0, inlineStyles: 0, linkedScripts: 0, linkedStyles: 0, localReferences: [], missingLocalReferences: [] };
if (index) {
  const html = await readFile(resolve(root, "index.html"), "utf8");
  const scriptTags = [...html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script\\s*>/gi)];
  const styleTags = [...html.matchAll(/<style\\b[^>]*>([\\s\\S]*?)<\\/style\\s*>/gi)];
  htmlMetrics.inlineScripts = scriptTags.filter(match => !/\\bsrc\\s*=/i.test(match[1])).length;
  htmlMetrics.linkedScripts = scriptTags.filter(match => /\\bsrc\\s*=/i.test(match[1])).length;
  htmlMetrics.inlineStyles = styleTags.length;
  htmlMetrics.linkedStyles = [...html.matchAll(/<link\\b([^>]*\\brel\\s*=\\s*["']stylesheet["'][^>]*)>/gi)].length;
  const refs = [];
  for (const match of html.matchAll(/<(?:script|link)\\b([^>]+)>/gi)) {
    const tag = match[0], attrs = match[1];
    const attr = /<script/i.test(tag) ? "src" : "href";
    const found = attrs.match(new RegExp("\\b" + attr + "\\s*=\\s*["']([^"']+)["']", "i"));
    if (!found) continue;
    const value = found[1].trim();
    if (!value || /^(?:https?:)?\\/\\//i.test(value) || /^(?:data:|blob:|#|javascript:)/i.test(value)) continue;
    const pathname = value.split(/[?#]/)[0];
    if (!pathname) continue;
    const normalized = pathname.replace(/^\\.\\//, "").replace(/^\\//, "");
    const candidate = resolve(root, normalized);
    const exists = candidate.startsWith(root + "/") && records.some(file => resolve(root, file.path) === candidate);
    refs.push({ tag: attr, value, exists });
  }
  htmlMetrics.localReferences = refs;
  htmlMetrics.missingLocalReferences = refs.filter(ref => !ref.exists);
}
const workflows = records.filter(file => file.path.startsWith(".github/workflows/") && /\\.ya?ml$/.test(file.path)).map(file => file.path).sort();
const testFiles = records.filter(file => /^tests\\/.*\\.test\\.mjs$/.test(file.path) || /^tests\\/.*\\.spec\\.mjs$/.test(file.path)).map(file => file.path).sort();
const e2eFiles = testFiles.filter(path => path.startsWith("tests/e2e/"));
const findings = [];
if (index?.bytes > 500_000) findings.push({
  severity: "high",
  area: "storefront architecture",
  evidence: "index.html is " + index.bytes + " bytes; a large single entrypoint increases change coupling and review effort.",
  action: "Map inline responsibilities and extract only well-bounded modules behind regression tests; do not mass-split automatically."
});
if (!records.some(file => file.path === "package.json")) findings.push({
  severity: "medium",
  area: "tooling",
  evidence: "No root package.json exists in the audited tree.",
  action: "Keep CI tool versions explicit; introduce a manifest only with a reviewed dependency and lockfile plan."
});
if (htmlMetrics.missingLocalReferences.length) findings.push({
  severity: "high",
  area: "asset integrity",
  evidence: htmlMetrics.missingLocalReferences.length + " static local script/style reference(s) do not resolve.",
  action: "Review each path and determine whether it is intentionally generated or a broken reference before changing it."
});
if (!e2eFiles.some(path => path.includes("visual") || path.includes("snapshot"))) findings.push({
  severity: "medium",
  area: "visual regression",
  evidence: "No dedicated visual-baseline test file is present under tests/.",
  action: "Add approved, reviewable screenshot baselines for representative storefront and admin states; unique screenshots alone do not prove visual correctness."
});
const report = {
  generatedAt: new Date().toISOString(),
  mode: "read-only",
  safety: "No source files, production data, secrets, or deployment settings were modified.",
  inventory: {
    totalFiles: records.length,
    byExtension: counts,
    workflows,
    testFileCount: testFiles.length,
    e2eFiles,
    html: htmlMetrics,
    largestFiles: bySize.slice(0, 20)
  },
  findings,
  policy: {
    automaticDeletion: false,
    automaticRefactoring: false,
    duplicateCodeDisposition: "advisory only; semantic review and reachability proof required",
    productionMutation: false
  }
};
const outDir = resolve(root, "artifacts");
await mkdir(outDir, { recursive: true });
await writeFile(resolve(outDir, "baran-engineering-inventory.json"), JSON.stringify(report, null, 2) + "\\n");
const lines = [
  "## BARAN Engineering Control — repository inventory",
  "",
  "- Files scanned: **" + report.inventory.totalFiles + "**",
  "- JavaScript: **" + counts[".js"] + "**; CSS: **" + counts[".css"] + "**; HTML: **" + counts[".html"] + "**; SQL: **" + counts[".sql"] + "**",
  "- Workflows: **" + workflows.length + "**; tests: **" + testFiles.length + "**; browser E2E specs: **" + e2eFiles.length + "**",
  "- Main HTML entrypoint: **" + (index ? index.bytes.toLocaleString("en-US") + " bytes" : "not found") + "**",
  "- Inline scripts/styles: **" + htmlMetrics.inlineScripts + "/" + htmlMetrics.inlineStyles + "**; linked scripts/styles: **" + htmlMetrics.linkedScripts + "/" + htmlMetrics.linkedStyles + "**",
  "- Static local asset references: **" + htmlMetrics.localReferences.length + "**; unresolved: **" + htmlMetrics.missingLocalReferences.length + "**",
  "",
  "### Largest source files",
  ...bySize.slice(0, 10).map(file => "- \`" + file.path + "\` — " + file.bytes.toLocaleString("en-US") + " bytes"),
  "",
  "### Engineering findings",
  ...(findings.length ? findings.map(item => "- **" + item.severity.toUpperCase() + " · " + item.area + ":** " + item.evidence + " Next: " + item.action) : ["- No structural findings from this inventory."]),
  "",
  "Full machine-readable report: \`artifacts/baran-engineering-inventory.json\`",
  "",
  "This report is diagnostic only. It never deletes or rewrites source files."
];
console.log(lines.join("\\n"));
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFile } = await import("node:fs/promises");
  await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join("\\n") + "\\n");
}
