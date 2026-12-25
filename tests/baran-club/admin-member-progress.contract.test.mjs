import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../supabase/migration-recovery/candidates/20261225230000_baran_club_admin_member_progress.sql", import.meta.url), "utf8");
const admin = readFileSync(new URL("../../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
const profile = readFileSync(new URL("../../customer-experience-suite.js", import.meta.url), "utf8");

test("member progress RPC is read-only and restricted to verified administrators", () => {
  assert.match(migration, /security definer/i);
  assert.match(migration, /public\.admin_users[\s\S]*user_id\s*=\s*p_admin_id/i);
  assert.match(migration, /private\.baran_club_profit_events/i);
  assert.match(migration, /public\.admin_finance_entries/i);
  assert.match(migration, /usd_sale_rows/i);
  assert.match(migration, /case when p\.category='telecom' then 8 else 2 end/i);
  assert.match(migration, /historical_profit_verified/i);
  assert.match(migration, /completed_before_club_activation/i);
  assert.match(migration, /completed_order_not_yet_posted_or_reviewed/i);
  assert.match(migration, /grant execute on function public\.admin_baran_club_member_progress\(uuid,uuid\)[\s\S]*to service_role/i);
  assert.doesNotMatch(migration, /\b(insert into|update|delete from)\s+(public\.(orders|wallet_transactions|admin_finance_entries)|private\.baran_club_(profit_events|qualification_quarantine))/i);
});

test("admin edge route validates target user and invokes the protected progress RPC", () => {
  assert.match(admin, /scope\) === "baran-club-member-progress"/);
  assert.match(admin, /targetUserId/);
  assert.match(admin, /admin_baran_club_member_progress/);
  assert.match(admin, /p_admin_id: user\.id/);
});

test("customer profile shows internal-only tier progress and historical exclusions", () => {
  assert.match(profile, /تقدم BARAN CLUB — عرض إداري/);
  assert.match(profile, /الربح المؤهل خلال 365 يوماً/);
  assert.match(profile, /الربح التاريخي الموثق/);
  assert.match(profile, /طلبات قبل إطلاق النادي/);
  assert.match(profile, /scope","baran-club-member-progress"/);
  assert.match(profile, /طلبات مكتملة بانتظار التسجيل/);
});
