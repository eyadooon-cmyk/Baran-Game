import test from "node:test";
import "./staging-supabase-isolation.test.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const admin = readFileSync(new URL("./e2e/admin-mobile-smoke.spec.mjs", import.meta.url), "utf8");
const staging = readFileSync(new URL("./e2e/staging-runtime-smoke.spec.mjs", import.meta.url), "utf8");
const workflow = readFileSync(new URL("../.github/workflows/admin-mobile-smoke.yml", import.meta.url), "utf8");
const notifications = readFileSync(new URL("../notification-enhancements.js", import.meta.url), "utf8");

test("admin smoke fails closed unless the preview is isolated from production", () => {
  assert.match(admin, /productionOrigin\s*=\s*"https:\/\/baran-game\.pages\.dev"/);
  assert.match(admin, /stagingOrigin/);
  assert.match(admin, /origin.*not\.toBe\(productionOrigin\)/s);
  assert.match(admin, /environment:\s*"staging"/);
  assert.match(admin, /supabaseProjectRef:\s*stagingProject/);
  assert.match(admin, /productionSupabaseRequests[\s\S]*?toEqual\(\[\]\)/);
  assert.match(admin, /productionBlockedRequests[\s\S]*?toEqual\(\[\]\)/);
});

test("Turnstile verification is proven by a response token, not iframe presence", () => {
  assert.match(staging, /function turnstileFrames\(page, siteKey\)/);
  assert.match(staging, /page\.frames\(\)/);
  assert.doesNotMatch(staging, /iframe\[src\*=["']challenges\.cloudflare\.com/);
  assert.match(admin, /function turnstileFrames\(page\)/);
  assert.match(admin, /cf-turnstile-response/);
  assert.match(admin, /TURNSTILE_TOKEN_NOT_READY/);
  assert.ok(admin.indexOf("TURNSTILE_TOKEN_NOT_READY") < admin.indexOf('page.locator("#loginButton").click()'));
});

test("admin panels are inspected only after authenticated admin state is proven", () => {
  const authorized = admin.indexOf('checkpoint("admin-authorized")');
  const customer = admin.indexOf('window.showAdminPanel("users")');
  const homscard = admin.indexOf('window.showAdminPanel("homscard")');
  assert.ok(authorized > 0 && customer > authorized && homscard > customer);
  assert.match(admin, /adminVisible && appVisible/);
  assert.match(admin, /SECURITY_GATE_BLOCKED/);
  assert.match(admin, /AUTHENTICATION_REJECTED/);
});

test("workflow gates admin credentials behind staging verification and preserves evidence", () => {
  const stagingRun = workflow.indexOf("Run isolated staging runtime smoke");
  const stopOnStagingFailure = workflow.indexOf("Stop before admin test when staging isolation fails");
  const adminRun = workflow.indexOf("Run real mobile admin smoke");
  assert.ok(stagingRun >= 0 && stopOnStagingFailure > stagingRun && adminRun > stopOnStagingFailure);
  assert.match(workflow, /continue-on-error:\s*true/);
  assert.match(workflow, /retention-days:\s*14/);
  assert.match(workflow, /Fail workflow when admin browser test fails/);
  assert.match(workflow, /cancel-in-progress:\s*true/);
  const jobEnv = workflow.match(/admin-mobile:[\s\S]*?    env:([\s\S]*?)    steps:/)?.[1] || "";
  assert.doesNotMatch(jobEnv, /BARAN_ADMIN_SMOKE_(?:EMAIL|PASSWORD)/);
  assert.match(workflow, /Validate protected PR admin preview and test credentials[\s\S]*?env:[\s\S]*?BARAN_ADMIN_SMOKE_EMAIL:[\s\S]*?BARAN_ADMIN_SMOKE_PASSWORD:/);
  assert.match(workflow, /Run real mobile admin smoke[\s\S]*?env:[\s\S]*?BARAN_ADMIN_SMOKE_EMAIL:[\s\S]*?BARAN_ADMIN_SMOKE_PASSWORD:/);
});


test("notification bootstrap safely tolerates an unavailable Supabase client", () => {
  assert.match(notifications, /typeof sb !== "undefined" && sb\?\.auth\?\.onAuthStateChange/);
});
