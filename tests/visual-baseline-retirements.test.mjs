import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN_PANEL_IDS } from "./e2e/admin-panel-registry.mjs";

const config = JSON.parse(readFileSync("tests/e2e/visual-baseline-retirements.json", "utf8"));

test("visual baseline allows only the explicitly retired BARO admin panels", () => {
  assert.equal(config.schemaVersion, 1);
  assert.deepEqual(
    config.approvedMissingCurrent.map(item => item.file).sort(),
    ["baro-finance.png", "baro-orders.png", "baro.png"]
  );
  for (const item of config.approvedMissingCurrent) {
    assert.equal(item.pr, 795);
    assert.ok(item.reason.includes("retired"));
    assert.ok(!ADMIN_PANEL_IDS.includes(item.panelId), `retired panel remains registered: ${item.panelId}`);
    assert.equal(item.file, `${item.panelId}.png`);
  }
});
