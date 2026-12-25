import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../../supabase/migration-recovery/candidates/20261225230000_baran_club_admin_member_progress.sql", import.meta.url), "utf8");
const admin = readFileSync(new URL("../../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
const publicEdge = readFileSync(new URL("../../supabase/functions/baran-club-public/index.ts", import.meta.url), "utf8");
const profile = readFileSync(new URL("../../customer-experience-suite.js", import.meta.url), "utf8");
const customer = readFileSync(new URL("../../baran-club-live.js", import.meta.url), "utf8");

test("tiers are based on verified completed SYP purchases in a rolling 365-day window", () => {
  assert.match(migration, /baran_club_verified_purchases/);
  assert.match(migration, /threshold_purchase_syp/);
  assert.match(migration, /baran-club-purchases-v1-2026-12-25/);
  for (const threshold of ["10000","25000","50000","100000"]) assert.match(migration,new RegExp(threshold));
  assert.match(migration, /o\.total_price_syp > 0/);
  assert.match(migration, /f\.supplier_status='completed'/);
  assert.match(migration, /f\.dispatch_state='succeeded'/);
  assert.match(migration, /f\.refund_status='not_required'/);
  assert.match(migration, /w\.transaction_type='order_payment'/);
  assert.match(migration, /i\.status='paid'/);
  assert.match(migration, /i\.currency='SYP'/);
  assert.match(migration, /lower\(r\.transaction_type\) like '%refund%'/);
  assert.match(migration, /f\.refund_status='not_required'/);
  assert.match(migration, /p_as_of - interval '365 days'/);
  assert.match(migration, /paid\.paid_at >= p_as_of - interval '365 days'/);
  assert.match(migration, /paid\.paid_at <= p_as_of/);
  assert.doesNotMatch(migration, /signed_profit_syp|threshold_profit_syp/);
  assert.match(migration, /drop trigger if exists baran_club_record_profit_after_order_completion/i);
});

test("customer membership returns purchase progress without exposing profit", () => {
  assert.match(migration, /create or replace function public\.baran_club_my_membership/);
  assert.match(migration, /'purchase_total_syp'/);
  assert.match(migration, /'remaining_to_next_tier_syp'/);
  assert.match(migration, /'progress_percent'/);
  assert.match(publicEdge, /purchase_total_syp/);
  assert.match(customer, /مشترياتك المكتملة والمدفوعة خلال آخر 365 يوماً/);
  assert.match(customer, /متبقي /);
  assert.match(customer, /10,000 ل\.س/);
  assert.doesNotMatch(customer, /ربحك|أرباحك|صافي الربح|هدية|هدية Silver/);
});

test("optional Silver gift is reserved but cannot be issued or enabled without future approval", () => {
  assert.match(migration, /baran_club_reward_policy/);
  assert.match(migration, /baran-club-silver-first-reach-gift-v1/);
  assert.match(migration, /baran_club_reward_claims/);
  assert.match(migration, /unique \(user_id,reward_key\)/);
  assert.match(migration, /default 'pending_approval'/);
  assert.doesNotMatch(migration, /insert into private\.baran_club_reward_claims/i);
  assert.match(migration, /milestone_tier_code='silver'/);
  assert.match(migration, /enabled boolean not null default false/);
  assert.match(migration, /requires_manual_approval boolean not null default true/);
  assert.match(migration, /approved_at is not null/);
  assert.match(migration, /max_cost_syp is not null/);
  assert.match(migration, /\('baran-club-silver-first-reach-gift-v1',\s*'silver',\s*'gift',\s*false,\s*null,\s*null,\s*true\)/);
  assert.match(migration, /'silver_gift_enabled',false/);
  assert.doesNotMatch(migration, /\('baran-club-silver-first-reach-gift-v1',\s*'silver',\s*'gift',\s*true/);
});

test("admin member progress remains read-only and restricted to verified administrators", () => {
  assert.match(migration, /public\.admin_users[\s\S]*user_id=p_admin_id/i);
  assert.match(migration, /grant execute on function public\.admin_baran_club_member_progress\(uuid,uuid\)[\s\S]*to service_role/i);
  assert.doesNotMatch(migration, /\b(insert into|update|delete from)\s+(public\.(orders|wallet_transactions|admin_finance_entries)|private\.baran_club_(profit_events|qualification_quarantine))/i);
  assert.match(admin, /scope\) === "baran-club-member-progress"/);
  assert.match(admin, /p_admin_id: user\.id/);
  assert.match(profile, /إجمالي المشتريات المؤهلة خلال 365 يوماً/);
  assert.match(profile, /هدية الوصول إلى Silver/);
});
