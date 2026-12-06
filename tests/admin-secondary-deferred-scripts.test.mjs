import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
const adminAssistant = await readFile(new URL("../admin-assistant.js", import.meta.url), "utf8");
const homscardAnalysis = await readFile(new URL("../homscard-analysis.js", import.meta.url), "utf8");
const homscardIntelligence = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
const visitorAdmin = await readFile(new URL("../baran-visitor-analytics-admin.js", import.meta.url), "utf8");
const guestSupportAdmin = await readFile(new URL("../baran-guest-support-admin.js", import.meta.url), "utf8");

function scriptAttrs(path) {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return index.match(new RegExp("<script\\b([^>]*)src=[\\\"']" + escaped + "[\\\"'][^>]*>"))?.[1] || "";
}

test("secondary admin modules load sequentially only after authorization", () => {
  const paths = [
    "./homscard-analysis.js?v=20261127-api-package-v2",
    "./homscard-intelligence.js?v=20261202-smart-controls-v3",
    "./admin-assistant.js?v=20261130-admin-routing-v1",
    "./baran-visitor-analytics-admin.js?v=20261124-session-dedupe-1",
    "./baran-guest-support-admin.js?v=20261204-guest-ticket-target-v3",
  ];
  for (const path of paths) {
    assert.ok(loader.includes(path), "Missing gated admin module: "+path);
    assert.ok(!index.includes(path));
  }
  for (let i=1;i<paths.length;i++) {
    assert.ok(loader.indexOf(paths[i-1]) < loader.indexOf(paths[i]));
  }
  assert.ok(loader.includes("await appendScript(src)"));
  assert.ok(loader.includes("window.baranAdminModuleAuthorization!==true"));
});

test("gated admin assistant starts after Supabase client setup and server authorization", () => {
  const bootstrapStart=index.indexOf("const SUPABASE_URL=");
  const mainStart=index.lastIndexOf("<script>",bootstrapStart);
  const mainEnd=index.indexOf("</script>",mainStart);
  const mainScript=index.slice(mainStart,mainEnd);
  assert.ok(mainScript.indexOf("window.baranSupabaseClient = sb;") < mainScript.indexOf("window.baranAdminModuleAuthorization=true"));
  assert.ok(mainScript.indexOf("await callAdminApi(\"POST\",{action:\"admin_check\"})") < mainScript.indexOf("window.baranAdminModuleAuthorization=true"));
  assert.ok(loader.indexOf("admin-assistant.js") >= 0);
  assert.match(adminAssistant, /if \(!window\.baranSupabaseClient\) return/);
  assert.match(adminAssistant, /document\.addEventListener\("DOMContentLoaded", initializeAdminEnhancements/);
  assert.match(adminAssistant, /window\.initializeBaranAdminEnhancements = initializeAdminEnhancements/);
});

test("deferred HomsCard analysis remains available before intelligence initializes", () => {
  assert.match(homscardAnalysis, /root\.BaranHomsCardAuditEngine=Object\.freeze/);
  assert.match(homscardIntelligence, /const auditEngine=window\.BaranHomsCardAuditEngine/);
});

test("deferred visitor analytics and guest-support admin expose their existing lazy actions", () => {
  assert.match(visitorAdmin, /window\.loadBaranVisitorAnalytics=async function/);
  assert.match(guestSupportAdmin, /document\.addEventListener\("DOMContentLoaded",init/);
  assert.match(guestSupportAdmin, /window\.loadBaranGuestSupportAdmin=load/);
});
