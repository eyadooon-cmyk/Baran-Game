import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('live catalog provenance scanner indexes exact-name leads without claiming creation',()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'baran-live-catalog-'));
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
 const script=path.join(root,'scripts/engineering/scan-live-catalog-object-provenance.mjs');
 const archive=path.join(temp,'ledger');fs.mkdirSync(archive,{recursive:true});
 fs.writeFileSync(path.join(archive,'20260101000000_fixture.sql'),`
  CREATE INDEX orders_user_id_idx ON public.orders(user_id);
  ALTER TABLE public.wallets ADD CONSTRAINT wallets_balance_check CHECK (balance_usd >= 0);
  -- historical note about profiles
 `);
 const snapshot=path.join(temp,'snapshot.json');
 fs.writeFileSync(snapshot,JSON.stringify({captured_at:'2026-01-01',tables:[{table:'orders',columns:[{name:'user_id',type:'uuid'}],constraints:[],indexes:['CREATE INDEX orders_user_id_idx ON public.orders(user_id)'],policies:[],triggers:[]}],routines_and_dependencies:{trigger_functions:[],sequences:[]}}));
 const output=path.join(temp,'out.json');
 const run=spawnSync(process.execPath,[script,'--snapshot',snapshot,'--archive',archive,'--out',output],{cwd:temp,encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const report=JSON.parse(fs.readFileSync(output,'utf8'));
 assert.equal(report.migration_files_scanned,1);
 assert.ok(report.objects.find(x=>x.category==='index'&&x.name==='orders_user_id_idx').match_count>0);
 assert.match(report.interpretation,/search leads only/);
 assert.match(report.safety,/No database connection/);
});
