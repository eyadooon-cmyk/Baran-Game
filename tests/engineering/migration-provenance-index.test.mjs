import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('provenance indexer finds CREATE TABLE and ALTER TABLE evidence', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'baran-ledger-'));
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const script = path.join(root, 'scripts/engineering/build-migration-provenance.mjs');
  const archive = path.join(temp, 'supabase/migration-recovery/production-ledger');
  fs.mkdirSync(archive, {recursive:true});
  fs.writeFileSync(path.join(archive, '20260101000000_fixture.sql'), `
    CREATE TABLE public.created_table (id uuid);
    ALTER TABLE public.altered_table ADD COLUMN note text;
    CREATE INDEX idx_altered ON public.altered_table (note);\n    SELECT * FROM public.orders;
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
  assert.equal(altered.classification, 'altered_but_create_not_found');\n  assert.equal(report.tables.find(row => row.table === 'orders').classification, 'mentioned_only_no_create_or_alter');\n  assert.equal(report.tables.find(row => row.table === 'profiles').classification, 'no_ledger_mention');
  assert.equal(report.migration_files_scanned, 1);
});
