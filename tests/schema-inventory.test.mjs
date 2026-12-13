import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

test('extracts structural metadata while excluding sensitive SQL expressions and bodies',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'baran-schema-struct-'));
 const input=path.join(dir,'schema.sql'),output=path.join(dir,'report.json');
 fs.writeFileSync(input,`CREATE TABLE public.orders (
   id uuid DEFAULT gen_random_uuid() NOT NULL,
   player_id text DEFAULT 'private-value',
   supplier_id uuid,
   CONSTRAINT orders_pkey PRIMARY KEY (id),
   CONSTRAINT orders_supplier_fkey FOREIGN KEY (supplier_id) REFERENCES private.suppliers(id)
 );
 CREATE INDEX orders_idx ON public.orders USING btree (id);
 CREATE POLICY orders_policy ON public.orders FOR SELECT USING (secret_policy_expression());
 CREATE FUNCTION public.secret_fn(uuid) RETURNS void AS $$ SELECT 'secret-body'; $$ LANGUAGE sql;
 CREATE SEQUENCE public.member_seq;
 `);
 const r=spawnSync(process.execPath,['scripts/engineering/build-schema-inventory.mjs',input,output],{encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
 const report=JSON.parse(fs.readFileSync(output,'utf8'));
 assert.equal(report.table_count,1);
 assert.deepEqual(report.tables[0].columns.map(c=>c.name),['id','player_id','supplier_id']);
 assert.equal(report.tables[0].columns[0].type,'uuid');
 assert.equal(report.tables[0].columns[0].nullable,false);
 assert.equal(report.tables[0].columns[0].has_default,true);
 assert.equal(report.tables[0].columns[1].has_default,true);
 assert.equal(report.tables[0].constraints.some(c=>c.kind==='foreign_key'&&c.references==='private.suppliers'),true);
 assert.equal(report.indexes.length,1);
 assert.equal(report.policies.length,1);
 assert.equal(report.functions[0].argument_count,1);
 const s=JSON.stringify(report);
 for(const secret of ['private-value','secret-body','secret_policy_expression','gen_random_uuid()']) assert.equal(s.includes(secret),false);
 fs.rmSync(dir,{recursive:true,force:true});
});

test('refuses SQL without recognized table definitions',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'baran-schema-empty-'));
 const input=path.join(dir,'schema.sql'),output=path.join(dir,'report.json');
 fs.writeFileSync(input,'SELECT 1;');
 const r=spawnSync(process.execPath,['scripts/engineering/build-schema-inventory.mjs',input,output],{encoding:'utf8'});
 assert.notEqual(r.status,0);
 assert.equal(fs.existsSync(output),false);
 fs.rmSync(dir,{recursive:true,force:true});
});
