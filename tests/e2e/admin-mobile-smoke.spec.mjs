import { test, expect } from "@playwright/test";

const baseURL = process.env.BARAN_SMOKE_URL || "https://baran-game.pages.dev/";
const email = process.env.BARAN_ADMIN_SMOKE_EMAIL;
const password = process.env.BARAN_ADMIN_SMOKE_PASSWORD;
const origin = new URL(baseURL).origin;
const diagnosticsByPage = new WeakMap();

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  // Never preserve the test account identifier or password in screenshots/error snapshots.
  await page.locator("#email").fill("REDACTED").catch(() => {});
  await page.locator("#password").fill("REDACTED").catch(() => {});
  const diagnostics = diagnosticsByPage.get(page);
  if (diagnostics) {
    console.log("[ADMIN_SMOKE_DIAGNOSTICS] " + JSON.stringify(diagnostics));
    await testInfo.attach("admin-smoke-diagnostics", {
      body: Buffer.from(JSON.stringify(diagnostics, null, 2)),
      contentType: "application/json",
    });
  }
  try {
    await testInfo.attach("admin-smoke-failure-screenshot", {
      body: await page.screenshot({
        fullPage: true,
        animations: "disabled",
        mask: [page.locator("#email"), page.locator("#password")],
        maskColor: "#000000",
      }),
      contentType: "image/png",
    });
  } catch (error) {
    console.log("[ADMIN_SMOKE_SCREENSHOT_ERROR] " + error.message);
  }
});

test.use({
  browserName: "chromium",
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  colorScheme: "dark",
  locale: "ar",
  timezoneId: "Asia/Damascus",
});

