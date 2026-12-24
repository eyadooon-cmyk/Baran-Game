import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('provenance indexer separates literal DDL from quoted/dynamic SQL and covers current tables', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'baran-ledger-'));
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const script = path.join(root, 'scripts/engineering/build-migration-provenance.mjs');
  const archive = path.join(temp, 'supabase/migration-recovery/production-ledger');
  fs.mkdirSync(archive, {recursive:true});
  fs.writeFileSync(path.join(archive, '20260101000000_fixture.sql'), `
    CREATE TABLE public.created_table (id uuid);
    ALTER TABLE public.altered_table ADD COLUMN note text;
    CREATE INDEX idx_altered ON public.altered_table (note);
    SELECT * FROM public.orders;
    -- CREATE TABLE public.comment_false_positive (id int);
    SELECT 'CREATE TABLE public.string_false_positive (id int)';
    CREATE FUNCTION public.dynamic_fixture() RETURNS void AS $body$
    BEGIN
      EXECUTE 'CREATE TABLE public.dynamic_false_positive (id int)';
    END;
    $body$ LANGUAGE plpgsql;
  `);
  const output = path.join(temp, 'provenance.json');
  const run = spawnSync(process.execPath, [script, '--out', output], {
    cwd: temp, encoding:'utf8'
  });
  assert.equal(run.status, 0, run.stderr);
  const report = JSON.parse(fs.readFileSync(output, 'utf8'));
  const created = report.tables.find(row => row.table === 'created_table');
  const altered = report.tables.find(row => row.table === 'altered_table');
  assert.equal(created.classification, 'explicit_create_in_ledger');
  assert.equal(altered.classification, 'altered_but_create_not_found');
  assert.equal(report.tables.find(row => row.table === 'orders').classification, 'mentioned_only_no_create_or_alter');
  assert.equal(report.tables.find(row => row.table === 'profiles').classification, 'no_ledger_mention');
  assert.equal(report.tables.some(row => /false_positive/.test(row.table)), false);
  assert.equal(report.migration_files_scanned, 1);
  assert.equal(report.current_live_public_tables_expected, 75);
  assert.equal(report.current_live_public_tables_indexed, 75);
  assert.equal(report.tables.find(row => row.table === 'orders').is_current_live_table, true);
});
