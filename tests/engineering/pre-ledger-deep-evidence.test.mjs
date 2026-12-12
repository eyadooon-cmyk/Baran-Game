import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('deep evidence scanner finds dynamic SQL and rename clues without executing SQL', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'baran-deep-ledger-'));
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const script = path.join(root, 'scripts/engineering/scan-pre-ledger-deep-evidence.mjs');
  const archive = path.join(temp, 'supabase/migration-recovery/production-ledger');
  fs.mkdirSync(archive, {recursive:true});
  fs.writeFileSync(path.join(archive, '20260101000000_fixture.sql'), `
    CREATE FUNCTION public.make_legacy() RETURNS void AS $body$
    BEGIN
      EXECUTE 'CREATE TABLE public.orders (id uuid)';
    END;
    $body$ LANGUAGE plpgsql;
    ALTER TABLE public.old_wallets RENAME TO wallets;
    INSERT INTO public.profiles(id) VALUES ('00000000-0000-0000-0000-000000000001');
  `);
  const output = path.join(temp, 'deep.json');
  const run = spawnSync(process.execPath, [script, '--out', output], {
    cwd: temp, encoding:'utf8'
  });
  assert.equal(run.status, 0, run.stderr);
  const report = JSON.parse(fs.readFileSync(output, 'utf8'));
  const orders = report.tables.find(row => row.table === 'orders');
  const wallets = report.tables.find(row => row.table === 'wallets');
  const profiles = report.tables.find(row => row.table === 'profiles');
  assert.ok(orders.evidence.some(hit => hit.kind === 'dynamic_sql_context'));
  assert.ok(wallets.evidence.some(hit => hit.kind === 'rename_destination'));
  assert.ok(profiles.evidence.some(hit => hit.kind === 'table_dependency_context'));
  assert.equal(report.migration_files_scanned, 1);
  assert.equal(report.targets_scanned, 9);
  assert.match(report.safety, /No database connection/);
});
