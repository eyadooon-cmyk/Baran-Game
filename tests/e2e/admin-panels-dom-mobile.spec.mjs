import { test, expect } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const sourcePath = resolve(process.cwd(), "index.html");
const panels = [
  "overview", "finance", "users", "payment-gateway", "shamcash-control",
  "visitor-analytics", "ai-inspector", "notifications-center", "financial-support",
  "wallet-finance", "customer-experience", "orders", "baro", "baro-orders",
  "baro-finance", "homscard", "suppliers", "promotions", "loyalty", "security",
  "recovery", "staff-management", "guest-support", "support"
];

test.use({
  browserName: "chromium",
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true
});

test("all 24 admin panel DOM sections render in a free isolated mobile Chromium inspection", async ({ page }, testInfo) => {
  const original = await readFile(sourcePath, "utf8");
  // Keep the repository's real HTML and inline CSS, but do not execute app scripts,
  // authenticate, call Supabase, or touch production data in this structural test.
  const fixture = original
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<link\b(?=[^>]*\brel=["']stylesheet["'])[^>]*>/gi, "")
    .replace(/<link\b(?=[^>]*\brel=["']preload["'])[^>]*>/gi, "");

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
    const metrics = await panel.evaluate(element => {
      const visible = node => {
        const style = getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" &&
          rect.width > 0 && rect.height > 0;
      };
      return {
        headings: [...element.querySelectorAll("h1,h2,h3,h4,[role=heading]")].filter(visible).length,
        controls: [...element.querySelectorAll("button,a[href],input,select,textarea,[role=button],[role=tab]")].filter(visible).length,
        textLength: (element.innerText || "").trim().length,
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth
      };
    });
    expect(metrics.headings, `Admin panel ${id} must have a visible heading`).toBeGreaterThan(0);
    expect(metrics.textLength, `Admin panel ${id} must contain meaningful markup`).toBeGreaterThan(20);
    expect(metrics.scrollWidth, `Admin panel ${id} must not overflow its own mobile width`).toBeLessThanOrEqual(metrics.clientWidth + 4);
    checkedSections.push(id);
    sectionMetrics.push({ id, ...metrics });
  }

  const reportDir = resolve(process.cwd(), "test-results");
  await mkdir(reportDir, { recursive: true });
  await writeFile(resolve(reportDir, "admin-structure-report.json"), JSON.stringify({
    checkedAt: new Date().toISOString(),
    coverageMode: "isolated-static-dom-mobile",
    checkedSections,
    sectionMetrics,
    note: "Chromium inspected the real index.html admin panel markup and inline styles at 390x844. Application scripts, authentication, Supabase, live admin data, and all mutations were intentionally disabled. This verifies DOM structure and mobile layout only; it is not an authenticated live-admin acceptance test."
  }, null, 2));
});
