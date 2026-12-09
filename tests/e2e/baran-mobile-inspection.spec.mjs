import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const baseURL = process.env.BARAN_SMOKE_URL || "https://baran-game.pages.dev/";
const adminStorageStateB64 = process.env.BARAN_ADMIN_SMOKE_STORAGE_STATE_B64 || "";

test.use({
  browserName: "chromium",
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
});

test("public storefront mobile read-only smoke and visual capture", async ({ page }, testInfo) => {
  const pageErrors = [];
  const failedSameOriginResources = [];
  page.on("pageerror", error => pageErrors.push({
    message: String(error.message || "page error").slice(0, 200),
    stack: String(error.stack || "").split("\n").slice(0, 5).join("\n").slice(0, 700)
  }));
  page.on("response", response => {
    try {
      if (new URL(response.url()).origin === new URL(baseURL).origin && response.status() >= 400) {
        failedSameOriginResources.push({ status: response.status(), path: new URL(response.url()).pathname });
      }
    } catch {}
  });

  const response = await page.goto(baseURL, { waitUntil: "domcontentloaded", timeout: 60000 });
  expect(response, "Storefront should return an HTTP response").not.toBeNull();
  expect(response.status()).toBeLessThan(400);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});

  const metrics = await page.evaluate(() => {
    const root = document.documentElement;
    const anchors = [...document.querySelectorAll('a[href^="#"]')];
    const brokenAnchors = anchors.filter(anchor => {
      const target = anchor.getAttribute("href").slice(1);
      if (!target) return false;
      try { return !document.getElementById(decodeURIComponent(target)); }
      catch { return true; }
    }).length;
    return {
      viewportWidth: root.clientWidth,
      documentWidth: Math.max(root.scrollWidth, document.body?.scrollWidth || 0),
      horizontalOverflow: Math.max(root.scrollWidth, document.body?.scrollWidth || 0) > root.clientWidth + 4,
      buttons: document.querySelectorAll("button,[role=button]").length,
      links: document.querySelectorAll("a[href]").length,
      inputs: document.querySelectorAll("input:not([type=hidden]),select,textarea").length,
      brokenImages: [...document.images].filter(img => img.complete && img.naturalWidth === 0 && !!img.currentSrc).length,
      brokenAnchors,
      title: document.title.slice(0, 100),
    };
  });

  await mkdir(testInfo.outputDir, { recursive: true });
  await page.screenshot({ path: testInfo.outputPath("storefront-mobile.png"), fullPage: true, animations: "disabled" });
  await writeFile(testInfo.outputPath("storefront-report.json"), JSON.stringify({
    checkedAt: new Date().toISOString(),
    url: new URL(baseURL).origin,
    httpStatus: response.status(),
    ...metrics,
    pageErrors,
    failedSameOriginResources,
    privacy: "Public storefront only. No account data, form values, customer records, balances, or orders were read."
  }, null, 2));

  expect(metrics.horizontalOverflow, "Public storefront should not overflow horizontally on a 390px viewport").toBe(false);
  expect(metrics.brokenImages, "Public storefront should not contain broken images").toBe(0);
  expect(pageErrors, "Public storefront should not throw uncaught JavaScript errors").toEqual([]);
  expect(failedSameOriginResources, "Same-origin resources should load successfully").toEqual([]);
});

