import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const html = (await readFile(resolve(process.cwd(), "admin-session-acceptance.html"), "utf8"))
  .replaceAll('<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.102.0/dist/umd/supabase.js"></script>', "")
  .replaceAll('<script defer src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script>', "")
  .replaceAll('<script defer src="./admin-session-acceptance.js"></script>', "")
  .replace(/<link rel="stylesheet" href="[^"]+">/g, "");
const clientSource = await readFile(resolve(process.cwd(), "admin-session-acceptance.js"), "utf8");

async function openAcceptancePage(page, isAdmin = true) {
  await page.setContent(html);
  await page.evaluate((admin) => {
    const calls = [];
    let session = null;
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
            if (!admin) return { data: null, error: { message: "403 administrator access required" } };
            return { data: { success: true, controls: [{ scope: "store" }, { scope: "supplier" }] }, error: null };
          }
        }
      })
    };
  }, isAdmin);
  await page.addScriptTag({ content: clientSource });
}

test.describe("isolated read-only admin session acceptance page", () => {
  test("passes the Turnstile token to Supabase and invokes only the read-only snapshot", async ({ page }) => {
    await openAcceptancePage(page, true);
    await expect(page.locator("#submit")).toBeDisabled();
    await page.locator("#email").fill("admin@example.invalid");
    await page.locator("#password").fill("not-a-real-password");
    await expect(page.locator("#submit")).toBeEnabled();
    await page.locator("#submit").click();
    await expect(page.locator("#status")).toContainText("نجح فحص جلسة الإدارة");
    await expect(page.locator("#status")).toContainText("مفاتيح التحكم المقروءة: 2");
    const calls = await page.evaluate(() => window.__acceptanceCalls);
    expect(calls).toEqual([{ action: "snapshot" }]);
    const signInArgs = await page.evaluate(() => window.__signInArgs);
    expect(signInArgs.options.captchaToken).toBe("mock-turnstile-token");
    await expect(page.locator("button")).toHaveCount(2);
    await expect(page.locator("#submit")).toBeHidden();
    await expect(page.locator("#logout")).toBeVisible();
  });

  test("does not claim admin acceptance when the server rejects the account", async ({ page }) => {
    await openAcceptancePage(page, false);
    await page.locator("#email").fill("not-admin@example.invalid");
    await page.locator("#password").fill("not-a-real-password");
    await page.locator("#submit").click();
    await expect(page.locator("#status")).toContainText("لم يتم إثبات صلاحية الإدارة");
    await expect(page.locator("#logout")).toBeVisible();
    const calls = await page.evaluate(() => window.__acceptanceCalls);
    expect(calls).toEqual([{ action: "snapshot" }]);
    const signInArgs = await page.evaluate(() => window.__signInArgs);
    expect(signInArgs.options.captchaToken).toBe("mock-turnstile-token");
  });
});
