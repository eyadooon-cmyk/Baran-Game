#!/usr/bin/env node
/**
 * Compare the current isolated admin screenshots with the latest successful
 * main-branch baseline. Pixel differences are review evidence, not an
 * automatic blocker until the baseline/approval process is established.
 */
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve, relative } from "node:path";
import { createHash } from "node:crypto";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

const root = process.cwd();
const baselineDir = resolve(root, process.env.BARAN_VISUAL_BASELINE_DIR || "artifacts/visual-baseline");
const currentDir = resolve(root, process.env.BARAN_VISUAL_CURRENT_DIR || "artifacts/admin-panels-mobile");
const outputDir = resolve(root, process.env.BARAN_VISUAL_DIFF_DIR || "artifacts/visual-diff");

async function pngFiles(dir) {
  const found = [];
  async function walk(path) {
    let entries;
    try { entries = await readdir(path, { withFileTypes: true }); }
    catch { return; }
    for (const entry of entries) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(".png")) found.push(full);
    }
  }
  await walk(dir);
  return found;
}
const currentFiles = await pngFiles(currentDir);
const baselineFiles = await pngFiles(baselineDir);
async function findNamedFile(dir, targetName) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return null; }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isFile() && entry.name === targetName) return full;
    if (entry.isDirectory()) {
      const nested = await findNamedFile(full, targetName);
      if (nested) return nested;
    }
  }
  return null;
}
const baselineSourcePath = await findNamedFile(baselineDir, "baseline-source.txt");
const baselineSourceCommit = baselineSourcePath ? (await readFile(baselineSourcePath, "utf8")).trim() : null;

function createComparisonCanvas(source, width, height) {
  const canvas = new PNG({ width, height });
  // An opaque sentinel makes uncovered space visible to pixelmatch, which
  // intentionally ignores fully transparent pixels in normal image diffs.
  for (let offset = 0; offset < canvas.data.length; offset += 4) {
    canvas.data[offset] = 255;
    canvas.data[offset + 1] = 0;
    canvas.data[offset + 2] = 255;
    canvas.data[offset + 3] = 255;
  }
  PNG.bitblt(source, canvas, 0, 0, source.width, source.height, 0, 0);
  return canvas;
}

await mkdir(outputDir, { recursive: true });

