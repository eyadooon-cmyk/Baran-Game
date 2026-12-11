import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";

const baseURL = process.env.BARAN_SMOKE_URL || "https://baran-game.pages.dev/";
const viewports = [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1440, height: 900 }
];

for (const viewport of viewports) {
  test(`public storefront ${viewport.name} layout and accessibility audit`, async ({ page }, testInfo) => {
    const pageErrors = [];
    const failedLocalAssets = [];
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    page.on("pageerror", error => pageErrors.push(String(error.message || "unknown").slice(0, 220)));
    page.on("response", response => {
      try {
        const requested = new URL(response.url());
        if (requested.origin === new URL(baseURL).origin && response.status() >= 400) {
          failedLocalAssets.push({ status: response.status(), path: requested.pathname });
        }
      } catch {}
    });

    const response = await page.goto(baseURL, { waitUntil: "domcontentloaded", timeout: 60000 });
    expect(response, "The preview must return an HTTP response").not.toBeNull();
    expect(response.status(), "The preview must be available").toBeLessThan(400);
    await expect(page.locator("header .logo")).toBeVisible({ timeout: 30000 });
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});

    const layout = await page.evaluate(() => {
      const root = document.documentElement;
      const body = document.body;
      const viewportWidth = root.clientWidth;
      const documentWidth = Math.max(root.scrollWidth, body?.scrollWidth || 0);
      const visible = element => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" &&
          rect.width > 0 && rect.height > 0;
      };
      const interactive = [...document.querySelectorAll("button,a[href],input,select,textarea,[role=button],[role=link]")].filter(visible);
      const smallTargets = interactive.filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.width < 24 || rect.height < 24;
      });
      return {
        viewportWidth,
        documentWidth,
        horizontalOverflow: documentWidth > viewportWidth + 4,
        visibleInteractiveCount: interactive.length,
        targetsBelow24px: smallTargets.length,
        brokenImages: [...document.images].filter(image => image.complete && image.naturalWidth === 0 && !!image.currentSrc).length,
        visibleImages: [...document.images].filter(visible).length,
        visibleHeadings: [...document.querySelectorAll("h1,h2,h3,h4,[role=heading]")].filter(visible).length
      };
    });

    const drawerKeyboard = { tested: false, initialInert: false, opensWithoutInert: false, closeButtonReceivesFocus: false, escapeCloses: false, focusReturnsToToggle: false, focusTrapWorks: false, ariaHiddenFocusViolationsWhenOpen: 0 };
    const menuToggle = page.locator("#menuToggle");
    const sideDrawer = page.locator("#sideDrawer");
    if (await menuToggle.isVisible()) {
      drawerKeyboard.tested = true;
      drawerKeyboard.initialInert = await sideDrawer.evaluate(element => element.hasAttribute("inert"));
      await menuToggle.click();
      await expect(sideDrawer).toHaveAttribute("aria-hidden", "false");
      drawerKeyboard.opensWithoutInert = !(await sideDrawer.evaluate(element => element.hasAttribute("inert")));
      const closeButton = sideDrawer.locator(".drawer-close");
      await expect(closeButton).toBeFocused();
      drawerKeyboard.closeButtonReceivesFocus = true;
      const openDrawerAxe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      drawerKeyboard.ariaHiddenFocusViolationsWhenOpen = openDrawerAxe.violations.filter(item => item.id === "aria-hidden-focus").length;
      const focusableInDrawer = sideDrawer.locator('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])').filter({ visible: true });
      const firstFocusable = focusableInDrawer.first();
      const lastFocusable = focusableInDrawer.last();
      await lastFocusable.focus();
      await page.keyboard.press("Tab");
      const wrappedForward = await closeButton.evaluate((element) => element === document.activeElement);
      await closeButton.focus();
      await page.keyboard.press("Shift+Tab");
      const wrappedBackward = await lastFocusable.evaluate((element) => element === document.activeElement);
      drawerKeyboard.focusTrapWorks = wrappedForward && wrappedBackward;
      await page.keyboard.press("Escape");
      await expect(sideDrawer).toHaveAttribute("aria-hidden", "true");
      await expect(sideDrawer).toHaveAttribute("inert", "");
      drawerKeyboard.escapeCloses = true;
      await expect(menuToggle).toBeFocused();
      drawerKeyboard.focusReturnsToToggle = true;
    }
    expect(drawerKeyboard.tested, "The public menu toggle must be available for keyboard testing").toBe(true);
    expect(drawerKeyboard.initialInert, "A closed side drawer must be inert").toBe(true);
    expect(drawerKeyboard.opensWithoutInert, "An open side drawer must be interactive").toBe(true);
    expect(drawerKeyboard.focusTrapWorks, "Keyboard focus must remain inside the open drawer").toBe(true);
    expect(drawerKeyboard.ariaHiddenFocusViolationsWhenOpen, "The open drawer must not contain focusable aria-hidden content").toBe(0);

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    const accessibility = {
      checkedAt: new Date().toISOString(),
      viewport,
      violationCount: axe.violations.length,
      criticalCount: axe.violations.filter(item => item.impact === "critical").length,
      seriousCount: axe.violations.filter(item => item.impact === "serious").length,
      violations: axe.violations.map(item => ({
        id: item.id,
        impact: item.impact,
        help: item.help,
        helpUrl: item.helpUrl,
        nodes: item.nodes.slice(0, 20).map(node => ({
          target: node.target,
          summary: node.failureSummary?.slice(0, 500)
        }))
      }))
    };

    await mkdir(testInfo.outputDir, { recursive: true });
    await page.screenshot({
      path: testInfo.outputPath(`storefront-${viewport.name}.png`),
      fullPage: true,
      animations: "disabled"
    });
    await writeFile(testInfo.outputPath(`storefront-${viewport.name}-quality.json`), JSON.stringify({
      checkedAt: new Date().toISOString(),
      targetOrigin: new URL(baseURL).origin,
      viewport,
      httpStatus: response.status(),
      layout,
      accessibility,
      drawerKeyboard,
      pageErrors,
      failedLocalAssets,
      privacy: "Public storefront only. No account data, customer records, form values, balances, or orders were read."
    }, null, 2));

    expect(layout.horizontalOverflow, "The page must not overflow horizontally").toBe(false);
    expect(layout.brokenImages, "The page must not contain broken images").toBe(0);
    expect(pageErrors, "The page must not throw uncaught JavaScript errors").toEqual([]);
    expect(failedLocalAssets, "Same-origin assets must load successfully").toEqual([]);
    expect(accessibility.criticalCount, "Critical WCAG accessibility violations must be fixed").toBe(0);
  });
}