test("real admin opens customer and HomsCard workspaces on mobile", async ({ page }, testInfo) => {
  test.setTimeout(180000);
  expect(email, "BARAN_ADMIN_SMOKE_EMAIL must exist in Actions Secrets").toBeTruthy();
  expect(password, "BARAN_ADMIN_SMOKE_PASSWORD must exist in Actions Secrets").toBeTruthy();

  const diagnostics = {
    target: origin,
    viewport: testInfo.project.use.viewport,
    pageErrors: [],
    consoleErrors: [],
    failedRequests: [],
    localAssetFailures: [],
    adminApiResponses: [],
    adminApiFailures: [],
    authResponses: [],
    turnstileRequests: [],
    homscardModuleRequests: [],
    checkpoints: [],
  };
  diagnosticsByPage.set(page, diagnostics);
  const checkpoint = name => diagnostics.checkpoints.push({ name, at: new Date().toISOString() });

  page.on("pageerror", error => diagnostics.pageErrors.push(error.stack || error.message));
  page.on("console", message => {
    if (message.type() === "error") diagnostics.consoleErrors.push(message.text());
  });
  page.on("requestfailed", request => {
    diagnostics.failedRequests.push({
      url: request.url(),
      error: request.failure()?.errorText || "unknown",
    });
  });
  page.on("request", request => {
    const url = request.url();
    if (url.includes("challenges.cloudflare.com")) diagnostics.turnstileRequests.push(url);
    if (url.includes("homscard-admin-workspace.js")) diagnostics.homscardModuleRequests.push(url);
  });
  page.on("response", response => {
    const url = new URL(response.url());
    if (url.origin === origin && /\.(?:js|css)(?:$|\?)/i.test(url.href) && response.status() >= 400) {
      diagnostics.localAssetFailures.push(`${response.status()} ${url.pathname}`);
    }
    if (url.pathname.endsWith("/functions/v1/baran-admin")) {
      diagnostics.adminApiResponses.push(`${response.status()} ${url.pathname}`);
      if (response.status() >= 400) diagnostics.adminApiFailures.push(`${response.status()} ${url.pathname}`);
    }
    if (url.pathname.includes("/auth/v1/")) {
      diagnostics.authResponses.push(`${response.status()} ${url.pathname}`);
    }
  });

  checkpoint("navigation-start");
  const response = await page.goto(baseURL, { waitUntil: "domcontentloaded", timeout: 45000 });
  expect(response, "The target storefront must return an HTTP response").not.toBeNull();
  expect(response.status(), "The target storefront must be healthy").toBeLessThan(400);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  checkpoint("storefront-ready");

  await page.evaluate(() => {
    if (typeof window.showLogin !== "function") throw new Error("Sign-in entry point is unavailable");
    window.showLogin("اختبار آلي آمن للوحة الإدارة");
  });
  await expect(page.locator("#authScreen")).not.toHaveClass(/hidden/);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);

  // Verify that the real security widget is mounted before attempting authentication.
  const securityWidget = page.locator("#baranTurnstileLogin");
  await expect.poll(async () => ({
    container: await securityWidget.count(),
    iframe: await page.locator('iframe[src*="challenges.cloudflare.com"]').count(),
  }), { timeout: 20000, message: "Cloudflare Turnstile widget did not mount on the login screen" })
    .toMatchObject({ container: 1 });
  checkpoint("turnstile-mounted");

  await page.locator("#loginButton").click();
  checkpoint("login-submitted");

  // Stop promptly when the app explicitly reports a missing Turnstile token.
  const readLoginState = () => page.evaluate(() => {
    const message = document.querySelector("#message")?.textContent?.trim() || "";
    const adminVisible = !!document.querySelector("#adminNavButton") &&
      !document.querySelector("#adminNavButton").classList.contains("hidden");
    const appVisible = !!document.querySelector("#appShell") &&
      !document.querySelector("#appShell").classList.contains("hidden");
    if (adminVisible && appVisible) return "authorized";
    if (/إكمال التحقق الأمني|التحقق الأمني أولاً|تعذر تحميل التحقق الأمني/i.test(message)) return "turnstile-blocked";
    if (/تعذر تسجيل الدخول|كلمة المرور|البريد الإلكتروني|غير مصرح/i.test(message)) return "authentication-rejected";
    return "pending";
  });
  await expect.poll(readLoginState, {
    timeout: 45000,
    message: "Login did not reach an authenticated or explicit error state",
  }).not.toBe("pending");
  const loginState = await readLoginState();

  if (loginState !== "authorized") {
    await page.locator("#email").fill("REDACTED").catch(() => {});
    await page.locator("#password").fill("REDACTED").catch(() => {});
    throw new Error(
      loginState === "turnstile-blocked"
        ? "SECURITY_GATE_BLOCKED: The real Turnstile challenge did not produce a server-accepted token. No admin API request was made; customer/HomsCard checks were correctly not attempted. Use an isolated staging origin with matching Turnstile test configuration for automated authentication."
        : "AUTHENTICATION_REJECTED: The test account was not authenticated. See attached diagnostics for the app message and network responses."
    );
  }
  checkpoint("admin-authorized");

  await expect(page.locator("#adminDrawerButton")).toBeVisible({ timeout: 20000 });
  await page.locator("#menuToggle").click();
  await expect(page.locator("#adminDrawerButton")).toBeVisible({ timeout: 15000 });
  await page.locator("#adminDrawerButton").click();
  await expect(page.locator("#admin")).toBeVisible({ timeout: 30000 });
  await expect(page.locator("#adminHub")).toBeVisible({ timeout: 30000 });
  checkpoint("admin-hub-open");

  // Customer workspace: read-only navigation and rendering.
  await page.evaluate(async () => {
    if (typeof window.showAdminPanel !== "function") throw new Error("Admin navigation is unavailable");
    await window.showAdminPanel("users");
  });
  const customerPanel = page.locator('.admin-subpanel[data-admin-panel="users"]');
  await expect(customerPanel).toBeVisible({ timeout: 30000 });
  await expect(page.locator("#opsCustomers")).not.toContainText("جاري تحميل المستخدمين", { timeout: 60000 });
  await expect.poll(() => page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth + 1
  )).toBe(true);
  await expect(page.locator("#adminMessage")).not.toContainText(/تعذر تحميل|فشل/i);
  checkpoint("customer-workspace-rendered");

  // HomsCard workspace: mount and lazy-load only. Never invoke supplier or purchase actions.
  await page.evaluate(async () => window.showAdminPanel("homscard"));
  const homsPanel = page.locator('.admin-subpanel[data-admin-panel="homscard"]');
  await expect(homsPanel).toBeVisible({ timeout: 30000 });
  await expect(page.locator("#homscardHubSection")).toBeVisible({ timeout: 30000 });
  await expect.poll(() => page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth + 1
  )).toBe(true);
  await expect.poll(() => page.evaluate(() =>
    [...(window.__baranAdminModulesLoaded || [])].some(src => src.includes("homscard-admin-workspace.js"))
  ), { timeout: 30000 }).toBe(true);
  expect(diagnostics.homscardModuleRequests, "HomsCard module should be requested exactly once").toHaveLength(1);
  checkpoint("homscard-workspace-rendered");

  expect(diagnostics.adminApiFailures, "Admin API requests must not fail").toEqual([]);
  expect(diagnostics.localAssetFailures, "First-party JS/CSS assets must load").toEqual([]);
  expect(diagnostics.pageErrors, "No uncaught browser JavaScript errors are allowed").toEqual([]);
  checkpoint("all-assertions-passed");
});