if (!baselineFiles.length) {
  const report = {
    generatedAt: new Date().toISOString(),
    status: "baseline-unavailable",
    currentScreenshotCount: currentFiles.length,
    baselineScreenshotCount: 0,
    note: "No successful main-branch visual baseline artifact was available. This first run records current screenshots; it does not claim a pixel comparison."
  };
  await writeFile(join(outputDir, "visual-diff-report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log("Visual baseline unavailable; current screenshots remain available for review. No pixel-diff result is claimed.");
  process.exit(0);
}

const baselineByName = new Map(baselineFiles.map(path => [path.split(/[\\/]/).at(-1), path]));
const currentByName = new Map(currentFiles.map(path => [path.split(/[\\/]/).at(-1), path]));
const missingCurrent = [...baselineByName.keys()].filter(name => !currentByName.has(name));
const missingBaseline = [...currentByName.keys()].filter(name => !baselineByName.has(name));
const retirementAllowlistPath = resolve(root, "tests/e2e/visual-baseline-retirements.json");
let retirementAllowlist = [];
try {
  const config = JSON.parse(await readFile(retirementAllowlistPath, "utf8"));
  retirementAllowlist = Array.isArray(config.approvedMissingCurrent)
    ? config.approvedMissingCurrent
    : [];
} catch (error) {
  // A baseline comparison with no missing screenshots does not require an
  // allowlist (also keeps isolated unit-test fixtures self-contained).
  // Any missing current screenshot remains unapproved and fails below.
  console.warn("Visual baseline retirement allowlist unavailable; no removals will be approved:", String(error.message || error));
}
const approvedRetirementNames = retirementAllowlist.map(item => item.file);
const duplicateRetirementNames = approvedRetirementNames.filter((name, index) => approvedRetirementNames.indexOf(name) !== index);
const approvedMissingCurrent = missingCurrent.filter(name => approvedRetirementNames.includes(name));
const unexpectedMissingCurrent = missingCurrent.filter(name => !approvedRetirementNames.includes(name));
const staleApprovedRetirements = approvedRetirementNames.filter(name => !missingCurrent.includes(name));
const results = [];
const errors = [];
const dimensionChanges = [];

for (const name of [...baselineByName.keys()].sort()) {
  const baselinePath = baselineByName.get(name);
  const currentPath = currentByName.get(name);
  if (!currentPath) continue;
  const baselineBuffer = await readFile(baselinePath);
  const currentBuffer = await readFile(currentPath);
  let baseline, current;
  try {
    baseline = PNG.sync.read(baselineBuffer);
    current = PNG.sync.read(currentBuffer);
  } catch (error) {
    errors.push(name + ": invalid PNG (" + String(error.message || error) + ")");
    continue;
  }
  // Compare on a shared transparent canvas. A taller/shorter panel is a
  // legitimate layout change to review, not a corrupt screenshot or a reason
  // to skip the visual comparison entirely.
  const compareWidth = Math.max(baseline.width, current.width);
  const compareHeight = Math.max(baseline.height, current.height);
  const baselineCanvas = createComparisonCanvas(baseline, compareWidth, compareHeight);
  const currentCanvas = createComparisonCanvas(current, compareWidth, compareHeight);
  const diff = new PNG({ width: compareWidth, height: compareHeight });
  const changedPixels = pixelmatch(baselineCanvas.data, currentCanvas.data, diff.data, compareWidth, compareHeight, {
    threshold: 0.1,
    includeAA: false,
    alpha: 0.55
  });
  const totalPixels = compareWidth * compareHeight;
  const dimensionChanged = baseline.width !== current.width || baseline.height !== current.height;
  if (dimensionChanged) {
    dimensionChanges.push({
      name,
      baselineWidth: baseline.width,
      currentWidth: current.width,
      widthDelta: current.width - baseline.width,
      baselineHeight: baseline.height,
      currentHeight: current.height,
      heightDelta: current.height - baseline.height
    });
  }
  const percent = totalPixels ? changedPixels / totalPixels * 100 : 0;
  const diffName = name.replace(/\.png$/i, "-diff.png");
  await writeFile(join(outputDir, diffName), PNG.sync.write(diff));
  results.push({
    name,
    width: compareWidth,
    height: compareHeight,
    baselineWidth: baseline.width,
    currentWidth: current.width,
    widthDelta: current.width - baseline.width,
    baselineHeight: baseline.height,
    currentHeight: current.height,
    heightDelta: current.height - baseline.height,
    dimensionChanged,
    changedPixels,
    totalPixels,
    changedPercent: Number(percent.toFixed(4)),
    baselineSha256: createHash("sha256").update(baselineBuffer).digest("hex"),
    currentSha256: createHash("sha256").update(currentBuffer).digest("hex"),
    diffArtifact: relative(root, join(outputDir, diffName)).replaceAll("\\", "/")
  });
}

const report = {
  generatedAt: new Date().toISOString(),
  status: errors.length || unexpectedMissingCurrent.length || missingBaseline.length || duplicateRetirementNames.length
    ? "incomplete"
    : approvedMissingCurrent.length ? "compared-with-approved-retirements"
    : dimensionChanges.length ? "compared-with-layout-changes" : "compared",
  comparisonMode: "pixelmatch-review-only",
  baselineSourceCommit,
  threshold: { pixelmatchColorThreshold: 0.1, includeAntiAliasing: false },
  baselineScreenshotCount: baselineFiles.length,
  currentScreenshotCount: currentFiles.length,
  comparedScreenshotCount: results.length,
  totalChangedPixels: results.reduce((sum, item) => sum + item.changedPixels, 0),
  changedScreenshots: results.filter(item => item.changedPixels > 0).length,
  missingCurrent,
  approvedMissingCurrent,
  unexpectedMissingCurrent,
  staleApprovedRetirements,
  duplicateRetirementNames,
  missingBaseline,
  dimensionChanges,
  errors,
  results,
  note: "Pixel differences are uploaded for human review. Uncovered canvas area is filled magenta to make dimension changes visible to pixelmatch. Differences are not yet a merge blocker; strict thresholds require an approved baseline-update workflow."
};
await writeFile(join(outputDir, "visual-diff-report.json"), JSON.stringify(report, null, 2) + "\n");
const summary = [
  "## BARAN visual regression comparison",
  "",
  "- Baseline screenshots: **" + baselineFiles.length + "**",
  "- Current screenshots: **" + currentFiles.length + "**",
  "- Compared screenshots: **" + results.length + "**",
  "- Screenshots with pixel differences: **" + report.changedScreenshots + "**",
  "- Total changed pixels: **" + report.totalChangedPixels.toLocaleString("en-US") + "**",
  "- Missing current screenshots: **" + missingCurrent.length + "**",
  "- Approved retired-panel screenshots: **" + approvedMissingCurrent.length + "** (" + approvedMissingCurrent.join(", ") + ")",
  "- Unapproved missing current screenshots: **" + unexpectedMissingCurrent.length + "**",
  "- Stale retirement allowlist entries: **" + staleApprovedRetirements.length + "**",
  "- Missing baseline screenshots: **" + missingBaseline.length + "**",
  "- Layout dimension changes (compared, not discarded): **" + dimensionChanges.length + "**",
  "- Invalid PNG errors: **" + errors.length + "**",
  "",
  "All size changes are compared on a common canvas; magenta marks uncovered area so additions/removals remain visible to pixelmatch. Inspect the diff PNGs and JSON artifact before approving visual changes."
];
console.log(summary.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFile } = await import("node:fs/promises");
  await appendFile(process.env.GITHUB_STEP_SUMMARY, summary.join("\n") + "\n");
}
if (errors.length || unexpectedMissingCurrent.length || missingBaseline.length || duplicateRetirementNames.length) {
  console.error("::error::Visual baseline comparison found unapproved screenshot removals or duplicate retirement entries.");
  process.exitCode = 1;
}
if (process.env.BARAN_VISUAL_EXPECT_IDENTICAL === "true" && report.totalChangedPixels > 0) {
  console.error("::error::Visual diff self-test expected identical screenshots but detected changed pixels.");
  process.exitCode = 1;
}
