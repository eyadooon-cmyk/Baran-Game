import { test, expect } from '@playwright/test';

const baseURL = process.env.BARAN_CLUB_ADMIN_URL || 'http://127.0.0.1:4173/prototypes/baran-club/admin.html';

test.describe('BARAN CLUB isolated admin prototype', () => {
  test('renders every section and keeps all navigation local', async ({ page }) => {
    const externalRequests = [];
    page.on('request', request => {
      if (!request.url().startsWith('http://127.0.0.1:4173/')) externalRequests.push(request.url());
    });
    await page.goto(baseURL);
    await expect(page.getByRole('heading', { name: /إدارة BARAN CLUB/ })).toBeVisible();
    for (const [label, heading] of [
      ['الأعضاء', 'دليل الأعضاء التجريبي'],
      ['سياسة المستويات', 'سلم المستويات ومعدلات النقاط'],
      ['سجل النقاط', 'سجل النقاط التجريبي'],
      ['مستحقات الاسترداد', 'مستحقات استرداد النقاط'],
      ['معاينة الاسترداد', 'معاينة أثر الاسترداد'],
      ['بوابات الإطلاق', 'متطلبات ما قبل الإطلاق']
    ]) {
      await page.getByRole('button', { name: label }).click();
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    }
    expect(externalRequests).toEqual([]);
  });

  test('keeps overview totals consistent with the four synthetic member rows', async ({ page }) => {
    await page.goto(baseURL);
    await expect(page.locator('#overview')).toContainText('أعضاء في العينة');
    await expect(page.locator('#overview .club-admin-metric').nth(0)).toContainText('4');
    await expect(page.locator('#overview .club-admin-metric').nth(1)).toContainText('8,195');
    await expect(page.locator('#overview .club-admin-metric').nth(2)).toContainText('105');
    await expect(page.locator('.club-admin-tier-bars')).toContainText('1');
    await expect(page.locator('.club-admin-tier-bars')).toContainText('0');
  });

  test('searches only synthetic member references', async ({ page }) => {
    await page.goto(baseURL);
    await page.getByRole('button', { name: 'الأعضاء' }).click();
    const search = page.getByPlaceholder('مثال: DEMO-1002');
    await search.fill('DEMO-1003');
    await expect(page.locator('#member-rows tr')).toHaveCount(1);
    await expect(page.locator('#member-rows')).toContainText('DEMO-1003');
    await expect(page.locator('#member-rows')).not.toContainText('DEMO-1001');
    await search.fill('NOT-A-REAL-MEMBER');
    await expect(page.locator('#member-rows')).toContainText('لا توجد نتيجة');
  });

  test('calculates refund preview locally with confirmed amounts only', async ({ page }) => {
    await page.goto(baseURL);
    await page.getByRole('button', { name: 'معاينة الاسترداد' }).click();
    await expect(page.locator('#corrected-profit')).toHaveText('$8.00');
    await page.locator('#profit-original').fill('20');
    await page.locator('#customer-refund').fill('7.5');
    await page.locator('#supplier-recovery').fill('2.25');
    await expect(page.locator('#corrected-profit')).toHaveText('$14.75');
    await page.locator('#customer-refund').fill('30');
    await expect(page.locator('#corrected-profit')).toHaveText('-$7.75');
  });

  test('fits mobile viewport without horizontal page overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(baseURL);
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth
    }));
    expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
    expect(dimensions.body).toBeLessThanOrEqual(dimensions.viewport);
    await expect(page.getByRole('button', { name: 'الأعضاء' })).toBeVisible();
  });
});
