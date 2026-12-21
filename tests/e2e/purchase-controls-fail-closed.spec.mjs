import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const source = await readFile(resolve(process.cwd(), "baran-purchase-controls.js"), "utf8");

async function mountPurchaseControls(page, executionResult) {
  await page.setContent('<main id="admin"><div id="adminHub"></div></main>');
  await page.evaluate((result) => {
    window.showAdminPanel = (id) => {
      if (id === "purchase-controls") {
        const panel = document.querySelector('[data-admin-panel="purchase-controls"]');
        if (panel) {
          panel.hidden = false;
          panel.classList.remove("hidden");
          panel.style.display = "block";
        }
      }
    };
    window.__purchaseControlCalls = [];
    window.baranSupabaseClient = {
      functions: {
        invoke: async (_name, { body }) => {
          window.__purchaseControlCalls.push(body);
          if (body.action === "snapshot") {
            if (result?.snapshot === "throw") return { data: null, error: { message: "controls snapshot unavailable" } };
            return { data: { success: true, controls: [] }, error: null };
          }
          if (body.action === "execution_snapshot") {
            if (result?.execution === "throw") return { data: null, error: { message: "execution snapshot unavailable" } };
            return { data: result?.executionData ?? result, error: null };
          }
          if (body.action === "set_execution") return { data: { success: true }, error: null };
          throw new Error("Unexpected action in isolated browser test: " + body.action);
        }
      }
    };
  }, executionResult);
  await page.addScriptTag({ content: source });
  await expect(page.locator("#baranHomscardExecutionToggle")).toBeAttached();
  await page.evaluate(() => window.showAdminPanel("purchase-controls"));
  await expect(page.locator("#baranHomscardExecutionToggle")).toBeVisible();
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

  test("incomplete snapshot fields are treated as unknown, not as disabled", async ({ page }) => {
    await mountPurchaseControls(page, {
      success: true,
      available: true,
      integration_enabled: true,
      connection_status: "ready"
    });
    const button = page.locator("#baranHomscardExecutionToggle");
    await expect(button).toBeDisabled();
    await expect(button).toHaveText("حالة التنفيذ غير متاحة");
  });

  test("snapshot RPC error keeps the global execution toggle disabled", async ({ page }) => {
    await mountPurchaseControls(page, { execution: "throw" });
    const button = page.locator("#baranHomscardExecutionToggle");
    await expect(button).toBeDisabled();
    await expect(page.locator("#baranHomscardExecutionStatus")).toContainText("الزر مقفول");
    const calls = await page.evaluate(() => window.__purchaseControlCalls);
    expect(calls.map(call => call.action)).toEqual(["snapshot", "execution_snapshot"]);
  });

  test("a failed purchase-controls snapshot does not suppress an independently verified execution state", async ({ page }) => {
    await mountPurchaseControls(page, {
      snapshot: "throw",
      executionData: {
        success: true,
        available: true,
        integration_enabled: true,
        execution_enabled: false,
        connection_status: "ready"
      }
    });
    await expect(page.locator("#baranPurchaseControlsStatus")).toContainText("تعذر قراءة مفاتيح الشراء");
    await expect(page.locator("#baranHomscardExecutionToggle")).toBeEnabled();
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
