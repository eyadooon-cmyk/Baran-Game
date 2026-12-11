import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { PNG } from "pngjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scriptPath = join(repoRoot, "scripts", "baran-visual-diff.mjs");

function solidPng(width, height, rgba = [255, 255, 255, 255]) {
  const png = new PNG({ width, height });
  for (let offset = 0; offset < png.data.length; offset += 4) {
    png.data.set(rgba, offset);
  }
  return PNG.sync.write(png);
}

async function runComparison({ baselinePng, currentPng }) {
  const root = await mkdtemp(join(tmpdir(), "baran-visual-diff-"));
  const baselineDir = join(root, "baseline");
  const currentDir = join(root, "current");
  const outputDir = join(root, "diff");
  await mkdir(join(baselineDir, "admin-panels-mobile"), { recursive: true });
  await mkdir(join(currentDir, "admin-panels-mobile"), { recursive: true });
  await writeFile(join(baselineDir, "admin-panels-mobile", "panel.png"), baselinePng);
  await writeFile(join(currentDir, "admin-panels-mobile", "panel.png"), currentPng);
  await writeFile(join(baselineDir, "admin-panels-mobile", "baseline-source.txt"), "test-main-sha\n");

  const result = spawnSync(process.execPath, [scriptPath], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      BARAN_VISUAL_BASELINE_DIR: baselineDir,
      BARAN_VISUAL_CURRENT_DIR: currentDir,
      BARAN_VISUAL_DIFF_DIR: outputDir
    }
  });
  const report = JSON.parse(await readFile(join(outputDir, "visual-diff-report.json"), "utf8"));
  return { root, result, report, outputDir };
}

test("visual comparison reports changed panel dimensions without discarding the image diff", async () => {
  const comparison = await runComparison({
    baselinePng: solidPng(8, 8),
    currentPng: solidPng(8, 10)
  });
  try {
    assert.equal(comparison.result.status, 0, comparison.result.stderr || comparison.result.stdout);
    assert.equal(comparison.report.status, "compared-with-layout-changes");
    assert.deepEqual(comparison.report.errors, []);
    assert.equal(comparison.report.dimensionChanges.length, 1);
    assert.equal(comparison.report.dimensionChanges[0].heightDelta, 2);
    assert.equal(comparison.report.results[0].dimensionChanged, true);
    assert.equal(comparison.report.results[0].baselineHeight, 8);
    assert.equal(comparison.report.results[0].currentHeight, 10);
    assert.ok(comparison.report.results[0].changedPixels > 0, "added layout area must be visible in the pixel diff");
    const diffBytes = await readFile(join(comparison.outputDir, "panel-diff.png"));
    const diffPng = PNG.sync.read(diffBytes);
    assert.equal(diffPng.width, 8);
    assert.equal(diffPng.height, 10);
  } finally {
    await rm(comparison.root, { recursive: true, force: true });
  }
});

test("identical panel dimensions and pixels produce a clean comparison", async () => {
  const png = solidPng(8, 8, [24, 16, 32, 255]);
  const comparison = await runComparison({ baselinePng: png, currentPng: png });
  try {
    assert.equal(comparison.result.status, 0, comparison.result.stderr || comparison.result.stdout);
    assert.equal(comparison.report.status, "compared");
    assert.deepEqual(comparison.report.dimensionChanges, []);
    assert.deepEqual(comparison.report.errors, []);
    assert.equal(comparison.report.totalChangedPixels, 0);
    assert.equal(comparison.report.results[0].dimensionChanged, false);
  } finally {
    await rm(comparison.root, { recursive: true, force: true });
  }
});
