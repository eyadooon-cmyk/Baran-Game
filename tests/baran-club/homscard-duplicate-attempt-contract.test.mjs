import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const candidate = await readFile(new URL("../../supabase/migration-recovery/candidates/20261219190000_homscard_duplicate_attempt_id_contract.sql", import.meta.url), "utf8");

test("duplicate response adds the exact existing attempt id to the seven-argument live-cost overload", () => {
  assert.match(candidate, /baran_create_homscard_selected_order\(uuid,text,integer,text,text,uuid,numeric\)/);
  assert.match(candidate, /'attempt_id',v_attempt_id/);
  assert.match(candidate, /'duplicate',true/);
  assert.match(candidate, /pg_get_functiondef/);
});

test("candidate fails closed unless exactly one expected duplicate response is present", () => {
  assert.match(candidate, /position\(v_old IN v_def\)=0/);
  assert.match(candidate, /length\(v_def\)-length\(replace\(v_def,v_old,''\)\)<>length\(v_old\)/);
  assert.match(candidate, /no function changed/);
});

test("candidate does not change checkout signature, legacy overload, dispatch, or financial state", () => {
  assert.doesNotMatch(candidate, /CREATE OR REPLACE FUNCTION public\.baran_create_homscard_selected_order/);
  assert.doesNotMatch(candidate, /wallet|refund|supplier_order_prepare|order\.php|check\.php/i);
  assert.match(candidate, /'supplier_order_uuid',v_supplier_uuid/);
  assert.match(candidate, /'supplier_sku',v_supplier_sku/);
});
