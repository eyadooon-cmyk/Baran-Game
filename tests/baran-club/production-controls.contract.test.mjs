import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const html = read("../../index.html");
const customerUi = read("../../baran-club-live.js");
const customerPreview = read("../../prototypes/baran-club/index.html");
const adminUi = read("../../baran-club-admin-controls.js");
const adminApi = read("../../supabase/functions/baran-admin/index.ts");
const publicApi = read("../../supabase/functions/baran-club-public/index.ts");
const migration = read("../../prototypes/baran-club/sql/production-controls-proposal.sql");
const lazyAdmin = read("../../baran-admin-lazy-tools.js");

test("club control record is private, starts paused, and enforces points under club", () => {
  assert.match(migration, /club_enabled boolean not null default false/);
  assert.match(migration, /points_enabled boolean not null default false/);
  assert.match(migration, /activated_at timestamptz/);
  assert.match(migration, /activated_by uuid/);
  assert.match(migration, /when p_club_enabled and v_before\.activated_at is null then now\(\)/);
  assert.match(migration, /else v_before\.activated_at/);
  assert.match(migration, /else v_before\.activated_by/);
  assert.match(migration, /club_activation_is_immutable/);
  assert.match(migration, /club_activation_actor_required/);
  assert.match(migration, /before update on public\.baran_club_controls/i);
  assert.match(migration, /check \(points_enabled = false or club_enabled = true\)/);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on table public\.baran_club_controls\s+from public, anon, authenticated, service_role/i);
  assert.match(migration, /grant select, update on table public\.baran_club_controls to service_role/);
  assert.ok(migration.indexOf("revoke all on table public.baran_club_controls") < migration.indexOf("grant select, update on table public.baran_club_controls"));
  assert.doesNotMatch(migration, /grant select, insert, update on table public\.baran_club_controls/);
  assert.doesNotMatch(migration, /create policy/i);
  assert.match(migration, /security invoker/i);
  assert.doesNotMatch(migration, /security definer/i);
  assert.match(migration, /grant execute on function public\.admin_set_baran_club_controls[\s\S]*to service_role/i);
  assert.match(migration, /baran_club_controls_updated/);
  assert.match(migration, /'before'/);
  assert.match(migration, /'after'/);
});

