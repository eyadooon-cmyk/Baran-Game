import { test, expect } from "@playwright/test";

const baseURL = process.env.BARAN_SMOKE_URL || "https://baran-game.pages.dev/";

test.use({
  browserName: "chromium",
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
});

test("live storefront loads as an Arabic RTL mobile experience without runtime failures", async ({ page }) => {
  const pageErrors = [];
  const failedLocalAssets = [];

  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  page.on("response", response => {
    const url = new URL(response.url());
    const pageOrigin = new URL(baseURL).origin;
    if (url.origin === pageOrigin && /\.(?:js|css)(?:$|\?)/i.test(url.href) && response.status() >= 400) {
      failedLocalAssets.push(`${response.status()} ${url.pathname}`);
    }
  });

  const response = await page.goto(baseURL, { waitUntil: "domcontentloaded", timeout: 45000 });
  expect(response, "The storefront should return an HTTP response").not.toBeNull();
  expect(response.status(), "The storefront HTTP status should be successful").toBeLessThan(400);

  await expect(page.locator("header .logo")).toBeVisible({ timeout: 30000 });
  await expect(page).toHaveTitle(/BARAN GAME/i);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");

  await page.waitForTimeout(2500);
  expect(failedLocalAssets, "Local JavaScript/CSS assets must not 404 or fail").toEqual([]);
  expect(pageErrors, "The page must not throw uncaught JavaScript errors").toEqual([]);
});
