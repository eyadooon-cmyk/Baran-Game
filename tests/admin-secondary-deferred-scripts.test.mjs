import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
const adminAssistant = await readFile(new URL("../admin-assistant.js", import.meta.url), "utf8");
const homscardAnalysis = await readFile(new URL("../homscard-analysis.js", import.meta.url), "utf8");
const homscardIntelligence = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
const homscardWorkspace = await readFile(new URL("../homscard-admin-workspace.js", import.meta.url), "utf8");
const visitorAdmin = await readFile(new URL("../baran-visitor-analytics-admin.js", import.meta.url), "utf8");
const guestSupportAdmin = await readFile(new URL("../baran-guest-support-admin.js", import.meta.url), "utf8");

function scriptAttrs(path) {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return index.match(new RegExp("<script\\b([^>]*)src=[\\\"']" + escaped + "[\\\"'][^>]*>"))?.[1] || "";
}

test("section-only admin modules are registered in deferred groups and load after authorization", () => {
  const paths = [
    "./homscard-analysis.js?v=20261127-api-package-v2",
    "./homscard-intelligence.js?v=20261202-smart-controls-v3",
    "./homscard-admin-workspace.js?v=20261208-homscard-admin-lazy-v1",
    "./admin-assistant.js?v=20261130-admin-routing-v1",
    "./baran-visitor-analytics-admin.js?v=20261124-session-dedupe-1",
    "./baran-guest-support-admin.js?v=20261204-guest-ticket-target-v3",
  ];
  for (const path of paths) {
    assert.ok(loader.includes(path), "Missing gated admin module: "+path);
    assert.ok(!index.includes(path));
  }
  assert.ok(loader.indexOf(paths[0]) < loader.indexOf(paths[1]));
  assert.ok(loader.indexOf(paths[1]) < loader.indexOf(paths[2]), "HomsCard workspace loads after its analysis dependencies");
  assert.ok(loader.includes("sectionModules="));
  assert.ok(loader.includes("await appendScript(src)"));
  assert.ok(loader.includes("window.loadBaranAdminSectionModules=loadBaranAdminSectionModules"));
  assert.ok(loader.includes("window.baranAdminModuleAuthorization!==true"));
});

