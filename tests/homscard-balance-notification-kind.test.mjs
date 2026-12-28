import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migration-recovery/candidates/20261228121500_fix_homscard_balance_notification_kind.sql", import.meta.url),
  "utf8"
);

test("HomsCard balance-increase notification uses an existing allowed kind", () => {
  const allowedKinds = [
    "deposit_new", "deposit_status", "support_new", "support_update",
    "order_status", "order_new", "admin_monitor", "wallet_transfer",
    "wallet_deposit", "store_announcement", "customer_registered", "order_failed"
  ];
  const insertedKinds = [...migration.matchAll(/select a\.user_id,'admin','([^']+)'/g)].map(match => match[1]);
  assert.ok(insertedKinds.length > 0);
  for (const kind of insertedKinds) assert.ok(allowedKinds.includes(kind), `unexpected notification kind: ${kind}`);
  assert.match(migration, /'admin_monitor','تمت زيادة رصيد المورد'/);
  assert.doesNotMatch(migration, /supplier_balance_increased/);
});

test("balance snapshot, health, and supplier order paths remain isolated", () => {
  assert.match(migration, /insert into private\.baran_supplier_balance_snapshots/);
  assert.match(migration, /last_balance_check_at=now\(\)/);
  assert.doesNotMatch(migration, /baran_supplier_record_health_check|order\.php|baran_supplier_prepare_order|update public\.orders|update public\.wallets/i);
});
