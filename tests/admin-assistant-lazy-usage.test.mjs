import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const assistant = await readFile(new URL("../admin-assistant.js", import.meta.url), "utf8");
const start = assistant.indexOf("async function installAiUsagePanel() {");
const end = assistant.indexOf("\n  function installDepartmentTeam()", start);
assert.ok(start >= 0 && end > start, "AI usage panel initializer must remain discoverable");
const panel = assistant.slice(start, end);

test("admin dashboard does not request AI usage stats until the administrator asks", () => {
  assert.match(panel, /refresh\.addEventListener\("click", load\)/);
  assert.match(panel, /اضغط «تحديث الإحصائيات» لقراءة السجل عند الحاجة/);
  assert.doesNotMatch(panel, /(?:void\s+)?load\(\)\s*;/, "mounting the admin dashboard must not trigger the usage endpoint");
  assert.match(panel, /baran-ai-usage-stats/);
});
