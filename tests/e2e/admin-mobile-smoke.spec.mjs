import { test, expect } from "@playwright/test";

const baseURL = process.env.BARAN_SMOKE_URL || "";
const email = process.env.BARAN_ADMIN_SMOKE_EMAIL;
const password = process.env.BARAN_ADMIN_SMOKE_PASSWORD;
const productionOrigin = "https://baran-game.pages.dev";
const stagingOrigin = "https://staging-supabase-isolation-v.baran-game.pages.dev";
const productionProject = "yabpmdzsiuyxxkcqakfs.supabase.co";
const stagingProject = "tjvuqgcyvbowyfenrpau";
const stagingSiteKey = "1x00000000000000000000AA";
const origin = baseURL ? new URL(baseURL).origin : "";
const diagnosticsByPage = new WeakMap();

function turnstileFrames(page) {
  return page.frames()
    .map(frame => frame.url())
    .filter(url =>
      url.startsWith("https://challenges.cloudflare.com/cdn-cgi/challenge-platform/") &&
      url.includes("/turnstile/") &&
      url.includes("/" + stagingSiteKey + "/")
    );
}

async function capturePanel(testInfo, name, locator) {
  await testInfo.attach(name, {
    body: await locator.screenshot({ animations: "disabled" }),
    contentType: "image/png",
  });
}

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  // Clear credentials before any failure screenshot or DOM snapshot is retained.
  await page.locator("#email").fill("REDACTED").catch(() => {});
  await page.locator("#password").fill("REDACTED").catch(() => {});
  const diagnostics = diagnosticsByPage.get(page);
  if (diagnostics) {
    diagnostics.turnstileFrames = turnstileFrames(page).map(url => {
      const parsed = new URL(url);
      return parsed.origin + parsed.pathname;
    });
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
  // Auth traces/videos can preserve credentials in action parameters and DOM snapshots.
  // Staging keeps full traces; this authenticated test keeps redacted screenshots and diagnostics only.
  trace: "off",
  video: "off",
});