test("admin control endpoint authenticates the session and administrator before exposing or changing flags", () => {
  const auth = adminApi.indexOf("userClient.auth.getUser(token)");
  const adminCheck = adminApi.indexOf('admin.rpc("admin_is_user"');
  const getControls = adminApi.indexOf('searchParams.get("scope") === "baran-club-controls"');
  const postControls = adminApi.indexOf('body.action === "baran_club_controls_update"');
  assert.ok(auth >= 0 && auth < adminCheck);
  assert.ok(adminCheck < getControls);
  assert.ok(adminCheck < postControls);
  assert.match(adminApi, /typeof body\.club_enabled !== "boolean"/);
  assert.match(adminApi, /typeof body\.points_enabled !== "boolean"/);
  assert.match(adminApi, /admin\.rpc\("admin_set_baran_club_controls"/);
  assert.match(adminApi, /select\("id,club_enabled,points_enabled,activated_at,updated_by,updated_at"\)/);
  assert.match(adminApi, /p_admin_id: user\.id/);
});

test("customer status endpoint returns only the two flags after Supabase Auth verification", () => {
  assert.match(publicApi, /"Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type"/);
  assert.match(publicApi, /if \(req\.method === "OPTIONS"\)/);
  const auth = publicApi.indexOf("userClient.auth.getUser(token)");
  const readFlags = publicApi.indexOf('select("club_enabled,points_enabled")');
  assert.ok(auth >= 0 && readFlags > auth);
  assert.match(publicApi, /club_enabled: data\.club_enabled === true/);
  assert.match(publicApi, /points_enabled: data\.club_enabled === true && data\.points_enabled === true/);
  assert.doesNotMatch(publicApi, /\.insert\(|\.update\(|\.delete\(|\.rpc\(/);
  assert.doesNotMatch(publicApi, /SUPABASE_SERVICE_ROLE_KEY.{0,80}return|service_role.{0,80}respond/i);
});

test("customer UI fails closed when club is paused or control lookup fails", () => {
  assert.match(html, /loadBaranClubCustomerState/);
  assert.match(customerUi, /functions\.invoke\("baran-club-public"/);
  assert.match(customerUi, /window\.baranSupabaseClient \|\| window\.sb/);
  assert.match(customerUi, /if \(!clubFlags\.club_enabled\)/);
  assert.match(customerUi, /معاينة تعريفية — النادي لم يُطلق بعد/);
  assert.match(customerUi, /homeView\.prepend\(notice\)/);
  assert.match(customerUi, /النقاط غير مفعّلة حالياً/);
  assert.match(customerUi, /السجل غير متاح قبل إطلاق النادي/);
  assert.doesNotMatch(customerUi, /النادي متوقف حالياً/);
  assert.match(customerUi, /if \(!clubFlags\.points_enabled\)/);
  assert.match(customerUi, /تعذر التحقق من حالة النادي/);
  assert.doesNotMatch(customerUi, /localStorage|redeem_loyalty_coupon|get_my_loyalty/);
  assert.doesNotMatch(customerUi, /10,000|25,000|50,000|100,000|صافي الربح|تكلفة المورد|هامش الربح/);
  assert.match(customerUi, /تختلف متطلبات الانتقال بين المستويات/);
  assert.doesNotMatch(customerPreview, /10,000|25,000|50,000|100,000|صافي الربح|تكلفة المورد|هامش الربح/);
  assert.doesNotMatch(customerUi, /الربح المحقق هو الأساس/);
  assert.doesNotMatch(customerPreview, /2,350|\\+120|\\+80|POINTS OVERVIEW|POINTS ACTIVITY|رصيد النقاط/);
  assert.match(customerPreview, /المرحلة الأولى مخصصة لمستويات العضوية والتقدير فقط/);
  assert.ok(customerUi.includes('حالة النادي</small><b>معاينة قبل الإطلاق</b>'));
  assert.match(customerUi, /ستظهر عضويتك الشخصية بعد إطلاق النادي/);
  assert.match(customerUi, /بيانات العضوية الشخصية بعد الإطلاق/);
  assert.ok(!customerUi.includes('حالة الربط</small><b>قيد الاستكمال</b>'));
  assert.doesNotMatch(customerUi, /مصدر بيانات التقدم الآمن لم يُربط بعد/);
});

test("admin controls are server-backed, explicit, and never award or redeem points", () => {
  assert.match(html, /class="admin-club-preview-entry" data-open-customer-club-preview/);
  assert.match(html, /شاهد واجهة النادي كما يراها الزبون — دون تشغيل النادي أو النقاط/);
  assert.match(html, /معاينة كزبون/);
  assert.match(html, /id="rewards"[\s\S]*id="baranClubPage"/);
  assert.match(adminUi, /data-open-customer-club-preview/);
  assert.match(adminUi, /window\.showSection\("rewards", null\)/);
  assert.doesNotMatch(html, /class="admin-club-preview-entry"[^>]*\sonclick=/);
  assert.match(html, /data-admin-panel="baran-club"/);
  assert.match(html, /data-open-admin-panel="baran-club"/);
  assert.match(html, /data-admin-panel="baran-club"/);
  assert.match(lazyAdmin, /id==="baran-club"\?"baran-club-controls"/);
  assert.match(adminUi, /callAdminApi\("GET", null, "baran-club-controls"\)/);
  assert.match(adminUi, /action: "baran_club_controls_update"/);
  assert.match(adminUi, /window\.confirm\(/);
  assert.match(adminUi, /controls\.activated_at/);
  assert.match(adminUi, /تاريخ الإطلاق المسجل/);
  assert.doesNotMatch(adminUi, /award|redeem|coupon|wallet|checkout/i);
});
