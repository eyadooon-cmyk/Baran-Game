import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const controls = await readFile(new URL("../supabase/migrations/20261201000100_independent_purchase_controls.sql", import.meta.url), "utf8");
const seed = await readFile(new URL("../supabase/migrations/20261201000200_prepare_freefire_fixed_products.sql", import.meta.url), "utf8");
const approvedPrices = await readFile(new URL("../supabase/migrations/20261201000300_approve_freefire_sale_prices.sql", import.meta.url), "utf8");
const ui = await readFile(new URL("../baran-purchase-controls.js", import.meta.url), "utf8");
const launchMigration = await readFile(new URL("../supabase/migrations/20261201000400_homscard_safe_freefire_launch.sql", import.meta.url), "utf8");
const launchFunction = await readFile(new URL("../supabase/functions/baran-purchase-controls/index.ts", import.meta.url), "utf8");
const adminOps = (await readFile(new URL("../admin-operations.js", import.meta.url), "utf8")) + "\n" + (await readFile(new URL("../homscard-admin-workspace.js", import.meta.url), "utf8"));
const adminLoader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");

test("selected HomsCard game products use local approval and game-level controls without SKU allowlists", () => {
  assert.match(gateway, /catalog_group === "homscard_fixed"/);
  assert.match(gateway, /catalog_group === "homscard_variable"/);
  assert.match(gateway, /baran_homscard_selected_purchase_allows/);
  assert.match(gateway, /baran_homscard_selected_purchase_allows/);
  assert.match(gateway, /PURCHASE_CONTROL_BLOCKED/);
  assert.doesNotMatch(gateway, /HOMSCARD_APPROVED_FIXED_SKUS_BY_CODE|HOMSCARD_APPROVED_FREEFIRE_FIXED_SKUS|HOMSCARD_APPROVED_VARIABLE_GAME_SKUS/);
});test("purchase controls are seeded fail-closed and restrict the allowed key set", () => {
  assert.match(controls, /default false/i);
  assert.match(controls, /'game','pubg',false/);
  assert.match(controls, /'game','jawaker',false/);
  assert.match(controls, /'product','94',false/);
  assert.doesNotMatch(controls, /'product','483'/);
  assert.doesNotMatch(controls, /'product','484'/);
});

test("membership migration adds both product controls without opening a closed checkout", async () => {
  const migration = await readFile(new URL("../supabase/migrations/20261202000100_freefire_membership_launch.sql", import.meta.url), "utf8");
  assert.ok(migration.includes("scope_key ~ '^[0-9]{1,10}$'"));
  assert.match(migration, /coalesce\(\(select enabled from private\.baran_purchase_controls where scope='product' and scope_key='94'\),false\)/);
  assert.match(migration, /v_verified_count <> 7/);
  assert.match(migration, /'product','483',true/);
  assert.match(migration, /'product','484',true/);
});

test("Free Fire product skeletons stay inactive, hidden, and have no customer price before approval", () => {
  for (const code of ["FREEFIRE_ROBOT_110","FREEFIRE_ROBOT_210","FREEFIRE_ROBOT_583","FREEFIRE_ROBOT_1188","FREEFIRE_ROBOT_2420"]) {
    assert.ok(seed.includes(code));
  }
  assert.ok(seed.includes("price_usd, price_syp"));
  assert.ok(seed.includes("0,0,false"));
  assert.match(seed, /catalog_visible=false/);
  assert.match(seed, /is_active=false/);
});

test("restored legacy automatic pricing uses the supplier cost plus existing markup and FX formula", () => {
  for (const expected of ["110=$0.99","210=$1.99","583=$4.97","1188=$9.93","2420=$19.86"]) {
    assert.ok(approvedPrices.includes(expected));
  }
  assert.ok(approvedPrices.includes("round(sp.unit_cost * (1 + coalesce(p.markup_percent, ss.product_markup_percent) / 100), 2)"));
  assert.ok(approvedPrices.includes("ss.market_exchange_rate * (1 + ss.fx_buffer_percent / 100) / 100"));
  assert.ok(approvedPrices.includes("is_active = false"));
  assert.ok(approvedPrices.includes("catalog_visible = false"));
  assert.ok(approvedPrices.includes("v_count <> 5"));
});

