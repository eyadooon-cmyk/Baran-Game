import { test, expect } from "@playwright/test";

const target = process.env.BARAN_STAGING_SMOKE_URL ||
  "https://staging-supabase-isolation-v.baran-game.pages.dev";
const productionProject = "yabpmdzsiuyxxkcqakfs.supabase.co";
const stagingProject = "tjvuqgcyvbowyfenrpau";
const diagnosticsByPage = new WeakMap();

function turnstileFrames(page, siteKey) {
  return page.frames()
    .map(frame => frame.url())
    .filter(url =>
      url.startsWith("https://challenges.cloudflare.com/cdn-cgi/challenge-platform/") &&
      url.includes("/turnstile/") &&
      (!siteKey || url.includes("/" + siteKey + "/"))
    );
}

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const diagnostics = diagnosticsByPage.get(page);
  if (diagnostics) {
    diagnostics.turnstileFrames = turnstileFrames(page, diagnostics.turnstileSiteKey);
    await testInfo.attach("staging-runtime-diagnostics", {
      body: Buffer.from(JSON.stringify(diagnostics, null, 2)),
      contentType: "application/json",
    });
  }
  try {
    await testInfo.attach("staging-runtime-failure-screenshot", {
      body: await page.screenshot({ fullPage: true, animations: "disabled" }),
      contentType: "image/png",
    });
  } catch (error) {
    console.log("[STAGING_SCREENSHOT_ERROR] " + error.message);
  }
});

test.use({
  browserName: "chromium",
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  locale: "ar",
});

test("staging preview is isolated and its Turnstile test widget mounts", async ({ page }, testInfo) => {
  test.setTimeout(90000);
  const pageErrors = [];
  const consoleErrors = [];
  const productionRequests = [];
  const productionBlockedRequests = [];
  const failedFirstPartyRequests = [];
  const turnstileFailures = [];
  const diagnostics = {
    target: new URL(target).origin,
    pageErrors,
    consoleErrors,
    productionRequests,
    productionBlockedRequests,
    failedFirstPartyRequests,
    turnstileFailures,
    turnstileFrames: [],
    runtime: null,
    turnstileSiteKey: null,
  };
  diagnosticsByPage.set(page, diagnostics);

  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  page.on("console", message => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("request", request => {
    if (request.url().includes(productionProject)) {
      productionRequests.push(new URL(request.url()).origin + new URL(request.url()).pathname);
    }
  });
  page.on("requestfailed", request => {
    const url = new URL(request.url());
    const item = {
      origin: url.origin,
      path: url.pathname,
      error: request.failure()?.errorText || "unknown",
    };
    if (url.hostname === new URL(target).hostname) failedFirstPartyRequests.push(item);
    if (url.hostname === "challenges.cloudflare.com" ||
        url.hostname.endsWith(".challenges.cloudflare.com")) turnstileFailures.push(item);
  });

  await page.route("https://yabpmdzsiuyxxkcqakfs.supabase.co/**", async route => {
    const url = new URL(route.request().url());
    productionBlockedRequests.push(url.origin + url.pathname);
    await route.abort();
  });

  const response = await page.goto(target, { waitUntil: "domcontentloaded", timeout: 30000 });
  expect(response, "Staging preview must return an HTTP response").not.toBeNull();
  expect(response.status(), "Staging preview must be available").toBeLessThan(400);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");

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
  diagnostics.turnstileSiteKey = runtime?.turnstileSiteKey || null;

  expect(runtime, "Staging runtime config must be present").toMatchObject({
    environment: "staging",
    supabaseProjectRef: stagingProject,
    supabaseUrl: "https://" + stagingProject + ".supabase.co",
    turnstileSiteKey: "1x00000000000000000000AA",
  });
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(productionRequests, "Staging must never call the production Supabase project").toEqual([]);
  expect(productionBlockedRequests, "Staging must not even attempt production Supabase requests").toEqual([]);

  await page.evaluate(() => {
    if (typeof window.showLogin !== "function") throw new Error("Staging login entry point is unavailable");
    window.showLogin("اختبار تهيئة بيئة الاختبار");
  });
  await expect(page.locator("#authScreen")).not.toHaveClass(/hidden/);
  await expect(page.locator("#baranTurnstileLogin")).toHaveCount(1);

  // The iframe's DOM src can remain about:blank after Cloudflare navigates the frame.
  // Inspect the live frame URL instead of relying on iframe[src] selectors.
  await expect.poll(() => turnstileFrames(page, runtime.turnstileSiteKey).length, {
    timeout: 25000,
    message: "Turnstile challenge frame did not navigate to the staging test site key",
  }).toBeGreaterThan(0);

  diagnostics.turnstileFrames = turnstileFrames(page, runtime.turnstileSiteKey).map(url => {
    const parsed = new URL(url);
    return parsed.origin + parsed.pathname;
  });

  const widgetState = await page.evaluate(() => {
    const container = document.querySelector("#baranTurnstileLogin");
    const response = container?.querySelector('input[name="cf-turnstile-response"]');
    return {
      apiReady: Boolean(window.turnstile && typeof window.turnstile.render === "function"),
      containerPresent: Boolean(container),
      responseFieldPresent: Boolean(response),
      responseReady: Boolean(response?.value),
    };
  });
  diagnostics.widgetState = widgetState;
  expect(widgetState.apiReady, "Cloudflare Turnstile API must be loaded").toBe(true);
  expect(widgetState.containerPresent, "Login Turnstile container must exist").toBe(true);
  expect(widgetState.responseFieldPresent, "Login Turnstile response field must exist").toBe(true);

  expect(turnstileFailures, "Cloudflare challenge requests must not fail at the network layer").toEqual([]);
  expect(failedFirstPartyRequests, "Staging preview must not fail its own first-party requests").toEqual([]);
  expect(pageErrors, "Staging preview must not throw uncaught browser errors").toEqual([]);

  await testInfo.attach("staging-runtime-config", {
    body: Buffer.from(JSON.stringify({
      target: new URL(target).origin,
      runtime: diagnostics.runtime,
      turnstileFrames: diagnostics.turnstileFrames,
      widgetState,
      productionRequests,
      productionBlockedRequests,
      turnstileFailures,
      pageErrors,
    }, null, 2)),
    contentType: "application/json",
  });
});
