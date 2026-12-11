import test from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";

const migrationDirectory = resolve("supabase/migrations");
const files = (await readdir(migrationDirectory))
  .filter((name) => name.endsWith(".sql"))
  .sort();

const approvedExistingCollisions = new Set([
  "20261117210000",
  "20261127000100",
  "20261127000200",
  "20261202100000",
  "20261202120000",
]);

test("no new Supabase migration timestamp collisions are introduced", () => {
  const byVersion = new Map();
  for (const file of files) {
    const match = file.match(/^(\d{14})_.+\.sql$/);
    assert.ok(match, "Migration filename must begin with a 14-digit version: " + file);
    const names = byVersion.get(match[1]) || [];
    names.push(file);
    byVersion.set(match[1], names);
  }

  const collisions = [...byVersion.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([version, names]) => ({ version, names }));

  const unexpected = collisions.filter(({ version }) => !approvedExistingCollisions.has(version));
  assert.deepEqual(
    unexpected,
    [],
    "New migration version collisions are blocked. Reconcile production history before assigning or changing versions.",
  );

  const missingKnown = [...approvedExistingCollisions].filter((version) => !byVersion.has(version));
  assert.deepEqual(
    missingKnown,
    [],
    "An existing collision baseline changed; review migration history before updating this guard.",
  );
});
