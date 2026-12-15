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
    const identityResponse = await page.request.get(new URL("/__baran_build", baseURL).toString());
    expect(identityResponse.status(), "The tested deployment must expose its build identity").toBe(200);
    const deploymentIdentity = await identityResponse.json();
    expect(deploymentIdentity.commit, "The tested preview must match the exact PR commit").toBe(process.env.BARAN_EXPECTED_SHA);
    expect(deploymentIdentity.branch, "The tested preview must match the exact PR branch").toBe(process.env.BARAN_EXPECTED_BRANCH);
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

    await page.addInitScript(() => {
      const metrics = window.__baranPerformance = { lcp: 0, cls: 0, shifts: [], longTaskCount: 0, longTaskDuration: 0 };
      try {
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) metrics.lcp = Math.max(metrics.lcp, entry.startTime || 0);
        }).observe({ type: "largest-contentful-paint", buffered: true });
      } catch {}
      try {
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) {
            if (entry.hadRecentInput) continue;
            metrics.cls += entry.value || 0;
            metrics.shifts.push({
              value: Number((entry.value || 0).toFixed(4)),
              startTimeMs: Number((entry.startTime || 0).toFixed(1)),
              sources: (entry.sources || []).slice(0, 5).map(source => {
                const node = source.node;
                return {
                  tag: node?.tagName?.toLowerCase() || null,
                  id: node?.id || null,
                  className: typeof node?.className === "string" ? node.className.slice(0, 120) : null,
                  previousRect: source.previousRect ? {
                    x: Number(source.previousRect.x.toFixed(1)),
                    y: Number(source.previousRect.y.toFixed(1)),
                    width: Number(source.previousRect.width.toFixed(1)),
                    height: Number(source.previousRect.height.toFixed(1))
                  } : null,
                  currentRect: source.currentRect ? {
                    x: Number(source.currentRect.x.toFixed(1)),
                    y: Number(source.currentRect.y.toFixed(1)),
                    width: Number(source.currentRect.width.toFixed(1)),
                    height: Number(source.currentRect.height.toFixed(1))
                  } : null
                };
              })
            });
          }
        }).observe({ type: "layout-shift", buffered: true });
      } catch {}
      try {
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) {
            metrics.longTaskCount++;
            metrics.longTaskDuration += entry.duration || 0;
          }
        }).observe({ type: "longtask", buffered: true });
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
        smallTargetDetails: smallTargets.slice(0, 20).map(element => {
          const rect = element.getBoundingClientRect();
          return {
            tag: element.tagName.toLowerCase(),
            id: element.id || null,
            className: typeof element.className === "string" ? element.className.slice(0, 120) : null,
            role: element.getAttribute("role"),
            label: (element.getAttribute("aria-label") || element.getAttribute("title") || element.textContent || "").trim().slice(0, 60),
            width: Number(rect.width.toFixed(1)),
            height: Number(rect.height.toFixed(1))
          };
        }),
        brokenImages: [...document.images].filter(image => image.complete && image.naturalWidth === 0 && !!image.currentSrc).length,
        visibleImages: [...document.images].filter(visible).length,
        visibleHeadings: [...document.querySelectorAll("h1,h2,h3,h4,[role=heading]")].filter(visible).length
      };
    });

    const drawerKeyboard = { tested: false, initialInert: false, opensWithoutInert: false, closeButtonReceivesFocus: false, escapeCloses: false, focusReturnsToToggle: false, focusTrapWorks: false, ariaHiddenFocusViolationsWhenOpen: 0, criticalViolationsWhenOpen: 0, seriousViolationsWhenOpen: 0 };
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
      drawerKeyboard.criticalViolationsWhenOpen = openDrawerAxe.violations.filter(item => item.impact === "critical").length;
      drawerKeyboard.seriousViolationsWhenOpen = openDrawerAxe.violations.filter(item => item.impact === "serious").length;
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
    expect(drawerKeyboard.criticalViolationsWhenOpen, "The open drawer must not have critical accessibility violations").toBe(0);
    expect(drawerKeyboard.seriousViolationsWhenOpen, "The open drawer must not have serious accessibility violations").toBe(0);

    await page.waitForTimeout(800);
    const performanceMetrics = await page.evaluate(() => {
      const navigation = performance.getEntriesByType("navigation")[0];
      const resources = performance.getEntriesByType("resource");
      const totals = { scripts: 0, stylesheets: 0, images: 0, fonts: 0, other: 0, totalTransferBytes: 0 };
      const largestResources = resources.map(entry => {
        const path = (() => { try { return new URL(entry.name).pathname; } catch { return ""; } })();
        const kind = /\.(?:m?js)$/i.test(path) ? "scripts" :
          /\.css$/i.test(path) ? "stylesheets" :
          /\.(?:png|jpe?g|webp|svg|gif|avif)$/i.test(path) ? "images" :
          /\.(?:woff2?|ttf|otf)$/i.test(path) ? "fonts" : "other";
        const bytes = entry.transferSize || 0;
        totals[kind] += bytes;
        totals.totalTransferBytes += bytes;
        return { path, kind, transferBytes: bytes, durationMs: Number((entry.duration || 0).toFixed(1)) };
      }).sort((a, b) => b.transferBytes - a.transferBytes).slice(0, 10);
      return {
        navigation: navigation ? {
          responseStartMs: Number(navigation.responseStart.toFixed(1)),
          domContentLoadedMs: Number(navigation.domContentLoadedEventEnd.toFixed(1)),
          loadEventMs: Number(navigation.loadEventEnd.toFixed(1)),
          transferBytes: navigation.transferSize || 0
        } : null,
        webVitals: {
          largestContentfulPaintMs: Number((window.__baranPerformance?.lcp || 0).toFixed(1)),
          cumulativeLayoutShift: Number((window.__baranPerformance?.cls || 0).toFixed(4)),
          layoutShiftSources: (window.__baranPerformance?.shifts || []).slice(0, 20),
          longTaskCount: window.__baranPerformance?.longTaskCount || 0,
          longTaskDurationMs: Number((window.__baranPerformance?.longTaskDuration || 0).toFixed(1))
        },
        resourceTotals: totals,
        largestResources,
        budgetMode: "report-only; thresholds require stable production baselines"
      };
    });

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
      pagePath: new URL(page.url()).pathname,
      deployment: {
        commit: deploymentIdentity.commit,
        branch: deploymentIdentity.branch
      },
      httpStatus: response.status(),
      layout,
      accessibility,
      performance: performanceMetrics,
      drawerKeyboard,
      pageErrors,
      failedLocalAssets,
      privacy: "Public storefront only. No account data, customer records, form values, balances, or orders were read."
    }, null, 2));

    expect(layout.horizontalOverflow, "The page must not overflow horizontally").toBe(false);
    expect(layout.brokenImages, "The page must not contain broken images").toBe(0);
    expect(layout.targetsBelow24px, "Visible interactive targets must meet the 24px minimum size").toBe(0);
    expect(pageErrors, "The page must not throw uncaught JavaScript errors").toEqual([]);
    expect(failedLocalAssets, "Same-origin assets must load successfully").toEqual([]);
    expect(accessibility.criticalCount, "Critical WCAG accessibility violations must be fixed").toBe(0);
    expect(accessibility.seriousCount, "Serious WCAG accessibility violations must be fixed").toBe(0);
    expect(performanceMetrics.webVitals.cumulativeLayoutShift, "Cumulative layout shift must remain within the 0.1 good threshold").toBeLessThanOrEqual(0.1);
  });
}

test("returning from Free Fire restores the compact reference homepage, not the legacy four-card hub", async ({ page }) => {
  await page.goto(baseURL, { waitUntil: "domcontentloaded", timeout: 60000 });
  await expect(page.locator("#home")).toBeVisible({ timeout: 30000 });
  await page.evaluate(() => window.showSection("freeFireStore", null));
  await expect(page.locator("#freeFireStore")).toBeVisible();
  const backButton = page.locator("#sectionBackButton");
  await expect(backButton).toBeVisible();
  await backButton.click();
  await expect(page.locator("#home .baran-reference-hero")).toBeVisible();
  await expect(page.locator("#home .baran-ref-category-grid")).toBeVisible();
  await expect(page.locator("#home .baran-home-featured-grid")).toBeVisible();
  await expect(page.locator("#games .baran-auto-category-grid")).toBeHidden();
  const categoryColumns = await page.locator("#home .baran-ref-category-grid").evaluate(element =>
    getComputedStyle(element).gridTemplateColumns.split(" ").length
  );
  expect(categoryColumns).toBe(4);
});

