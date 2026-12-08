import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../supabase/migrations/20261208173000_repair_admin_notification_permissions.sql", import.meta.url),
  "utf8",
).toLowerCase();

test("notification constraint accepts every kind emitted by database triggers", () => {
  assert.match(migration, /'customer_registered'::text/);
  assert.match(migration, /'order_failed'::text/);
  for (const kind of [
    "deposit_new", "deposit_status", "support_new", "support_update",
    "order_status", "order_new", "admin_monitor", "wallet_transfer",
    "wallet_deposit", "store_announcement",
  ]) {
    assert.match(migration, new RegExp("'" + kind + "'::text"));
  }
});

test("service role receives only the missing delete privilege for notification cleanup", () => {
  assert.match(migration, /grant delete on table public\.baran_notifications to service_role/);
  assert.doesNotMatch(migration, /grant all on table public\.baran_notifications/);
});
