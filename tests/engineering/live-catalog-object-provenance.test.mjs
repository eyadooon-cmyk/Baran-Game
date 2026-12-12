import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('live catalog provenance scanner requires table-scoped category-specific DDL',()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'baran-live-catalog-'));
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
 const script=path.join(root,'scripts/engineering/scan-live-catalog-object-provenance.mjs');
 const archive=path.join(temp,'ledger');fs.mkdirSync(archive,{recursive:true});
 fs.writeFileSync(path.join(archive,'20260101000000_fixture.sql'),`
  CREATE INDEX orders_user_id_idx ON public.orders(user_id);
  ALTER TABLE public.wallets ADD CONSTRAINT wallets_balance_check CHECK (balance_usd >= 0);
  CREATE POLICY orders_read_own ON public.orders FOR SELECT USING (user_id = auth.uid());
  CREATE TRIGGER orders_audit AFTER INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.audit_row();
  CREATE OR REPLACE FUNCTION public.audit_row() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
  CREATE SEQUENCE public.member_seq;
  -- user_id, orders_read_own, wallets_balance_check and audit_row are merely mentioned here.
  SELECT user_id FROM public.other_table;
 `);
 const snapshot=path.join(temp,'snapshot.json');
 fs.writeFileSync(snapshot,JSON.stringify({captured_at:'2026-01-01',tables:[
  {table:'orders',columns:[{name:'user_id',type:'uuid'},{name:'id',type:'uuid'}],constraints:[],indexes:[{name:'orders_user_id_idx',definition:'CREATE INDEX orders_user_id_idx ON public.orders(user_id)'}],policies:[{name:'orders_read_own',command:'SELECT'}],triggers:[{name:'orders_audit',definition:'CREATE TRIGGER orders_audit AFTER INSERT ON public.orders'}]},
  {table:'wallets',columns:[],constraints:[{name:'wallets_balance_check',definition:'CHECK (balance_usd >= 0)'}],indexes:[],policies:[],triggers:[]}
 ],routines_and_dependencies:{trigger_functions:[{schema:'public',name:'audit_row',returns:'trigger'}],sequences:[{schema:'public',name:'member_seq'}]}}));
 const output=path.join(temp,'out.json');
 const run=spawnSync(process.execPath,[script,'--snapshot',snapshot,'--archive',archive,'--out',output],{cwd:temp,encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const report=JSON.parse(fs.readFileSync(output,'utf8'));
 const get=(category,table,name)=>report.objects.find(x=>x.category===category&&x.table===table&&x.name===name);
 assert.equal(get('index','orders','orders_user_id_idx').explicit_ddl_match_count,1);
 assert.equal(get('column','orders','user_id').explicit_ddl_match_count,0);
 assert.equal(get('column','orders','id').explicit_ddl_match_count,0);
 assert.equal(get('constraint','wallets','wallets_balance_check').explicit_ddl_match_count,1);
 assert.equal(get('constraint','orders','wallets_balance_check'),undefined);
 assert.equal(get('policy','orders','orders_read_own').explicit_ddl_match_count,1);
 assert.equal(get('trigger','orders','orders_audit').explicit_ddl_match_count,1);
 assert.equal(get('function','public','audit_row').explicit_ddl_match_count,1);
 assert.equal(get('sequence','public','member_seq').explicit_ddl_match_count,1);
 assert.match(report.interpretation,/explicit DDL evidence leads/);
 assert.match(report.safety,/No database connection/);
});
