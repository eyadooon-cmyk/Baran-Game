import { test, expect } from "@playwright/test";

const baseURL = process.env.BARAN_SMOKE_URL || "https://baran-game.pages.dev/";
const email = process.env.BARAN_ADMIN_SMOKE_EMAIL;
const password = process.env.BARAN_ADMIN_SMOKE_PASSWORD;

test.use({
  browserName: "chromium",
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
});

test("real admin can open customer and HomsCard workspaces on mobile without runtime failures", async ({ page }) => {
  // The admin authorization path includes a serverless function and lazy module loading.
  // Keep the whole test alive long enough for the explicit 90-second authorization wait.
  test.setTimeout(150000);
  expect(email, "Set BARAN_ADMIN_SMOKE_EMAIL in GitHub Actions secrets").toBeTruthy();
  expect(password, "Set BARAN_ADMIN_SMOKE_PASSWORD in GitHub Actions secrets").toBeTruthy();

  const pageErrors = [];
  const localAssetFailures = [];
  const adminApiFailures = [];
  const homscardModuleRequests = [];
  const browserConsoleErrors = [];
  const adminApiResponses = [];

  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  page.on("console", message => { if (message.type() === "error") browserConsoleErrors.push(message.text()); });
  page.on("request", request => {
    if (request.url().includes("homscard-admin-workspace.js")) homscardModuleRequests.push(request.url());
  });
  page.on("response", response => {
    const url = new URL(response.url());
    if (url.origin === new URL(baseURL).origin &&
        /\.(?:js|css)(?:$|\?)/i.test(url.href) &&
        response.status() >= 400) {
      localAssetFailures.push(`${response.status()} ${url.pathname}`);
    }
    if (/\\/functions\\/v1\\/baran-admin(?:\\?|$)/.test(url.pathname)) {
      adminApiResponses.push(`${response.status()} ${url.pathname}`);
      if (response.status() >= 400) adminApiFailures.push(`${response.status()} ${url.pathname}`);
    }
  });

  const response = await page.goto(baseURL, { waitUntil: "domcontentloaded", timeout: 45000 });
  expect(response, "The live storefront should return an HTTP response").not.toBeNull();
  expect(response.status()).toBeLessThan(400);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");

  // Open the real sign-in form; credentials remain in Actions Secrets only.
  await page.evaluate(() => {
    if (typeof window.showLogin !== "function") throw new Error("Sign-in screen entry point is unavailable");
    window.showLogin("اختبار آلي آمن للوحة الإدارة");
  });
  await expect(page.locator("#authScreen")).not.toHaveClass(/hidden/);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator("#loginButton").click();

  try {
    await expect(page.locator("#adminNavButton")).toBeVisible({ timeout: 90000 });
  } catch (error) {
    const diagnostics = await page.evaluate(() => ({
      loginMessage: document.querySelector("#message")?.textContent?.trim() || "",
      appShellVisible: !document.querySelector("#appShell")?.classList.contains("hidden"),
      authScreenVisible: !document.querySelector("#authScreen")?.classList.contains("hidden"),
      accountInfoPresent: Boolean(document.querySelector("#accountInfo")?.textContent?.trim()),
      adminModuleAuthorized: window.baranAdminModuleAuthorization === true,
    }));
    throw new Error("Admin authorization did not reveal the admin navigation button. " +
      JSON.stringify({ diagnostics, adminApiResponses, adminApiFailures, browserConsoleErrors, pageErrors }) +
      "\\nOriginal Playwright error: " + error.message);
  }
  await expect(page.locator("#adminDrawerButton")).toBeVisible({ timeout: 30000 });
  await page.locator("#menuToggle").click();
  await expect(page.locator("#adminDrawerButton")).toBeVisible({ timeout: 15000 });
  await page.locator("#adminDrawerButton").click();
  await expect(page.locator("#admin")).toBeVisible({ timeout: 30000 });
  await expect(page.locator("#adminHub")).toBeVisible({ timeout: 30000 });

  // Customer directory: read-only navigation and list rendering only.
  await page.evaluate(async () => {
    if (typeof window.showAdminPanel !== "function") throw new Error("Admin workspace navigation is unavailable");
    await window.showAdminPanel("users");
  });
  const customerPanel = page.locator('.admin-subpanel[data-admin-panel="users"]');
  await expect(customerPanel).toBeVisible({ timeout: 30000 });
  await expect(page.locator("#opsCustomers")).not.toContainText("جاري تحميل المستخدمين", { timeout: 60000 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await expect(page.locator("#adminMessage")).not.toContainText(/تعذر تحميل|فشل/i);

  // HomsCard: verify lazy module and panel mount only. No supplier action or purchase is invoked.
  await page.evaluate(async () => {
    await window.showAdminPanel("homscard");
  });
  const homsPanel = page.locator('.admin-subpanel[data-admin-panel="homscard"]');
  await expect(homsPanel).toBeVisible({ timeout: 30000 });
  await expect(page.locator("#homscardHubSection")).toBeVisible({ timeout: 30000 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await expect.poll(() => page.evaluate(() =>
    [...(window.__baranAdminModulesLoaded || [])].some(src => src.includes("homscard-admin-workspace.js"))
  ), { timeout: 30000 }).toBe(true);

  expect(homscardModuleRequests, "The HomsCard workspace module should be requested only once").toHaveLength(1);
  expect(adminApiFailures, "The admin API must not reject the read-only workspace requests").toEqual([]);
  expect(localAssetFailures, "Local JavaScript/CSS assets must load successfully").toEqual([]);
  expect(pageErrors, "The admin mobile session must not throw uncaught JavaScript errors").toEqual([]);
});
