import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const adminAssistant = await readFile(new URL("../admin-assistant.js", import.meta.url), "utf8");
const homscardAnalysis = await readFile(new URL("../homscard-analysis.js", import.meta.url), "utf8");
const homscardIntelligence = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
const visitorAdmin = await readFile(new URL("../baran-visitor-analytics-admin.js", import.meta.url), "utf8");
const guestSupportAdmin = await readFile(new URL("../baran-guest-support-admin.js", import.meta.url), "utf8");

function scriptAttrs(path) {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return index.match(new RegExp("<script\\b([^>]*)src=[\\\"']" + escaped + "[\\\"'][^>]*>"))?.[1] || "";
}

test("secondary admin modules are deferred in order, not async", () => {
  const paths = [
    "./admin-assistant.js?v=20261130-admin-routing-v1",
    "./homscard-analysis.js?v=20261127-api-package-v2",
    "./baran-visitor-analytics-admin.js?v=20261124-session-dedupe-1",
    "./baran-guest-support-admin.js?v=20261204-guest-ticket-target-v3",
  ];
  for (const path of paths) {
    const attrs = scriptAttrs(path);
    assert.match(attrs, /\bdefer\b/);
    assert.doesNotMatch(attrs, /\basync\b/);
  }
  assert.ok(index.indexOf("homscard-analysis.js") < index.indexOf("homscard-intelligence.js"));
});

test("deferred admin assistant starts after Supabase client setup", () => {
  assert.ok(index.indexOf("admin-assistant.js") < index.indexOf("const SUPABASE_URL="));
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
