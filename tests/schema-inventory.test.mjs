import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

test('builds a sanitized table and column inventory without defaults or function bodies', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baran-schema-inventory-'));
  const input = path.join(dir, 'schema.sql');
  const output = path.join(dir, 'report.json');
  fs.writeFileSync(input, `CREATE TABLE public.orders (
    id uuid NOT NULL,
    player_id text DEFAULT 'private-value',
    CONSTRAINT orders_pkey PRIMARY KEY (id)
  );
  CREATE FUNCTION public.secret_fn() RETURNS void AS $$ SELECT 'secret-body'; $$ LANGUAGE sql;
  CREATE INDEX orders_idx ON public.orders (id);
  CREATE POLICY orders_policy ON public.orders USING (true);
  `);
  const result = spawnSync(process.execPath, ['scripts/engineering/build-schema-inventory.mjs', input, output], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(fs.readFileSync(output, 'utf8'));
  assert.equal(report.table_count, 1);
  assert.deepEqual(report.tables[0].columns, ['id', 'player_id']);
  assert.equal(report.ddl_counts.create_functions, 1);
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes('private-value'), false);
  assert.equal(serialized.includes('secret-body'), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('refuses dumps without recognized CREATE TABLE definitions', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baran-schema-inventory-empty-'));
  const input = path.join(dir, 'schema.sql');
  const output = path.join(dir, 'report.json');
  fs.writeFileSync(input, 'SELECT 1;');
  const result = spawnSync(process.execPath, ['scripts/engineering/build-schema-inventory.mjs', input, output], { encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.equal(fs.existsSync(output), false);
  fs.rmSync(dir, { recursive: true, force: true });
});
