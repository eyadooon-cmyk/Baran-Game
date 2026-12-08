import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261208111810_retire_owner_usd_sale_deposit_path.sql", import.meta.url),
  "utf8",
);
const functionSql = migration.split("alter table public.deposit_requests")[0];

test("deposit review keeps customer and owner funding only", () => {
  assert.doesNotMatch(functionSql, /owner_usd_sale|owner_exchange_rate|recipient_id|owner_debit_syp/);
  assert.match(functionSql, /request_source='customer'/);
  assert.match(functionSql, /balance_usd=balance_usd\+v_request\.amount/);
  assert.match(functionSql, /balance_syp=balance_syp\+v_request\.amount/);
  assert.match(migration, /request_source = any \(array\['customer'::text, 'owner_wallet'::text\]\)/);
  assert.match(migration, /drop column recipient_id/);
  assert.match(migration, /drop column owner_exchange_rate/);
});
