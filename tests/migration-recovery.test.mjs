import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";

const root = new URL("../supabase/migration-recovery/production/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("../supabase/migration-recovery/manifest.json", import.meta.url), "utf8"));

test("recovered migration snapshot has the expected complete production ledger", () => {
  assert.equal(manifest.status, "read_only_recovery_snapshot_not_deployable");
  assert.equal(manifest.migration_count, 282);
  assert.equal(manifest.entries.length, 282);
  assert.equal(new Set(manifest.entries.map((entry) => entry.version)).size, 282);
  assert.equal(new Set(manifest.entries.map((entry) => entry.file)).size, 282);
});

test("every recovered SQL body exactly matches its recorded production SHA-256", async () => {
  const actualFiles = (await readdir(root)).filter((name) => name.endsWith(".sql")).sort();
  const expectedFiles = manifest.entries.map((entry) => entry.file).sort();
  assert.deepEqual(actualFiles, expectedFiles);
  for (const entry of manifest.entries) {
    const sql = await readFile(new URL(entry.file, root), "utf8");
    assert.equal(sql.length, entry.characters, entry.file + " character count");
    assert.equal(createHash("sha256").update(sql, "utf8").digest("hex"), entry.sha256, entry.file + " SHA-256");
  }
});

test("existing deployable local migrations are preserved and exactly mapped where possible", async () => {
  const localRoot = new URL("../supabase/migrations/", import.meta.url);
  const localFiles = (await readdir(localRoot)).filter((name) => name.endsWith(".sql")).sort();
  const productionByHash = new Map();
  for (const entry of manifest.entries) {
    const list = productionByHash.get(entry.sha256) ?? [];
    list.push(entry);
    productionByHash.set(entry.sha256, list);
  }
  let exactMatches = 0;
  for (const file of localFiles) {
    const sql = await readFile(new URL(file, localRoot), "utf8");
    const digest = createHash("sha256").update(sql, "utf8").digest("hex");
    if (productionByHash.has(digest)) exactMatches++;
  }
  assert.equal(localFiles.length, 123);
  assert.equal(exactMatches, 72);
  assert.equal(localFiles.length - exactMatches, 51);
});
