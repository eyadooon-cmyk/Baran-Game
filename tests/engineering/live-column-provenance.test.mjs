import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('live column provenance separates literal CREATE and ALTER evidence from comments and function strings', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'baran-column-provenance-'));
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const script = path.join(root, 'scripts/engineering/compare-live-schema-columns.mjs');
  const migrations = path.join(temp, 'migrations');
  fs.mkdirSync(migrations, {recursive:true});
  fs.writeFileSync(path.join(migrations, '20260101000000_fixture.sql'), `
    CREATE TABLE public.orders (
      id uuid NOT NULL,
      "player_id" text,
      CONSTRAINT orders_pkey PRIMARY KEY (id)
    );
    ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS supplier_id uuid;
    -- ALTER TABLE public.orders ADD COLUMN fake_comment text;
    CREATE FUNCTION public.example() RETURNS void AS $body$
    BEGIN
      PERFORM 'ALTER TABLE public.orders ADD COLUMN fake_function text';
    END;
    $body$ LANGUAGE plpgsql;
  `);
  const inventory = path.join(temp, 'inventory.json');
  fs.writeFileSync(inventory, JSON.stringify({
    tables:[{schema:'public',name:'orders',columns:[
      {name:'id',type:'uuid',nullable:false,has_default:false,generated:false},
      {name:'player_id',type:'text',nullable:true,has_default:false,generated:false},
      {name:'supplier_id',type:'uuid',nullable:true,has_default:false,generated:false},
      {name:'legacy_code',type:'text',nullable:true,has_default:false,generated:false}
    ]}]
  }));
  const output = path.join(temp,'report.json');
  const run = spawnSync(process.execPath,[script,'--inventory',inventory,'--migrations',migrations,'--out',output],{cwd:temp,encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  const report=JSON.parse(fs.readFileSync(output,'utf8'));
  const columns=report.tables[0].columns;
  assert.equal(columns.find(c=>c.name==='id').classification,'literal_create_table_column');
  assert.equal(columns.find(c=>c.name==='player_id').classification,'literal_create_table_column');
  assert.equal(columns.find(c=>c.name==='supplier_id').classification,'literal_alter_add_column');
  assert.equal(columns.find(c=>c.name==='legacy_code').classification,'no_literal_column_ddl_found');
  assert.equal(report.migration_files_scanned,1);
  assert.match(report.safety,/No database connection/);
  assert.match(report.limitation,/does not prove a pre-ledger origin/);
});