test("real admin opens customer and HomsCard workspaces on isolated mobile preview", async ({ page }, testInfo) => {
  test.setTimeout(240000);
  expect(baseURL, "BARAN_ADMIN_SMOKE_URL must point to a dedicated PR preview").toBeTruthy();
  expect(origin, "Production storefront is forbidden as an admin smoke target").not.toBe(productionOrigin);
  expect(origin, "The PR #609 staging-only preview cannot stand in for PR #607").not.toBe(stagingOrigin);
  expect(new URL(baseURL).hostname.endsWith(".baran-game.pages.dev"),
    "Admin smoke target must be a BARAN Cloudflare Pages preview").toBe(true);
  expect(email, "BARAN_ADMIN_SMOKE_EMAIL must exist in Actions Secrets").toBeTruthy();
  expect(password, "BARAN_ADMIN_SMOKE_PASSWORD must exist in Actions Secrets").toBeTruthy();

  const diagnostics = {
    target: origin,
    viewport: testInfo.project.use.viewport,
    runtime: null,
    pageErrors: [],
    consoleErrors: [],
    firstPartyConsoleErrors: [],
    failedRequests: [],
    localAssetFailures: [],
    supabaseRequests: [],
    productionSupabaseRequests: [],
    productionBlockedRequests: [],
    adminApiResponses: [],
    adminApiFailures: [],
    authResponses: [],
    turnstileRequests: [],
    turnstileFailures: [],
    turnstileFrames: [],
    homscardModuleRequests: [],
    checkpoints: [],
  };
  diagnosticsByPage.set(page, diagnostics);
  const checkpoint = name => diagnostics.checkpoints.push({ name, at: new Date().toISOString() });

  page.on("pageerror", error => diagnostics.pageErrors.push(error.stack || error.message));
  page.on("console", message => {
    if (message.type() !== "error") return;
    diagnostics.consoleErrors.push(message.text());
    const location = message.location();
    if (!location.url || new URL(location.url).origin === origin) {
      diagnostics.firstPartyConsoleErrors.push(message.text());
    }
  });
  page.on("requestfailed", request => {
    const url = new URL(request.url());
    const item = {
      origin: url.origin,
      path: url.pathname,
      error: request.failure()?.errorText || "unknown",
    };
    diagnostics.failedRequests.push(item);
    if (url.hostname === "challenges.cloudflare.com" ||
        url.hostname.endsWith(".challenges.cloudflare.com")) {
      diagnostics.turnstileFailures.push(item);
    }
  });
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.hostname.endsWith(".supabase.co")) {
      diagnostics.supabaseRequests.push(url.origin + url.pathname);
    }
    if (url.hostname === productionProject) {
      diagnostics.productionSupabaseRequests.push(url.origin + url.pathname);
    }
    if (url.hostname === "challenges.cloudflare.com" ||
        url.hostname.endsWith(".challenges.cloudflare.com")) {
      diagnostics.turnstileRequests.push(url.origin + url.pathname);
    }
    if (url.origin === origin && url.pathname.endsWith("/homscard-admin-workspace.js")) {
      diagnostics.homscardModuleRequests.push(url.pathname);
    }
  });
  page.on("response", response => {
    const url = new URL(response.url());
    if (url.origin === origin && /\.(?:js|css)(?:$|\?)/i.test(url.href) && response.status() >= 400) {
      diagnostics.localAssetFailures.push(response.status() + " " + url.pathname);
    }
    if (url.pathname.endsWith("/functions/v1/baran-admin")) {
      diagnostics.adminApiResponses.push(response.status() + " " + url.pathname);
      if (response.status() >= 400) diagnostics.adminApiFailures.push(response.status() + " " + url.pathname);
    }
    if (url.pathname.includes("/auth/v1/")) {
      diagnostics.authResponses.push(response.status() + " " + url.pathname);
    }
  });

  await page.route("https://yabpmdzsiuyxxkcqakfs.supabase.co/**", async route => {
    const url = new URL(route.request().url());
    diagnostics.productionBlockedRequests.push(url.origin + url.pathname);
    await route.abort();
  });

  checkpoint("navigation-start");
  const response = await page.goto(baseURL, { waitUntil: "domcontentloaded", timeout: 45000 });
  expect(response, "The PR preview must return an HTTP response").not.toBeNull();
  expect(response.status(), "The PR preview must be healthy").toBeLessThan(400);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");

  // Blocked production requests are evidence of an unsafe preview; none may reach the live project.
  expect(diagnostics.productionSupabaseRequests,
    "Admin preview attempted to contact production Supabase").toEqual([]);
  expect(diagnostics.productionBlockedRequests,
    "Production Supabase requests were blocked before they could leave the test browser").toEqual([]);

  // Fail closed before entering credentials unless this exact preview is isolated.
  const runtime = await page.evaluate(() => {
    const config = window.BARAN_RUNTIME_CONFIG;
    return config ? {
      environment: config.environment,
      supabaseProjectRef: config.supabaseProjectRef,
      supabaseUrl: config.supabaseUrl,
      turnstileSiteKey: config.turnstileSiteKey,
    } : null;
  });
  diagnostics.runtime = runtime ? {
    environment: runtime.environment,
    supabaseProjectRef: runtime.supabaseProjectRef,
    supabaseUrl: runtime.supabaseUrl,
    turnstileSiteKeyPresent: Boolean(runtime.turnstileSiteKey),
  } : null;
  expect(runtime, "PR preview must expose its runtime isolation config").toMatchObject({
    environment: "staging",
    supabaseProjectRef: stagingProject,
    supabaseUrl: "https://" + stagingProject + ".supabase.co",
    turnstileSiteKey: stagingSiteKey,
  });
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(password, "Admin password secret must not be the email address").not.toBe(email);
  checkpoint("isolated-runtime-verified");

  expect(diagnostics.productionSupabaseRequests,
    "No production Supabase request is allowed before authentication").toEqual([]);

  await page.evaluate(() => {
    if (typeof window.showLogin !== "function") throw new Error("Sign-in entry point is unavailable");
    window.showLogin("اختبار آلي آمن للوحة الإدارة");
  });
  await expect(page.locator("#authScreen")).not.toHaveClass(/hidden/);
  await expect(page.locator("#baranTurnstileLogin")).toHaveCount(1);

  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);

  await expect.poll(() => turnstileFrames(page).length, {
    timeout: 25000,
    message: "The isolated preview did not load a Turnstile frame using the staging test key",
  }).toBeGreaterThan(0);
  diagnostics.turnstileFrames = turnstileFrames(page).map(url => {
    const parsed = new URL(url);
    return parsed.origin + parsed.pathname;
  });
  checkpoint("turnstile-frame-loaded");

  // A mounted frame is not proof of verification. Require the real widget callback token.
  await expect.poll(() => page.locator(
    '#baranTurnstileLogin input[name="cf-turnstile-response"]'
  ).evaluate(element => Boolean(element.value)), {
    timeout: 30000,
    message: "TURNSTILE_TOKEN_NOT_READY: the test widget did not return a response token; login was not submitted",
  }).toBe(true);
  checkpoint("turnstile-token-ready");

  await page.locator("#loginButton").click();
  checkpoint("login-submitted");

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
    throw new Error(
      loginState === "turnstile-blocked"
        ? "SECURITY_GATE_BLOCKED: Supabase did not accept the Turnstile response. Admin workspaces were not opened."
        : "AUTHENTICATION_REJECTED: The isolated test admin account was not authenticated. See redacted diagnostics."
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

  const assertMobileWidth = async label => {
    const metrics = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      offenders: [...document.querySelectorAll("body *")].filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 &&
          (rect.right > window.innerWidth + 2 || rect.left < -2);
      }).slice(0, 12).map(element => ({
        tag: element.tagName,
        id: element.id || "",
        className: typeof element.className === "string" ? element.className.slice(0, 100) : "",
      })),
    }));
    diagnostics.checkpoints.push({ name: label + "-layout", metrics });
    expect(metrics.documentWidth, label + " must not overflow the mobile viewport")
      .toBeLessThanOrEqual(metrics.viewportWidth + 1);
  };

  // Customer workspace: read-only navigation and rendering.
  await page.evaluate(async () => {
    if (typeof window.showAdminPanel !== "function") throw new Error("Admin navigation is unavailable");
    await window.showAdminPanel("users");
  });
  const customerPanel = page.locator('.admin-subpanel[data-admin-panel="users"]');
  await expect(customerPanel).toBeVisible({ timeout: 30000 });
  await expect(page.locator("#opsCustomers")).not.toContainText("جاري تحميل المستخدمين", { timeout: 60000 });
  await assertMobileWidth("customer-workspace");
  await expect(page.locator("#adminMessage")).not.toContainText(/تعذر تحميل|فشل/i);
  await capturePanel(testInfo, "customer-workspace-mobile-screenshot", customerPanel);
  checkpoint("customer-workspace-rendered");

  // Exercise every PR #607 workspace through its read-only navigation path.
  // Never click approval, payment, webhook, loyalty adjustment, or supplier controls.
  const visitReadOnlyPanel = async (key, selector, screenshotName, loadingSelector, loadingText) => {
    await page.evaluate(async panelKey => window.showAdminPanel(panelKey), key);
    const panel = page.locator(selector);
    await expect(panel).toBeVisible({ timeout: 30000 });
    if (loadingSelector && loadingText) {
      await expect(page.locator(loadingSelector)).not.toContainText(loadingText, { timeout: 60000 });
    }
    await assertMobileWidth(key + "-workspace");
    await capturePanel(testInfo, screenshotName, panel);
    checkpoint(key + "-workspace-rendered");
  };

  await visitReadOnlyPanel(
    "orders",
    '.admin-subpanel[data-admin-panel="orders"]',
    "orders-workspace-mobile-screenshot",
    "#opsOrders",
    "جاري تحميل الطلبات..."
  );

  await visitReadOnlyPanel(
    "support",
    '.admin-subpanel[data-admin-panel="support"]',
    "support-workspace-mobile-screenshot",
    "#baranAutoSupportStats",
    "جاري تحميل الإحصائيات..."
  );
  await expect(page.locator("#baranAutoSupportQueue")).not.toContainText("جاري تحميل التذاكر...", { timeout: 60000 });

  await visitReadOnlyPanel(
    "security",
    '.admin-subpanel[data-admin-panel="security"]',
    "deposits-security-workspace-mobile-screenshot",
    "#adminRequests",
    "جاري تحميل الطلبات..."
  );

  await visitReadOnlyPanel(
    "loyalty",
    '.admin-subpanel[data-admin-panel="loyalty"]',
    "loyalty-workspace-mobile-screenshot",
    "#opsLoyaltyStats",
    "جاري تحميل إحصائيات الولاء..."
  );

  // HomsCard workspace: mount and lazy-load only. Never invoke supplier or purchase actions.
  await page.evaluate(async () => window.showAdminPanel("homscard"));
  const homsPanel = page.locator('.admin-subpanel[data-admin-panel="homscard"]');
  await expect(homsPanel).toBeVisible({ timeout: 30000 });
  await expect(page.locator("#homscardHubSection")).toBeVisible({ timeout: 30000 });
  await assertMobileWidth("homscard-workspace");
  await expect.poll(() => page.evaluate(() =>
    [...(window.__baranAdminModulesLoaded || [])].some(src => src.includes("homscard-admin-workspace.js"))
  ), { timeout: 30000 }).toBe(true);
  expect(diagnostics.homscardModuleRequests,
    "HomsCard workspace module should be requested exactly once").toHaveLength(1);
  await capturePanel(testInfo, "homscard-workspace-mobile-screenshot", homsPanel);
  checkpoint("homscard-workspace-rendered");

  expect(diagnostics.productionSupabaseRequests,
    "Admin preview must never contact production Supabase").toEqual([]);
  expect(diagnostics.productionBlockedRequests,
    "No production Supabase request may be attempted").toEqual([]);
  expect(diagnostics.adminApiFailures, "Admin API requests must not fail").toEqual([]);
  expect(diagnostics.localAssetFailures, "First-party JS/CSS assets must load").toEqual([]);
  expect(diagnostics.pageErrors, "No uncaught browser JavaScript errors are allowed").toEqual([]);
  expect(diagnostics.firstPartyConsoleErrors, "No first-party console errors are allowed").toEqual([]);
  checkpoint("all-assertions-passed");
});
