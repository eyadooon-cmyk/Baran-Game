#!/usr/bin/env node
/**
 * BARAN Engineering Control — read-only architecture inventory.
 * Evidence for safe refactoring; never edits source, deletes files, or touches production data.
 */
import { readdir, readFile, mkdir, writeFile, stat, appendFile } from "node:fs/promises";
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
  records.push({
    path: relative(root, path).replaceAll("\\", "/"),
    bytes: info.size,
    extension: extname(path).toLowerCase()
  });
}
const bySize = [...records].sort((a, b) => b.bytes - a.bytes);
const extensions = [".html", ".js", ".mjs", ".css", ".ts", ".sql", ".yml", ".yaml"];
const counts = Object.fromEntries(extensions.map(ext => [ext, records.filter(file => file.extension === ext).length]));
const index = records.find(file => file.path === "index.html");
const htmlMetrics = {
  inlineScripts: 0, inlineScriptBytes: 0, linkedScripts: 0, blockingExternalScripts: 0,
  inlineStyles: 0, inlineStyleBytes: 0, linkedStyles: 0, inlineEventHandlers: 0,
  duplicateIds: [], localReferences: [], missingLocalReferences: []
};
const cssSelectorOwners = new Map();

function addCssSelectors(source, owner) {
  // Keyframe steps ("from", "to", "50%") are not reusable CSS selectors.
  const withoutKeyframes = source.replace(/@(?:-webkit-)?keyframes[^\{]+\{(?:[^{}]|\{[^{}]*\})*\}/gi, "");
  for (const match of withoutKeyframes.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    const raw = match[1].trim();
    if (!raw || raw.startsWith("@")) continue;
    for (const selector of raw.split(",").map(value => value.trim()).filter(Boolean)) {
      const owners = cssSelectorOwners.get(selector) || new Set();
      owners.add(owner);
      cssSelectorOwners.set(selector, owners);
    }
  }
}

if (index) {
  const html = await readFile(resolve(root, "index.html"), "utf8");
  const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  const styleTags = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)];
  htmlMetrics.inlineScripts = scriptTags.filter(match => !/\bsrc\s*=/i.test(match[1])).length;
  htmlMetrics.inlineScriptBytes = scriptTags.filter(match => !/\bsrc\s*=/i.test(match[1])).reduce((sum, match) => sum + match[2].length, 0);
  htmlMetrics.linkedScripts = scriptTags.filter(match => /\bsrc\s*=/i.test(match[1])).length;
  htmlMetrics.blockingExternalScripts = scriptTags.filter(match => /\bsrc\s*=/i.test(match[1]) && !/\b(?:async|defer)\b/i.test(match[1])).length;
  htmlMetrics.inlineStyles = styleTags.length;
  htmlMetrics.inlineStyleBytes = styleTags.reduce((sum, match) => sum + match[1].length, 0);
  htmlMetrics.linkedStyles = [...html.matchAll(/<link\b([^>]*\brel\s*=\s*["']stylesheet["'][^>]*)>/gi)].length;
  htmlMetrics.inlineEventHandlers = [...html.matchAll(/\son[a-z]+\s*=\s*["']/gi)].length;

  const idCounts = new Map();
  for (const match of html.matchAll(/\bid\s*=\s*(["'])(.*?)\1/gi)) {
    const id = match[2].trim();
    if (id) idCounts.set(id, (idCounts.get(id) || 0) + 1);
  }
  htmlMetrics.duplicateIds = [...idCounts.entries()].filter(([, count]) => count > 1).map(([id, count]) => ({ id, count }));

  styleTags.forEach((match, index) => addCssSelectors(match[1], "index.html:inline-style:" + (index + 1)));
  const refs = [];
  for (const match of html.matchAll(/<(?:script|link)\b([^>]+)>/gi)) {
    const tag = match[0], attrs = match[1];
    const attr = /<script/i.test(tag) ? "src" : "href";
    const found = attrs.match(new RegExp("\\b" + attr + "\\s*=\\s*[\"']([^\"']+)[\"']", "i"));
    if (!found) continue;
    const value = found[1].trim();
    if (!value || /^(?:https?:)?\/\//i.test(value) || /^(?:data:|blob:|#|javascript:)/i.test(value)) continue;
    const pathname = value.split(/[?#]/)[0];
    if (!pathname) continue;
    const normalized = pathname.replace(/^\.\//, "").replace(/^\//, "");
    const candidate = resolve(root, normalized);
    const exists = candidate.startsWith(root + "/") && records.some(file => resolve(root, file.path) === candidate);
    refs.push({ tag: attr, value, exists });
  }
  htmlMetrics.localReferences = refs;
  htmlMetrics.missingLocalReferences = refs.filter(ref => !ref.exists);
}

const cssFiles = records.filter(file => file.extension === ".css");
for (const file of cssFiles) addCssSelectors(await readFile(resolve(root, file.path), "utf8"), file.path);
const repeatedSelectorEntries = [...cssSelectorOwners.entries()]
  .filter(([, owners]) => owners.size > 1)
  .map(([selector, owners]) => ({ selector, files: [...owners].sort() }))
  .sort((a, b) => b.files.length - a.files.length);
const repeatedSelectors = repeatedSelectorEntries.slice(0, 100);

const workflows = records.filter(file => file.path.startsWith(".github/workflows/") && /\.ya?ml$/.test(file.path)).map(file => file.path).sort();
const testFiles = records.filter(file => /^tests\/.*\.(?:test|spec)\.mjs$/.test(file.path)).map(file => file.path).sort();
const e2eFiles = testFiles.filter(path => path.startsWith("tests/e2e/"));
const unitTests = testFiles.filter(path => !path.startsWith("tests/e2e/"));
const migrationFiles = records.filter(file => file.path.startsWith("supabase/migrations/") && file.extension === ".sql");
const migrationVersions = new Map();
for (const file of migrationFiles) {
  const version = file.path.split("/").at(-1).match(/^(\d{8,})/ )?.[1];
  if (version) migrationVersions.set(version, [...(migrationVersions.get(version) || []), file.path]);
}
const duplicateMigrationVersions = [...migrationVersions.entries()].filter(([, paths]) => paths.length > 1);
const screenshotBaselines = records.filter(file =>
  file.path.startsWith("tests/e2e/") && /\.(?:png|webp)$/i.test(file.path)
).map(file => file.path);

const findings = [];
if (index?.bytes > 500_000) findings.push({
  severity: "high", area: "storefront architecture",
  evidence: "index.html is " + index.bytes + " bytes; the entrypoint also contains " + htmlMetrics.inlineStyles + " inline style blocks and " + htmlMetrics.inlineScripts + " inline scripts.",
  action: "Map responsibilities and extract only well-bounded modules behind regression tests; do not mass-split automatically."
});
if (htmlMetrics.missingLocalReferences.length) findings.push({
  severity: "high", area: "asset integrity",
  evidence: htmlMetrics.missingLocalReferences.length + " static local script/style reference(s) do not resolve.",
  action: "Review each path and determine whether it is intentionally generated or a broken reference before changing it."
});
if (htmlMetrics.duplicateIds.length) findings.push({
  severity: "high", area: "HTML integrity",
  evidence: htmlMetrics.duplicateIds.length + " duplicate HTML id value(s) were found in index.html.",
  action: "Resolve duplicates after checking selectors and runtime references; changing IDs can break navigation and automation."
});
if (!screenshotBaselines.length) findings.push({
  severity: "medium", area: "visual regression",
  evidence: "No committed screenshot baseline images exist under tests/e2e; current screenshots are review artifacts, not pixel-diff references.",
  action: "Establish and review stable baselines for representative storefront/admin states before enabling strict screenshot-diff blocking."
});
if (duplicateMigrationVersions.length) findings.push({
  severity: "high", area: "database migration integrity",
  evidence: duplicateMigrationVersions.length + " duplicate migration version prefix(es) were found.",
  action: "Resolve version collisions before applying migrations; never rename an applied production migration without a compatibility plan."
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
    unitTestCount: unitTests.length,
    e2eFiles,
    migrationCount: migrationFiles.length,
    duplicateMigrationVersions,
    screenshotBaselineCount: screenshotBaselines.length,
    html: htmlMetrics,
    css: {
      fileCount: cssFiles.length,
      totalBytes: cssFiles.reduce((sum, file) => sum + file.bytes, 0),
      repeatedSelectorCount: repeatedSelectorEntries.length,
      repeatedSelectorSamples: repeatedSelectors
    },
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
await writeFile(resolve(outDir, "baran-engineering-inventory.json"), JSON.stringify(report, null, 2) + "\n");
const lines = [
  "## BARAN Engineering Control — repository inventory", "",
  "- Files scanned: **" + report.inventory.totalFiles + "**",
  "- JavaScript: **" + counts[".js"] + "**; CSS: **" + counts[".css"] + "**; HTML: **" + counts[".html"] + "**; SQL: **" + counts[".sql"] + "**",
  "- Workflows: **" + workflows.length + "**; unit tests: **" + unitTests.length + "**; browser E2E specs: **" + e2eFiles.length + "**",
  "- SQL migrations: **" + migrationFiles.length + "**; duplicate migration versions: **" + duplicateMigrationVersions.length + "**",
  "- Main HTML entrypoint: **" + (index ? index.bytes.toLocaleString("en-US") + " bytes" : "not found") + "**",
  "- Inline scripts/styles: **" + htmlMetrics.inlineScripts + "/" + htmlMetrics.inlineStyles + "**; inline handlers: **" + htmlMetrics.inlineEventHandlers + "**",
  "- CSS files: **" + cssFiles.length + "**; repeated selectors across files: **" + repeatedSelectorEntries.length + "** (advisory; top 100 reported)",
  "- Static local asset references: **" + htmlMetrics.localReferences.length + "**; unresolved: **" + htmlMetrics.missingLocalReferences.length + "**",
  "- Committed visual baselines: **" + screenshotBaselines.length + "**", "",
  "### Largest source files", ...bySize.slice(0, 10).map(file => "- " + file.path + " — " + file.bytes.toLocaleString("en-US") + " bytes"), "",
  "### Engineering findings", ...(findings.length ? findings.map(item => "- **" + item.severity.toUpperCase() + " · " + item.area + ":** " + item.evidence + " Next: " + item.action) : ["- No structural findings from this inventory."]), "",
  "Full machine-readable report: artifacts/baran-engineering-inventory.json", "",
  "This report is diagnostic only. It never deletes or rewrites source files."
];
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
