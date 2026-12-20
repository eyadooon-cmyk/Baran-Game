import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";

const archiveRoot = new URL("../supabase/migration-recovery/production-ledger/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("manifest.json", archiveRoot), "utf8"));

test("post-2026-12-12 production ledger extension contains the three exact later migrations", () => {
  assert.equal(manifest.status, "read_only_production_ledger_extension_not_deployable");
  assert.equal(manifest.migration_count, 3);
  assert.deepEqual(manifest.entries.map((entry) => entry.version), [
    "20261214163646",
    "20261214163659",
    "20261214165425",
  ]);
});

test("each production ledger extension SQL body matches its recorded SHA-256", async () => {
  const actualFiles = new Set((await readdir(archiveRoot)).filter((name) => name.endsWith(".sql")));
  const expectedFiles = manifest.entries.map((entry) => entry.file);
  assert.equal(expectedFiles.length, 3);
  for (const file of expectedFiles) assert.equal(actualFiles.has(file), true, file + " exists in the complete production-ledger archive");
  for (const entry of manifest.entries) {
    const sql = await readFile(new URL(entry.file, archiveRoot), "utf8");
    assert.equal(sql.length, entry.characters, entry.file + " character count");
    assert.equal(createHash("sha256").update(sql, "utf8").digest("hex"), entry.sha256, entry.file + " SHA-256");
  }
});

test("historical 279-file replay snapshot remains separate from the three-file extension", async () => {
  const historical = JSON.parse(await readFile(new URL("../supabase/migration-recovery/manifest.json", import.meta.url), "utf8"));
  assert.equal(historical.migration_count, 279);
  assert.equal(historical.entries.length, 279);
  assert.equal(historical.entries.length + manifest.entries.length, 282);
});