test("admin control UI calls the protected Edge Function and keeps reasons for audited changes", () => {
  assert.match(ui, /baran-purchase-controls/);
  assert.match(ui, /action:"snapshot"/);
  assert.match(ui, /action:"set"/);
  assert.match(ui, /scope==="product"/);
  assert.match(ui, /إيقاف شراء SKU /);
  assert.match(ui, /تفعيل شراء SKU /);
  assert.match(ui, /window\.prompt\(/);
  assert.match(ui, /scope_key:c\.scope_key/);
});


test("HomsCard launch is fail-closed and requires fresh live profile and balance checks", () => {
  assert.match(launchMigration, /baran_admin_prepare_homscard_integration/);
  assert.match(launchMigration, /baran_admin_set_freefire_launch/);
  assert.match(launchMigration, /last_health_check_at < now\(\)-interval '10 minutes'/);
  assert.match(launchMigration, /last_balance_check_at < now\(\)-interval '10 minutes'/);
  assert.match(launchMigration, /checked_at < now\(\)-interval '10 minutes'/);
  assert.match(launchMigration, /v_verified_count <> 5/);
  assert.match(launchMigration, /product_type'='package'/);
  assert.match(launchMigration, /Player ID/i);
  assert.match(launchMigration, /execution_enabled=true/);
  assert.match(launchMigration, /grant execute on function public\.baran_admin_set_freefire_launch[\s\S]*to service_role/i);
  assert.match(launchMigration, /revoke all on function public\.baran_admin_set_freefire_launch[\s\S]*from public,anon,authenticated/i);
});

test("launch RPC enables all seven audited Free Fire products and explicitly leaves PUBG and Jawaker closed", async () => {
  for (const code of ["FREEFIRE_ROBOT_110","FREEFIRE_ROBOT_210","FREEFIRE_ROBOT_583","FREEFIRE_ROBOT_1188","FREEFIRE_ROBOT_2420"]) {
    assert.ok(launchMigration.includes(code));
  }
  assert.match(launchMigration, /\('game','pubg',false\)/);
  assert.match(launchMigration, /\('game','jawaker',false\)/);
  const membershipMigration = await readFile(new URL("../supabase/migrations/20261202000100_freefire_membership_launch.sql", import.meta.url), "utf8");
  for (const code of ["HOMSCARD_483","HOMSCARD_484"]) assert.ok(membershipMigration.includes(code));
  assert.match(membershipMigration, /v_verified_count <> 7/);
  assert.match(membershipMigration, /'freefire_products',7/);
  assert.match(launchMigration, /variable_checkout_enabled',false/);
  assert.match(launchMigration, /baran_purchase_control_events/);
  assert.match(launchMigration, /admin_audit_log/);
});

test("admin controls API keeps authenticated preparation and independent toggles, but removes the global Free Fire action", () => {
  assert.match(launchFunction, /auth\.getUser\(token\)/);
  assert.match(launchFunction, /admin_users/);
  assert.match(launchFunction, /baran_admin_prepare_homscard_integration/);
  assert.match(launchFunction, /action === "snapshot"/);
  assert.match(launchFunction, /action === "set"/);
  assert.doesNotMatch(launchFunction, /launch_freefire|baran_admin_set_freefire_launch/);
  assert.doesNotMatch(launchFunction, /SERVICE_ROLE_KEY.{0,30}return json|serviceKey.{0,30}json\(/i);
});

test("HomsCard monitor links to independent purchase controls and never claims a Free Fire-only global switch", () => {
  assert.match(adminOps, /تجهيز اتصال القراءة فقط/);
  assert.match(adminOps, /فتح مفاتيح الشراء المستقلة/);
  assert.match(adminOps, /purchase-controls/);
  assert.doesNotMatch(adminOps, /launch_freefire|إيقاف شراء Free Fire|اعتماد تشغيل Free Fire/);
});

test("HomsCard workspace presents accurate monitoring copy and one approved-products audit button", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const adminLoader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
  const adminOps = (await readFile(new URL("../admin-operations.js", import.meta.url), "utf8")) + "\n" + (await readFile(new URL("../homscard-admin-workspace.js", import.meta.url), "utf8"));
  assert.match(html, /id="opsHomsLaunchControls"/);
  assert.match(html, /id="opsHomsLaunchActions"/);
  assert.match(html, /id="opsHomsLaunchMessage"/);
  assert.match(html, /لا تنشئ طلبات ولا تخصم رصيداً/);
  assert.match(html, /مفاتيح الشراء لكل فئة ومنتج تُدار بشكل مستقل/);
  assert.doesNotMatch(html, /opsHomsAgreedPageAuditTopButton|opsHomsAgreedPageAuditTopStatus/);
  assert.match(adminLoader, /admin-operations\.js\?v=20261217-audit-pagination-v1/);
  assert.match(adminLoader, /homscard-admin-workspace\.js\?v=20261212-homscard-db-snapshot-v1/);
  assert.match(adminOps, /function renderOpsHomsAdminActions\(configs,suppliers\)/);
  assert.match(adminOps, /renderOpsHomsAdminActions\(configs,suppliers\)/);
  assert.match(adminOps, /فتح مفاتيح الشراء المستقلة/);
  assert.match(adminOps, /purchase-controls/);
});

test("Free Fire product skeletons stay inactive, hidden, and have no customer price before approval", () => {
  for (const code of ["FREEFIRE_ROBOT_110","FREEFIRE_ROBOT_210","FREEFIRE_ROBOT_583","FREEFIRE_ROBOT_1188","FREEFIRE_ROBOT_2420"]) {
    assert.ok(seed.includes(code));
  }
  assert.ok(seed.includes("price_usd, price_syp"));
  assert.ok(seed.includes("0,0,false"));
  assert.match(seed, /catalog_visible=false/);
  assert.match(seed, /is_active=false/);
});

test("restored legacy automatic pricing uses the supplier cost plus existing markup and FX formula", () => {
  for (const expected of ["110=$0.99","210=$1.99","583=$4.97","1188=$9.93","2420=$19.86"]) {
    assert.ok(approvedPrices.includes(expected));
  }
  assert.ok(approvedPrices.includes("round(sp.unit_cost * (1 + coalesce(p.markup_percent, ss.product_markup_percent) / 100), 2)"));
  assert.ok(approvedPrices.includes("ss.market_exchange_rate * (1 + ss.fx_buffer_percent / 100) / 100"));
  assert.ok(approvedPrices.includes("is_active = false"));
  assert.ok(approvedPrices.includes("catalog_visible = false"));
  assert.ok(approvedPrices.includes("v_count <> 5"));
});

test("admin control UI calls the protected Edge Function and asks for a reason", () => {
  assert.match(ui, /baran-purchase-controls/);
  assert.match(ui, /action:"snapshot"/);
  assert.match(ui, /action:"set"/);
  assert.match(ui, /prompt\(/);
});


test("HomsCard launch is fail-closed and requires fresh live profile and balance checks", () => {
  assert.match(launchMigration, /baran_admin_prepare_homscard_integration/);
  assert.match(launchMigration, /baran_admin_set_freefire_launch/);
  assert.match(launchMigration, /last_health_check_at < now\(\)-interval '10 minutes'/);
  assert.match(launchMigration, /last_balance_check_at < now\(\)-interval '10 minutes'/);
  assert.match(launchMigration, /checked_at < now\(\)-interval '10 minutes'/);
  assert.match(launchMigration, /v_verified_count <> 5/);
  assert.match(launchMigration, /product_type'='package'/);
  assert.match(launchMigration, /Player ID/i);
  assert.match(launchMigration, /execution_enabled=true/);
  assert.match(launchMigration, /grant execute on function public\.baran_admin_set_freefire_launch[\s\S]*to service_role/i);
  assert.match(launchMigration, /revoke all on function public\.baran_admin_set_freefire_launch[\s\S]*from public,anon,authenticated/i);
});

test("launch RPC enables all seven audited Free Fire products and explicitly leaves PUBG and Jawaker closed", async () => {
  for (const code of ["FREEFIRE_ROBOT_110","FREEFIRE_ROBOT_210","FREEFIRE_ROBOT_583","FREEFIRE_ROBOT_1188","FREEFIRE_ROBOT_2420"]) {
    assert.ok(launchMigration.includes(code));
  }
  assert.match(launchMigration, /\('game','pubg',false\)/);
  assert.match(launchMigration, /\('game','jawaker',false\)/);
  const membershipMigration = await readFile(new URL("../supabase/migrations/20261202000100_freefire_membership_launch.sql", import.meta.url), "utf8");
  for (const code of ["HOMSCARD_483","HOMSCARD_484"]) assert.ok(membershipMigration.includes(code));
  assert.match(membershipMigration, /v_verified_count <> 7/);
  assert.match(membershipMigration, /'freefire_products',7/);
  assert.match(launchMigration, /variable_checkout_enabled',false/);
  assert.match(launchMigration, /baran_purchase_control_events/);
  assert.match(launchMigration, /admin_audit_log/);
});

test("HomsCard admin status is sourced from the database and warns when the balance snapshot is stale", () => {
  assert.match(adminOps, /lastBalanceAt=Date\.parse\(config\.last_balance_check_at/);
  assert.match(adminOps, /Date\.now\(\)-lastBalanceAt<=10\*60\*1000/);
  assert.match(adminOps, /الرصيد قديم؛ الشحن الآلي موقوف حتى فحص جديد/);
  assert.match(adminOps, /balanceLow/);
  assert.match(adminOps, /الرصيد تحت حد التنبيه، لكن الطلب لا يُمنع إذا كان الرصيد كافياً لتكلفته/);
  assert.match(adminOps, /homscardBalanceValue/);
  assert.match(adminOps, /homscardProfileCheckedAt/);
});

test("HomsCard global execution is a separate authenticated admin control", async () => {
  const edge = await readFile(new URL("../supabase/functions/baran-purchase-controls/index.ts", import.meta.url), "utf8");
  const candidate = await readFile(new URL("../supabase/migration-proposals/20261221_homscard_scoped_controls_and_lock_order_bundle.sql", import.meta.url), "utf8");

  assert.match(ui, /تنفيذ HomsCard العام/);
  assert.match(ui, /action:"execution_snapshot"/);
  assert.match(ui, /action:"set_execution"/);
  assert.match(ui, /مفتاح التنفيذ الفني لكل منتجات HomsCard/);
  assert.match(ui, /executionButton\.disabled=true/);
  assert.match(ui, /data\?\.success===true&&data\?\.available===true&&typeof data\?\.integration_enabled==="boolean"&&typeof data\?\.execution_enabled==="boolean"/);
  assert.match(ui, /executionStateKnown=false/);
  assert.match(ui, /if\(!executionStateKnown\)return/);
  assert.match(ui, /حالة تنفيذ HomsCard غير متاحة؛ الزر مقفول حتى نجاح القراءة/);
  assert.match(edge, /auth\.getUser\(token\)/);
  assert.match(edge, /admin_users/);
  assert.match(edge, /action === "execution_snapshot"/);
  assert.match(edge, /action === "set_execution"/);
  assert.match(edge, /baran_admin_homscard_execution_snapshot/);
  assert.match(edge, /baran_admin_set_homscard_execution/);
  assert.match(candidate, /REVOKE ALL ON FUNCTION public\.baran_admin_set_homscard_execution[\s\S]*FROM PUBLIC,anon,authenticated/);
  assert.match(candidate, /GRANT EXECUTE ON FUNCTION public\.baran_admin_set_homscard_execution[\s\S]*TO service_role/);
  assert.match(candidate, /-- Do not disable global HomsCard execution when stopping Free Fire\./);
});
