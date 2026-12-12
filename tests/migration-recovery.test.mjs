import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";

const root = new URL("../supabase/migration-recovery/production/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("../supabase/migration-recovery/manifest.json", import.meta.url), "utf8"));

test("recovered migration snapshot has the expected complete production ledger", () => {
  assert.equal(manifest.status, "read_only_recovery_snapshot_not_deployable");
  assert.equal(manifest.migration_count, 279);
  assert.equal(manifest.entries.length, 279);
  assert.equal(new Set(manifest.entries.map((entry) => entry.version)).size, 279);
  assert.equal(new Set(manifest.entries.map((entry) => entry.file)).size, 279);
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
