import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const operations = await readFile(new URL("../admin-operations.js", import.meta.url), "utf8");
const start = operations.indexOf("let baranMonitorBusy=false;");
const end = operations.indexOf("\nfunction updateAdminDrawerBadges", start);
assert.ok(start >= 0 && end > start, "admin monitor loader must remain in the operations module");
const monitor = operations.slice(start, end);

test("admin monitor avoids refetching during rapid dashboard navigation", () => {
  assert.match(monitor, /const BARAN_MONITOR_CACHE_MS=30\*1000/);
  assert.match(monitor, /Date\.now\(\)-baranMonitorLastLoadedAt<BARAN_MONITOR_CACHE_MS/);
  assert.match(monitor, /baranMonitorLastLoadedAt=Date\.now\(\)/);
  assert.ok(monitor.indexOf("baranMonitorLastLoadedAt=Date.now()") > monitor.indexOf("const response=await fetch"));
  assert.match(monitor, /baranMonitorBusy=true/);
  assert.match(monitor, /finally\{\s*baranMonitorBusy=false/);
});
