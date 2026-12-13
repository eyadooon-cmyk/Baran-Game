import { test, expect } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { ADMIN_PANEL_IDS } from "./admin-panel-registry.mjs";

const sourcePath = resolve(process.cwd(), "index.html");
const panels = ADMIN_PANEL_IDS;

test.use({
  browserName: "chromium",
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true
});

test("all 24 admin panel DOM sections render in a free isolated mobile Chromium inspection", async ({ page }, testInfo) => {
  const original = await readFile(sourcePath, "utf8");
  // Inline the repository's real local CSS while disabling scripts and remote styles.
  const stylesheetLinks = [...original.matchAll(/<link\b(?=[^>]*\brel=["']stylesheet["'])[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)];
  const localCss = [];
  for (const match of stylesheetLinks) {
    const href = match[1];
    if (/^(https?:)?\/\//i.test(href)) continue;
    const cssUrl = new URL(href, "https://baran-game.pages.dev/");
    const cssPath = resolve(process.cwd(), decodeURIComponent(cssUrl.pathname.replace(/^\/+/, "")));
    localCss.push(await readFile(cssPath, "utf8"));
  }
  // Include the authorized-loader admin-only remediation stylesheet in this isolated DOM test.
  localCss.push(await readFile(resolve(process.cwd(), "admin-visual-audit-remediation.css"), "utf8"));
  const fixture = original
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<link\b(?=[^>]*\brel=["']stylesheet["'])[^>]*>/gi, "")
    .replace(/<link\b(?=[^>]*\brel=["']preload["'])[^>]*>/gi, "")
    .replace("</head>", "<style>" + localCss.join("\n") + "</style></head>");

  await page.setContent(fixture, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    const boot = document.getElementById("sessionBoot");
    if (boot) boot.style.setProperty("display", "none", "important");
    const admin = document.getElementById("admin");
    if (!admin) throw new Error("Admin root #admin is missing from index.html");
    // Reveal the containing app shell as well; in production it is hidden until auth completes.
    for (let node = admin; node && node !== document.body; node = node.parentElement) {
      node.classList?.remove("hidden");
      if ("hidden" in node) node.hidden = false;
      if (getComputedStyle(node).display === "none") node.style.setProperty("display", "block", "important");
    }
    admin.style.setProperty("display", "block", "important");
    admin.style.setProperty("visibility", "visible", "important");
  });

  const root = page.locator("#admin");
  await expect(root).toBeVisible();

  const actual = await root.locator(".admin-subpanel[data-admin-panel]").evaluateAll(nodes =>
    nodes.map(node => node.getAttribute("data-admin-panel"))
  );
  expect(actual.length, "The source must contain exactly 24 admin panels").toBe(24);
  expect(new Set(actual).size, "Admin panel identifiers must be unique").toBe(24);
  expect([...actual].sort()).toEqual([...panels].sort());

  const checkedSections = [];
  const sectionMetrics = [];
  const screenshotEvidence = [];
  const accessibilityEvidence = [];
  const screenshotDir = resolve(process.cwd(), "artifacts", "admin-panels-mobile");
  await mkdir(screenshotDir, { recursive: true });
  for (const id of panels) {
    const panel = root.locator(`.admin-subpanel[data-admin-panel="${id}"]`);
    await root.locator(".admin-subpanel[data-admin-panel]").evaluateAll((nodes, activeId) => {
      for (const node of nodes) {
        const active = node.getAttribute("data-admin-panel") === activeId;
        node.classList.toggle("hidden", !active);
        node.hidden = !active;
        node.style.setProperty("display", active ? "block" : "none", "important");
      }
    }, id);

    await expect(panel, `Admin panel ${id} should be visible in the isolated mobile DOM`).toBeVisible();
    const bottomClearance = await page.locator("#appShell > main").evaluate(node => {
      const matched = [];
      const visit = rules => {
        for (const rule of rules) {
          if (rule.cssRules) {
            try {
              if (!rule.conditionText || matchMedia(rule.conditionText).matches) visit(rule.cssRules);
            } catch {}
            continue;
          }
          if (!rule.selectorText || !rule.style) continue;
          let applies = false;
          try { applies = node.matches(rule.selectorText); } catch {}
          if (!applies) continue;
          for (const property of ["padding", "padding-bottom"]) {
            const value = rule.style.getPropertyValue(property);
            if (value) matched.push({
              selector: rule.selectorText,
              property,
              value,
              important: rule.style.getPropertyPriority(property)
            });
          }
        }
      };
      for (const sheet of document.styleSheets) {
        try { visit(sheet.cssRules); } catch {}
      }
      const style = getComputedStyle(node);
      return {
        value: Number.parseFloat(style.paddingBottom) || 0,
        inline: node.getAttribute("style") || "",
        adminPanelVisible: !!document.querySelector("#admin .admin-subpanel:not(.hidden):not([hidden])"),
        matched
      };
    });
    expect(
      bottomClearance.value,
      "The active admin workspace must reserve at least 112px above the fixed customer bottom nav. Cascade: " +
        JSON.stringify(bottomClearance)
    ).toBeGreaterThanOrEqual(112);
    const metrics = await panel.evaluate(element => {
      const rendered = node => {
        // Ignore controls hidden by any ancestor or inside a collapsed <details>.
        for (let current = node; current && current !== element.parentElement; current = current.parentElement) {
          const style = getComputedStyle(current);
          if (style.display === "none" || style.visibility === "hidden" ||
              style.visibility === "collapse" || current.hidden) return false;
          if (current.tagName === "DETAILS" && !current.open) {
            const summary = current.querySelector(":scope > summary");
            if (!summary || !summary.contains(node)) return false;
          }
          if (current === element) break;
        }
        return true;
      };
      const visible = node => {
        const rect = node.getBoundingClientRect();
        return rendered(node) && rect.width > 0 && rect.height > 0;
      };
      const tapTargetFor = node => {
        if (node.matches('input[type="checkbox"],input[type="radio"]')) {
          const labels = node.labels ? [...node.labels] : [];
          const largeLabel = labels.find(label => {
            const rect = label.getBoundingClientRect();
            return rendered(label) && rect.width >= 44 && rect.height >= 44;
          });
          if (largeLabel) return largeLabel;
        }
        return node;
      };
      return {
        headings: [...element.querySelectorAll("h1,h2,h3,h4,[role=heading]")].filter(visible).length,
        controls: [...element.querySelectorAll("button,a[href],input,select,textarea,[role=button],[role=tab]")].filter(visible).length,
        textLength: (element.innerText || "").trim().length,
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        zeroSizeInteractive: [...element.querySelectorAll("button,a[href],input,select,textarea,[role=button],[role=tab]")].filter(rendered).filter(node => {
          const rect = node.getBoundingClientRect();
          return rect.width < 1 || rect.height < 1;
        }).length,
        smallTapTargets: [...element.querySelectorAll("button,a[href],input,select,textarea,[role=button],[role=tab]")].filter(visible).filter(node => {
          const target = tapTargetFor(node);
          const rect = target.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44);
        }).length,
        smallTapTargetDetails: [...element.querySelectorAll("button,a[href],input,select,textarea,[role=button],[role=tab]")].filter(visible).map(node => {
          const target = tapTargetFor(node);
          const rect = target.getBoundingClientRect();
          return {
            tag: node.tagName.toLowerCase(),
            id: node.id || null,
            className: typeof node.className === "string" ? node.className.slice(0, 120) : null,
            role: node.getAttribute("role"),
            targetTag: target.tagName.toLowerCase(),
            targetClassName: typeof target.className === "string" ? target.className.slice(0, 120) : null,
            label: (node.getAttribute("aria-label") || node.getAttribute("title") || target.textContent || "").trim().slice(0, 60),
            width: Number(rect.width.toFixed(1)),
            height: Number(rect.height.toFixed(1))
          };
        }).filter(item => item.width > 0 && item.height > 0 && (item.width < 44 || item.height < 44)).slice(0, 100),
        brokenImages: [...element.querySelectorAll("img")].filter(img => img.complete && img.naturalWidth === 0 && !!img.currentSrc).length,
        clippedElements: (() => {
          let count = 0;
          const parents = [element, ...element.querySelectorAll("*")].filter(visible);
          for (const parent of parents) {
            const style = getComputedStyle(parent);
            if (!/(hidden|clip)/.test(style.overflowX + " " + style.overflowY)) continue;
            const bounds = parent.getBoundingClientRect();
            for (const child of parent.children) {
              if (!visible(child)) continue;
              const rect = child.getBoundingClientRect();
              const clippedX = /(hidden|clip)/.test(style.overflowX) && (rect.left < bounds.left - 2 || rect.right > bounds.right + 2);
              const clippedY = /(hidden|clip)/.test(style.overflowY) && (rect.top < bounds.top - 2 || rect.bottom > bounds.bottom + 2);
              if (clippedX || clippedY) count++;
            }
          }
          return count;
        })()
      };
    });
    expect(metrics.headings, `Admin panel ${id} must have a visible heading`).toBeGreaterThan(0);
    expect(metrics.textLength, `Admin panel ${id} must contain meaningful markup`).toBeGreaterThan(20);
    expect(metrics.scrollWidth, `Admin panel ${id} must not overflow its own mobile width`).toBeLessThanOrEqual(metrics.clientWidth + 4);
    expect(metrics.zeroSizeInteractive, `Admin panel ${id} must not contain zero-size visible controls`).toBe(0);
    const axe = await new AxeBuilder({ page }).include(`#admin .admin-subpanel[data-admin-panel="${id}"]`).analyze();
    const severeViolations = axe.violations.filter(item => item.impact === "critical" || item.impact === "serious");
    accessibilityEvidence.push({
      id,
      violations: axe.violations.length,
      seriousOrCritical: severeViolations.length,
      rules: axe.violations.map(item => ({
        id: item.id,
        impact: item.impact,
        nodes: item.nodes.length,
        targets: item.nodes.slice(0, 10).map(node => node.target)
      }))
    });
    // Capture the selected panel element itself, never the page viewport.
    await panel.scrollIntoViewIfNeeded();
    const box = await panel.boundingBox();
    expect(box, `Admin panel ${id} must have a measurable screenshot boundary`).not.toBeNull();
    const screenshot = await panel.screenshot({ animations: "disabled" });
    expect(screenshot.subarray(0, 8).toString("hex"), `Admin panel ${id} must produce a valid PNG`).toBe("89504e470d0a1a0a");
    const imageWidth = screenshot.readUInt32BE(16);
    const imageHeight = screenshot.readUInt32BE(20);
    // Chromium rounds fractional CSS bounds to device pixels; allow at most
    // two pixels of rasterization difference while rejecting viewport-sized captures.
    expect(Math.abs(imageWidth - box.width), `Admin panel ${id} screenshot width must match the selected element`).toBeLessThanOrEqual(2);
    expect(Math.abs(imageHeight - box.height), `Admin panel ${id} screenshot height must match the selected element`).toBeLessThanOrEqual(2);
    const sha256 = createHash("sha256").update(screenshot).digest("hex");
    await writeFile(resolve(screenshotDir, `${id}.png`), screenshot);
    screenshotEvidence.push({ id, sha256, width: imageWidth, height: imageHeight, bytes: screenshot.length });
    checkedSections.push(id);
    sectionMetrics.push({ id, ...metrics });
  }

  const uniqueScreenshotHashes = new Set(screenshotEvidence.map(item => item.sha256));
  expect(screenshotEvidence.length, "Exactly one screenshot must be recorded for every admin panel").toBe(24);
  expect(uniqueScreenshotHashes.size, "Every admin panel screenshot must be unique; duplicate captures invalidate visual evidence").toBe(24);

  const reportDir = resolve(process.cwd(), "artifacts");
  await mkdir(reportDir, { recursive: true });
  const totalSmallTapTargets = sectionMetrics.reduce((sum, item) => sum + item.smallTapTargets, 0);
  const totalSevereAccessibilityViolations = accessibilityEvidence.reduce((sum, item) => sum + item.seriousOrCritical, 0);
  await writeFile(resolve(reportDir, "admin-structure-report.json"), JSON.stringify({
    checkedAt: new Date().toISOString(),
    qualitySummary: {
      inspectedPanels: checkedSections.length,
      totalSmallTapTargets,
      panelsWithSmallTapTargets: sectionMetrics.filter(item => item.smallTapTargets > 0).map(item => ({ id: item.id, count: item.smallTapTargets })),
      totalAxeViolations: accessibilityEvidence.reduce((sum, item) => sum + item.violations, 0),
      totalSeriousOrCriticalAccessibilityViolations: totalSevereAccessibilityViolations
    },
    coverageMode: "isolated-static-dom-mobile",
    expectedSections: [...panels],
    checkedSections,
    sectionMetrics,
    screenshotEvidence,
    accessibilityEvidence,
    uniqueScreenshotCount: uniqueScreenshotHashes.size,
    visualEvidence: "One element-scoped 390x844 Chromium PNG per admin panel is saved under artifacts/admin-panels-mobile/. Every image is validated as PNG, its pixel dimensions are matched to the selected panel element, and SHA-256 uniqueness is enforced across all 24 panels. Per-panel metrics include horizontal overflow, zero-size interactive controls, undersized tap targets, broken images, possible clipping by overflow containers, and axe-core accessibility violations.",
    note: "Chromium inspected the real index.html admin panel markup and all local CSS files at 390x844. Application scripts, authentication, Supabase, live admin data, and all mutations were intentionally disabled. This verifies static DOM and mobile visual layout only; it is not an authenticated live-admin acceptance test."
  }, null, 2));

  const touchTargetFailures = sectionMetrics
    .filter(item => item.smallTapTargets > 0)
    .map(item => ({ id: item.id, count: item.smallTapTargets, examples: item.smallTapTargetDetails }));
  expect(touchTargetFailures, "Every visible admin interactive target must be at least 44px; full evidence is saved in admin-structure-report.json").toEqual([]);
  const accessibilityFailures = accessibilityEvidence
    .filter(item => item.seriousOrCritical > 0)
    .map(item => ({ id: item.id, seriousOrCritical: item.seriousOrCritical, rules: item.rules }));
  expect(accessibilityFailures, "All 24 admin panels must have zero serious or critical axe-core violations; full evidence is saved in admin-structure-report.json").toEqual([]);
});
