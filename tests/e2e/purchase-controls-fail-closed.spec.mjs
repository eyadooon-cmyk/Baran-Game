import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const source = await readFile(resolve(process.cwd(), "baran-purchase-controls.js"), "utf8");

async function mountPurchaseControls(page, executionResult) {
  await page.setContent('<main id="admin"><div id="adminHub"></div></main>');
  await page.evaluate((result) => {
    window.showAdminPanel = () => {};
    window.__purchaseControlCalls = [];
    window.baranSupabaseClient = {
      functions: {
        invoke: async (_name, { body }) => {
          window.__purchaseControlCalls.push(body);
          if (body.action === "snapshot") return { data: { success: true, controls: [] }, error: null };
          if (body.action === "execution_snapshot") {
            if (result === "throw") return { data: null, error: { message: "snapshot unavailable" } };
            return { data: result, error: null };
          }
          if (body.action === "set_execution") return { data: { success: true }, error: null };
          throw new Error("Unexpected action in isolated browser test: " + body.action);
        }
      }
    };
  }, executionResult);
  await page.addScriptTag({ content: source });
  await expect(page.locator("#baranHomscardExecutionToggle")).toBeVisible();
  await page.evaluate(() => window.showAdminPanel("purchase-controls"));
}

test.describe("HomsCard execution control fails closed in Chromium", () => {
  test("unknown snapshot keeps the global execution toggle disabled", async ({ page }) => {
    await mountPurchaseControls(page, { success: false, available: false });
    const button = page.locator("#baranHomscardExecutionToggle");
    await expect(button).toBeDisabled();
    await expect(button).toHaveText("حالة التنفيذ غير متاحة");
    await expect(button).not.toHaveAttribute("aria-pressed");
    await button.click({ force: true });
    const calls = await page.evaluate(() => window.__purchaseControlCalls);
    expect(calls.map(call => call.action)).toEqual(["snapshot", "execution_snapshot"]);
  });

  test("snapshot RPC error keeps the global execution toggle disabled", async ({ page }) => {
    await mountPurchaseControls(page, "throw");
    const button = page.locator("#baranHomscardExecutionToggle");
    await expect(button).toBeDisabled();
    await expect(page.locator("#baranHomscardExecutionStatus")).toContainText("الزر مقفول");
    const calls = await page.evaluate(() => window.__purchaseControlCalls);
    expect(calls.map(call => call.action)).toEqual(["snapshot", "execution_snapshot"]);
  });

  test("only a successful available snapshot makes the toggle actionable", async ({ page }) => {
    await mountPurchaseControls(page, {
      success: true,
      available: true,
      integration_enabled: true,
      execution_enabled: false,
      connection_status: "ready"
    });
    const button = page.locator("#baranHomscardExecutionToggle");
    await expect(button).toBeEnabled();
    await expect(button).toHaveText("تفعيل تنفيذ HomsCard");
    await expect(button).toHaveAttribute("aria-pressed", "false");
  });
});