test("admin mobile read-only smoke (requires a protected, pre-authenticated browser state)", async ({ browser }, testInfo) => {
  test.skip(!adminStorageStateB64, "Admin scan skipped: no protected BARAN_ADMIN_SMOKE_STORAGE_STATE_B64 secret. Password login is not automated because BARAN requires an interactive Cloudflare Turnstile challenge; the test does not bypass it.");
  let storageState;
  try {
    storageState = JSON.parse(Buffer.from(adminStorageStateB64, "base64").toString("utf8"));
  } catch {
    throw new Error("BARAN_ADMIN_SMOKE_STORAGE_STATE_B64 is not valid base64-encoded Playwright storage state JSON.");
  }

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    storageState
  });
  const page = await context.newPage();
  const pageErrors = [];
  const failedAdminRequests = [];
  page.on("pageerror", error => pageErrors.push(String(error.message || "page error").slice(0, 160)));
  page.on("response", response => {
    try {
      const url = new URL(response.url());
      const isEdgeFunction = /\/functions\/v1\//.test(url.pathname);
      const isSameOriginFailure = url.origin === new URL(baseURL).origin;
      if (response.status() >= 400 && (isEdgeFunction || isSameOriginFailure)) {
        failedAdminRequests.push({ status: response.status(), path: url.pathname });
      }
    } catch {}
  });

  try {
    const response = await page.goto(baseURL, { waitUntil: "domcontentloaded", timeout: 60000 });
    expect(response?.status()).toBeLessThan(400);
    await expect(page.locator("#adminNavButton")).toBeVisible({ timeout: 30000 });
    await page.locator("#menuToggle").click();
    await expect(page.locator("#adminDrawerButton")).toBeVisible({ timeout: 15000 });
    await page.locator("#adminDrawerButton").click();
    await expect(page.locator("#admin")).toBeVisible({ timeout: 30000 });

    const checkedSections = [];
    const sectionMetrics = [];
    const adminPanels = [
      "overview", "finance", "users", "payment-gateway", "shamcash-control",
      "visitor-analytics", "ai-inspector", "notifications-center", "financial-support",
      "wallet-finance", "customer-experience", "orders", "baro", "baro-orders",
      "baro-finance", "homscard", "suppliers", "promotions", "loyalty", "security",
      "recovery", "staff-management", "guest-support", "support"
    ];
    for (const id of adminPanels) {
      await page.evaluate(async panelId => {
        if (typeof window.showAdminPanel !== "function") throw new Error("Admin navigation unavailable");
        await window.showAdminPanel(panelId);
      }, id);
      const panel = page.locator(`.admin-subpanel[data-admin-panel="${id}"]`);
      await expect(panel).toBeVisible({ timeout: 30000 });
      const metrics = await panel.evaluate(element => {
        const visible = node => {
          const style = getComputedStyle(node);
          const rect = node.getBoundingClientRect();
          return style.display !== "none" && style.visibility !== "hidden" &&
            rect.width > 0 && rect.height > 0;
        };
        const headings = [...element.querySelectorAll("h1,h2,h3,h4,[role=heading]")]
          .filter(visible).length;
        const controls = [...element.querySelectorAll("button,a[href],input,select,textarea,[role=button],[role=tab]")]
          .filter(visible).length;
        const textLength = (element.innerText || "").trim().length;
        return { headings, controls, textLength };
      });
      expect(metrics.headings, `Admin section ${id} should render a visible heading`).toBeGreaterThan(0);
      expect(metrics.textLength, `Admin section ${id} should render meaningful panel content`).toBeGreaterThan(20);
      sectionMetrics.push({ id, ...metrics });
      checkedSections.push(id);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 4),
        `Admin section ${id} should fit the mobile viewport`).toBe(true);
    }

    await mkdir(testInfo.outputDir, { recursive: true });
    await writeFile(testInfo.outputPath("admin-readonly-report.json"), JSON.stringify({
      checkedAt: new Date().toISOString(),
      checkedSections,
      sectionMetrics,
      pageErrors,
      failedAdminRequests,
      privacy: "Authenticated admin sections were opened only to verify navigation, panel visibility, mobile overflow, and runtime/API errors. No screenshots, page text, form values, customer records, balances, orders, supplier details, or financial values were collected or stored. No action, purchase, approval, or mutation button was clicked."
    }, null, 2));
    expect(failedAdminRequests, "Admin read-only API requests should not fail").toEqual([]);
    expect(pageErrors, "Admin pages should not throw uncaught JavaScript errors").toEqual([]);
  } finally {
    await context.close();
  }
});
