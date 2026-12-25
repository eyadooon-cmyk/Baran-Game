import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../supabase/migration-recovery/candidates/20261225210000_baran_club_points_separate_future_approval.sql", import.meta.url), "utf8");

test("points remain off unless a separately audited admin approval exists", () => {
  assert.match(migration, /add column if not exists points_activation_approved_at timestamptz/i);
  assert.match(migration, /add column if not exists points_activation_approved_by uuid references auth\.users\(id\)/i);
  assert.match(migration, /drop constraint if exists baran_club_points_disabled_phase1/i);
  assert.match(migration, /points_enabled = false[\s\S]*points_activation_approved_at is not null[\s\S]*points_activation_approved_by is not null/i);
  assert.match(migration, /administrator_required/);
  assert.match(migration, /disable_points_before_revoking_approval/);
  assert.match(migration, /baran_club_points_approval_updated/);
  assert.match(migration, /grant execute on function public\.admin_set_baran_club_points_approval\(uuid, boolean\)[\s\S]*to service_role/i);
  assert.doesNotMatch(migration, /set points_enabled\s*=\s*true/i);
  assert.doesNotMatch(migration, /insert into private\.baran_club_profit_events/i);
  assert.doesNotMatch(migration, /update public\.orders|update public\.wallet_transactions|update public\.admin_finance_entries/i);
});
