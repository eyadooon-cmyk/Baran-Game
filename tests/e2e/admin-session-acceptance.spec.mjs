import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const html = (await readFile(resolve(process.cwd(), "admin-session-acceptance.html"), "utf8"))
  .replaceAll('<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.102.0/dist/umd/supabase.js"></script>', "")
  .replaceAll('<script defer src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script>', "")
  .replaceAll('<script defer src="./admin-session-acceptance.js"></script>', "")
  .replace(/<link rel="stylesheet" href="[^"]+">/g, "");
const clientSource = await readFile(resolve(process.cwd(), "admin-session-acceptance.js"), "utf8");

async function openAcceptancePage(page, mode = "admin") {
  await page.setContent(html);
  await page.evaluate((responseMode) => {
    const calls = [];
    let session = null;
    const completeControls = Array.from({ length: 60 }, (_, index) => ({
      scope: ["store", "supplier", "game", "product"][index % 4],
      scope_key: `test-${index}`,
      enabled: index % 2 === 0
    }));
    window.__acceptanceCalls = calls;
    window.__signInArgs = null;
    window.turnstile = {
      render: (_selector, options) => {
        options.callback("mock-turnstile-token");
        return "mock-widget";
      },
      reset: () => {}
    };
    window.supabase = {
      createClient: () => ({
        auth: {
          getSession: async () => ({ data: { session }, error: null }),
          getUser: async () => ({ data: { user: session ? { id: "admin-test-user" } : null }, error: null }),
          signInWithPassword: async (args) => {
            window.__signInArgs = args;
            session = { access_token: "mock-token" };
            return { data: { session }, error: null };
          },
          signOut: async () => { session = null; return { error: null }; }
        },
        functions: {
          invoke: async (_name, { body }) => {
            calls.push(body);
            if (body.action !== "snapshot") throw new Error("Non-read-only action attempted");
            if (responseMode === "non-admin") return { data: null, error: { message: "403 administrator access required" } };
            if (responseMode === "missing") return { data: { success: true }, error: null };
            if (responseMode === "empty") return { data: { success: true, controls: [] }, error: null };
            if (responseMode === "short") return { data: { success: true, controls: completeControls.slice(0, 59) }, error: null };
            if (responseMode === "malformed") {
              const malformed = completeControls.slice();
              malformed[12] = { scope: "unexpected", scope_key: "", enabled: "yes" };
              return { data: { success: true, controls: malformed }, error: null };
            }
            return { data: { success: true, controls: completeControls }, error: null };
          }
        }
      })
    };
  }, mode);
  await page.addScriptTag({ content: clientSource });
}

async function submitLogin(page, email = "admin@example.invalid") {
  await page.locator("#email").fill(email);
  await page.locator("#password").fill("not-a-real-password");
  await page.locator("#submit").click();
}

test.describe("isolated read-only admin session acceptance page", () => {
  test("accepts a complete admin snapshot and invokes only the read-only action", async ({ page }) => {
    await openAcceptancePage(page);
    await submitLogin(page);
    await expect(page.locator("#status")).toContainText("نجح فحص جلسة الإدارة");
    await expect(page.locator("#status")).toContainText("مفاتيح التحكم المقروءة: 60");
    const successMessage = await page.locator("#status").textContent();
    expect(successMessage).toContain("\n");
    expect(successMessage).not.toContain("\\n");
    expect(await page.evaluate(() => window.__acceptanceCalls)).toEqual([{ action: "snapshot" }]);
    expect((await page.evaluate(() => window.__signInArgs)).options.captchaToken).toBe("mock-turnstile-token");
    await expect(page.locator("button")).toHaveCount(2);
    await expect(page.locator("#submit")).toBeHidden();
    await expect(page.locator("#logout")).toBeVisible();
  });

  test("rejects a non-admin account", async ({ page }) => {
    await openAcceptancePage(page, "non-admin");
    await submitLogin(page, "not-admin@example.invalid");
    await expect(page.locator("#status")).toContainText("لم يتم إثبات صلاحية الإدارة");
    await expect(page.locator("#status")).not.toContainText("نجح فحص جلسة الإدارة");
    expect(await page.evaluate(() => window.__acceptanceCalls)).toEqual([{ action: "snapshot" }]);
  });

  for (const mode of ["missing", "empty", "short", "malformed"]) {
    test(`fails closed for ${mode} snapshot data`, async ({ page }) => {
      await openAcceptancePage(page, mode);
      await submitLogin(page);
      await expect(page.locator("#status")).toContainText("لم يتم إثبات صلاحية الإدارة");
      await expect(page.locator("#status")).toContainText("استجابة صلاحيات ناقصة أو غير صالحة");
      const failureMessage = await page.locator("#status").textContent();
      expect(failureMessage).toContain("\n");
      expect(failureMessage).not.toContain("\\n");
      await expect(page.locator("#status")).not.toContainText("نجح فحص جلسة الإدارة");
      expect(await page.evaluate(() => window.__acceptanceCalls)).toEqual([{ action: "snapshot" }]);
    });
  }
});
