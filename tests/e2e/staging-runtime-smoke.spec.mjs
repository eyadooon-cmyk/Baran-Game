import { test, expect } from "@playwright/test";

const target = process.env.BARAN_STAGING_SMOKE_URL ||
  "https://staging-supabase-isolation-v.baran-game.pages.dev";
const productionProject = "yabpmdzsiuyxxkcqakfs.supabase.co";
const stagingProject = "tjvuqgcyvbowyfenrpau";

test.use({
  browserName: "chromium",
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  locale: "ar",
});

test("staging preview is isolated and its Turnstile test widget mounts", async ({ page }, testInfo) => {
  test.setTimeout(60000);
  const pageErrors = [];
  const productionRequests = [];
  const failedFirstPartyRequests = [];

  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  page.on("request", request => {
    if (request.url().includes(productionProject)) productionRequests.push(request.url().split("?")[0]);
  });
  page.on("requestfailed", request => {
    if (request.url().includes(new URL(target).hostname)) {
      failedFirstPartyRequests.push({ url: request.url().split("?")[0], error: request.failure()?.errorText });
    }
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
  expect(runtime, "Staging runtime config must be present").toMatchObject({
    environment: "staging",
    supabaseProjectRef: stagingProject,
    supabaseUrl: "https://" + stagingProject + ".supabase.co",
    turnstileSiteKey: "1x00000000000000000000AA",
  });
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(productionRequests, "Staging must never call the production Supabase project").toEqual([]);

  await page.evaluate(() => {
    if (typeof window.showLogin !== "function") throw new Error("Staging login entry point is unavailable");
    window.showLogin("اختبار تهيئة بيئة الاختبار");
  });
  await expect(page.locator("#authScreen")).not.toHaveClass(/hidden/);
  await expect.poll(() => page.locator("#baranTurnstileLogin").count(), {
    timeout: 20000,
    message: "Staging Turnstile test widget container did not mount",
  }).toBe(1);
  await expect.poll(() => page.locator('iframe[src*="challenges.cloudflare.com"]').count(), {
    timeout: 20000,
    message: "Cloudflare Turnstile test widget did not render",
  }).toBeGreaterThan(0);

  expect(pageErrors, "Staging preview must not throw uncaught browser errors").toEqual([]);
  expect(failedFirstPartyRequests, "Staging preview must not fail its own first-party requests").toEqual([]);
  await testInfo.attach("staging-runtime-config", {
    body: Buffer.from(JSON.stringify({
      target: new URL(target).origin,
      runtime: { ...runtime, turnstileSiteKey: "[test key verified; value redacted]" },
      productionRequests,
      pageErrors,
    }, null, 2)),
    contentType: "application/json",
  });
});
