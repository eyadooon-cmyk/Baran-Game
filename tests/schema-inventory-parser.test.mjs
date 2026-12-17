import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/engineering/build-schema-inventory.mjs", import.meta.url));

test("schema inventory handles all BARAN schemas, trigger variants, and IF NOT EXISTS sequences", () => {
  const dir = mkdtempSync(join(tmpdir(), "baran-schema-inventory-"));
  try {
    const input = join(dir, "schema.sql");
    const output = join(dir, "inventory.json");
    writeFileSync(input, `
CREATE SCHEMA IF NOT EXISTS baran_private_empty;
CREATE TABLE public.sample_table (
  id bigint NOT NULL
);
CREATE OR REPLACE TRIGGER sample_trigger
AFTER INSERT ON public.sample_table
FOR EACH ROW EXECUTE FUNCTION public.sample_fn();
CREATE SEQUENCE IF NOT EXISTS public.sample_sequence;
CREATE FUNCTION private.fn_test(p_amount numeric(10,2), p_note text DEFAULT 'a,b', p_when timestamptz DEFAULT now()) RETURNS void LANGUAGE sql AS $ SELECT; $;
CREATE TABLE private.sample_private (
  id bigint NOT NULL
);
CREATE TABLE baran_private.sample_private_internal (
  id bigint NOT NULL
);
CREATE TABLE baran_private_backup.sample_private_backup (
  id bigint NOT NULL
);
CREATE CONSTRAINT TRIGGER sample_constraint_trigger
AFTER INSERT ON baran_private.sample_private
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.sample_fn();
`);
    const run = spawnSync(process.execPath, [script, input, output], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || run.stdout);
    const report = JSON.parse(readFileSync(output, "utf8"));
    assert.deepEqual(report.schemas, ["baran_private", "baran_private_backup", "baran_private_empty", "private", "public"]);
    assert.equal(report.table_count, 4);
    assert.deepEqual(report.tables.map((table) => table.schema + "." + table.name), [
      "baran_private_backup.sample_private_backup",
      "baran_private.sample_private_internal",
      "private.sample_private",
      "public.sample_table"
    ]);
    assert.deepEqual(report.sequences, [{ schema: "public", name: "sample_sequence" }]);
    assert.equal(report.functions.find((fn) => fn.name === "fn_test").argument_count, 3);
    assert.equal(report.triggers.length, 2);
    assert.equal(report.ddl_counts.create_triggers, 2);
    assert.equal(report.ddl_counts.create_sequences, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
