import { test, expect } from '@playwright/test';

const baseURL = process.env.BARAN_CLUB_CUSTOMER_URL || 'http://127.0.0.1:4173/prototypes/baran-club/index.html';

test.describe('BARAN CLUB customer prototype', () => {
  test('navigates through all four views using local demo data only', async ({ page }) => {
    const externalRequests = [];
    page.on('request', request => {
      if (!request.url().startsWith('http://127.0.0.1:4173/')) externalRequests.push(request.url());
    });
    await page.goto(baseURL);
    await expect(page.getByRole('heading', { name: /أهلاً بك في BARAN CLUB/ })).toBeVisible();
    await expect(page.locator('.demo-pill')).toContainText('تجربة ببيانات وهمية');

    for (const [label, view, heading] of [
      ['النقاط', 'rewards', 'نقاطك'],
      ['المستويات', 'tiers', 'ارتقِ'],
      ['السجل', 'history', 'سجل']
    ]) {
      await page.locator('.bottom-nav').getByRole('button', { name: label }).click();
      await expect(page.locator('#' + view)).toHaveClass(/active/);
      await expect(page.locator('#' + view).getByRole('heading', { name: new RegExp(heading) })).toBeVisible();
      await expect(page.locator('.view.active')).toHaveCount(1);
    }
    await expect(page.locator('#tiers')).toContainText('DIAMOND VIP');
    await expect(page.locator('#rewards')).toContainText('استبدال النقاط بقسائم غير متاح حالياً');
    await expect(page.locator('#history')).toContainText('بيانات وهمية');
    expect(externalRequests).toEqual([]);
  });

  test('shows mathematically correct progress from $420 toward the $750 Platinum threshold', async ({ page }) => {
    await page.goto(baseURL);
    await expect(page.locator('.progress-percent')).toContainText('56');
    const fillWidth = await page.locator('.progress-fill-demo').evaluate(el => getComputedStyle(el).width);
    const trackWidth = await page.locator('.progress-track').evaluate(el => getComputedStyle(el).width);
    expect(Number.parseFloat(fillWidth) / Number.parseFloat(trackWidth)).toBeCloseTo(0.56, 2);
    await expect(page.locator('.progress-top h3')).toContainText('$330');
  });

  test('keeps every view within common mobile widths', async ({ page }) => {
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(baseURL);
      for (const view of ['home', 'rewards', 'tiers', 'history']) {
        if (view !== 'home') {
          await page.locator('.bottom-nav').getByRole('button', {
            name: view === 'rewards' ? 'النقاط' : view === 'tiers' ? 'المستويات' : 'السجل'
          }).click();
        }
        const dimensions = await page.evaluate(() => ({
          viewport: document.documentElement.clientWidth,
          document: document.documentElement.scrollWidth,
          body: document.body.scrollWidth
        }));
        expect(dimensions.document, width + 'px ' + view + ' document overflow').toBeLessThanOrEqual(dimensions.viewport);
        expect(dimensions.body, width + 'px ' + view + ' body overflow').toBeLessThanOrEqual(dimensions.viewport);
      }
    }
  });

  test('does not expose a live coupon redemption action', async ({ page }) => {
    await page.goto(baseURL);
    await page.locator('.bottom-nav').getByRole('button', { name: 'النقاط' }).click();
    await expect(page.getByText(/استبدال النقاط بقسائم غير متاح حالياً/)).toBeVisible();
    await expect(page.locator('#rewards button, #rewards [role="button"]')).toHaveCount(0);
  });
});