test("gated admin assistant starts after Supabase client setup and server authorization", () => {
  const bootstrapStart=index.indexOf("const SUPABASE_URL=");
  const mainStart=index.lastIndexOf("<script>",bootstrapStart);
  const mainEnd=index.indexOf("</script>",mainStart);
  const mainScript=index.slice(mainStart,mainEnd);
  assert.ok(mainScript.indexOf("window.baranSupabaseClient") < mainScript.indexOf("window.baranAdminModuleAuthorization=true"));
  assert.ok(mainScript.indexOf("await callAdminApi") < mainScript.indexOf("window.baranAdminModuleAuthorization=true"));
  assert.ok(loader.includes("admin-assistant.js"));
  assert.match(adminAssistant, /if \(!window\.baranSupabaseClient\) return/);
  assert.match(adminAssistant, /document\.addEventListener\("DOMContentLoaded", initializeAdminEnhancements/);
  assert.match(adminAssistant, /window\.initializeBaranAdminEnhancements = initializeAdminEnhancements/);
});

test("deferred HomsCard analysis remains available before intelligence initializes", () => {
  assert.match(homscardAnalysis, /root\.BaranHomsCardAuditEngine=Object\.freeze/);
  assert.match(homscardIntelligence, /const auditEngine=window\.BaranHomsCardAuditEngine/);
  assert.match(homscardWorkspace, /function homscardInitSupplierSnapshot\(\)/);
  assert.match(homscardWorkspace, /async function opsTestHomsCard\(action\)/);
});

test("deferred visitor analytics and guest-support admin expose their existing lazy actions", () => {
  assert.match(visitorAdmin, /window\.loadBaranVisitorAnalytics=async function/);
  assert.match(guestSupportAdmin, /document\.addEventListener\("DOMContentLoaded",init/);
  assert.match(guestSupportAdmin, /window\.loadBaranGuestSupportAdmin=load/);
});

test("admin stylesheet failures are isolated and do not prevent JavaScript modules from loading", () => {
  const styleLoop = loader.indexOf("Promise.all(styles.map(async href=>");
  const scriptLoop = loader.indexOf("for(const src of modules)", styleLoop);
  assert.ok(styleLoop >= 0 && scriptLoop > styleLoop, "styles must be handled before admin scripts");
  const stylePhase = loader.slice(styleLoop, scriptLoop);
  assert.match(stylePhase, /try\s*\{\s*await appendStyle\(href\);?\s*\}\s*catch\(error\)\s*\{/);
  assert.match(stylePhase, /styleErrors\.push\(error\.message\)/);
  assert.match(stylePhase, /window\.baranAdminStylesErrors=styleErrors/);
  assert.match(loader.slice(scriptLoop), /await appendScript\(src\)/);
  assert.match(loader.slice(scriptLoop), /window\.baranAdminModulesReady=true/);
});


test("a failed admin stylesheet does not prevent any admin JavaScript module from loading", async () => {
  const window = {
    baranAdminModuleAuthorization: true,
    addEventListener() {},
    dispatchEvent() {}
  };
  let failedOneStyle = false;
  let scriptLoads = 0;
  let styleLoads = 0;
  const document = {
    readyState: "complete",
    addEventListener() {},
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        dataset: {},
        remove() {}
      };
    },
    head: {
      appendChild(element) {
        queueMicrotask(() => {
          if (element.tagName === "LINK") {
            styleLoads += 1;
            if (!failedOneStyle) {
              failedOneStyle = true;
              element.onerror();
            } else {
              element.onload();
            }
          } else {
            scriptLoads += 1;
            element.onload();
          }
        });
      }
    }
  };
  const warnings = [];
  const sandbox = {
    window,
    document,
    Event,
    console: {
      warn(...args) { warnings.push(args); },
      error(...args) { throw new Error(args.map(String).join(" ")); }
    },
    queueMicrotask
  };
  runInNewContext(loader, sandbox);
  const loaded = await window.loadBaranAdminModules();
  assert.equal(loaded, true);
  assert.equal(styleLoads, 2);
  assert.equal(scriptLoads, 4);
  assert.equal(window.baranAdminModulesReady, true);
  assert.equal(window.baranAdminStylesErrors.length, 1);
  assert.equal(warnings.length, 1);
  assert.equal(window.baranAdminModulesError, undefined);
});


test("section modules are fetched on first open, in dependency order, and deduplicated across concurrent navigation", async () => {
  const window = { baranAdminModuleAuthorization: true, addEventListener() {}, dispatchEvent() {} };
  const loadedScripts = [];
  const document = {
    readyState: "complete",
    addEventListener() {},
    createElement(tag) { return { tagName: tag.toUpperCase(), dataset: {}, remove() {} }; },
    head: { appendChild(element) { queueMicrotask(() => { if (element.tagName === "SCRIPT") { loadedScripts.push(element.src); element.onload(); } else element.onload(); }); } }
  };
  runInNewContext(loader, { window, document, Event, console: { warn() {}, error(...args) { throw new Error(args.map(String).join(" ")); } }, queueMicrotask });
  assert.equal(await window.loadBaranAdminModules(), true);
  assert.equal(loadedScripts.length, 4, "only shared modules load at admin entry");
  assert.equal(await window.loadBaranAdminSectionModules("overview"), true);
  assert.ok(loadedScripts[4].includes("admin-assistant.js"));
  assert.ok(loadedScripts[5].includes("admin-command-center.js"));
  assert.equal(await window.loadBaranAdminSectionModules("users"), true);
  assert.ok(loadedScripts[6].includes("customer-experience-suite.js"));
  assert.equal(await window.loadBaranAdminSectionModules("finance"), true);
  assert.ok(loadedScripts[7].includes("finance-treasury.js"));
  assert.ok(loadedScripts[8].includes("finance-pricing.js"));
  assert.equal(await window.loadBaranAdminSectionModules("homscard"), true);
  assert.ok(loadedScripts[9].includes("homscard-analysis.js"));
  assert.ok(loadedScripts[10].includes("homscard-intelligence.js"));
  assert.ok(loadedScripts[11].includes("homscard-admin-workspace.js"));
  const beforeBaro = loadedScripts.length;
  const [baro, orders] = await Promise.all([
    window.loadBaranAdminSectionModules("baro"),
    window.loadBaranAdminSectionModules("baro-orders")
  ]);
  assert.equal(baro, true);
  assert.equal(orders, true);
  assert.equal(loadedScripts.length - beforeBaro, 2, "shared BARO files load once despite concurrent navigation");
  assert.ok(loadedScripts.at(-2).includes("baro.js"));
  assert.ok(loadedScripts.at(-1).includes("baro-management.js"));
  assert.equal(await window.loadBaranAdminSectionModules("baro-finance"), true);
  assert.equal(loadedScripts.length - beforeBaro, 2, "later BARO sections reuse the already loaded files");
  assert.equal(await window.loadBaranAdminSectionModules("guest-support"), true);
  assert.equal(await window.loadBaranAdminSectionModules("visitor-analytics"), true);
  assert.equal(loadedScripts.length, 16);
});


test("section styles are deferred and shared style requests are deduplicated", () => {
  assert.match(loader, /const sectionStyles=\{/);
  assert.match(loader, /pendingStyles\.has\(href\)/);
  assert.match(loader, /await Promise\.all\(requiredStyles\.map/);
  assert.match(loader, /window\.baranAdminSectionStylesErrors=styleErrors/);
  const eagerStyles = loader.slice(loader.indexOf("const styles=["), loader.indexOf("const modules="));
  assert.doesNotMatch(eagerStyles, /customer-management-redesign|customer-admin-redesign|finance-center-redesign|admin-command-center\.css|baran-club-admin-premium|admin-homscard-only/);
});
