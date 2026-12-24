import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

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

  test('shows mathematically correct progress toward the only confirmed Silver threshold', async ({ page }) => {
    await page.goto(baseURL);
    await expect(page.locator('.progress-percent')).toContainText('60');
    const fillWidth = await page.locator('.progress-fill-demo').evaluate(el => getComputedStyle(el).width);
    const trackWidth = await page.locator('.progress-track').evaluate(el => getComputedStyle(el).width);
    expect(Number.parseFloat(fillWidth) / Number.parseFloat(trackWidth)).toBeCloseTo(0.60, 2);
    await expect(page.locator('.progress-top h3')).toContainText('SILVER');
    await expect(page.locator('#tiers .tier-list')).toContainText('10,000 ل.س');
    await expect(page.locator('#tiers .tier-list')).toContainText('قيد التحديد');
    await expect(page.locator('#tiers .tier-list')).not.toContainText('30,000 ل.س');
    await expect(page.locator('#tiers .tier-list')).not.toContainText('75,000 ل.س');
    await expect(page.locator('#tiers .tier-list')).not.toContainText('150,000 ل.س');
    const customerCopy = await page.locator('body').innerText();
    expect(customerCopy).not.toContain('ربح المتجر');
    expect(customerCopy).not.toContain('159.75');
    expect(customerCopy).not.toContain('2.0%');
    expect(customerCopy).not.toContain('2.4%');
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


  test('keeps the new CLUB prototype independent from retired legacy loyalty and store coupons', async () => {
    const sourceFiles = [
      new URL('../../prototypes/baran-club/index.html', import.meta.url),
      new URL('../../prototypes/baran-club/app.js', import.meta.url),
      new URL('../../prototypes/baran-club/admin.js', import.meta.url)
    ];
    const legacyInterfaces = [
      'customer_loyalty',
      'loyalty_transactions',
      'loyalty_tiers',
      'redeem_loyalty_coupon',
      'store_coupons',
      'coupon_redemptions',
      'loyalty-coupons.js'
    ];
    for (const sourceFile of sourceFiles) {
      const source = await readFile(sourceFile, 'utf8');
      for (const legacyInterface of legacyInterfaces) {
        expect(source, sourceFile.pathname + ' must not depend on ' + legacyInterface)
          .not.toContain(legacyInterface);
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


test.describe('BARAN CLUB customer read-state handling (fixture-only)', () => {
  for (const [state, expected] of [
    ['loading', 'جارٍ تحميل بيانات النقاط'],
    ['empty', 'لا توجد حركات نقاط بعد'],
    ['unavailable', 'بيانات النقاط غير متاحة حالياً'],
    ['partial', 'عرض جزئي للبيانات']
  ]) {
    test('renders the '+state+' state without presenting fixture balances as live', async ({ page }) => {
      await page.goto(baseURL + '?demoState=' + state);
      for (const [view, label] of [['home', 'الرئيسية'], ['rewards', 'النقاط'], ['history', 'السجل']]) {
        if (view !== 'home') await page.locator('.bottom-nav').getByRole('button', { name: label }).click();
        const panel=page.locator('#'+view+' [data-customer-state="'+state+'"]');
        await expect(panel).toBeVisible();
        await expect(panel).toContainText(expected);
      }
      await expect(page.locator('#home .stats-grid')).toHaveAttribute('hidden', '');
      await expect(page.locator('#rewards .balance-banner')).toHaveAttribute('hidden', '');
      await expect(page.locator('#history .activity-list')).toHaveAttribute('hidden', '');
      await page.locator('.bottom-nav').getByRole('button', { name: 'المستويات' }).click();
      await expect(page.locator('#tiers .tier-list')).toBeVisible();
      await expect(page.locator('.demo-pill')).toContainText('معاينة حالات الواجهة');
    });
  }

  test('keeps unavailable distinct from a genuine zero balance', async ({ page }) => {
    await page.goto(baseURL + '?demoState=unavailable');
    await expect(page.locator('#rewards [data-customer-state]')).toContainText('لم نعتبر تعذر القراءة رصيداً صفرياً');
    await expect(page.locator('#rewards .balance-banner')).toHaveAttribute('hidden', '');
  });

  test('defaults to the existing approved visual fixture when no state is requested', async ({ page }) => {
    await page.goto(baseURL);
    await expect(page.locator('#home .stats-grid')).not.toHaveAttribute('hidden');
    await page.locator('.bottom-nav').getByRole('button', { name: 'النقاط' }).click();
    await expect(page.locator('#rewards .balance-banner')).not.toHaveAttribute('hidden');
    await page.locator('.bottom-nav').getByRole('button', { name: 'السجل' }).click();
    await expect(page.locator('#history .activity-list')).not.toHaveAttribute('hidden');
    await expect(page.locator('[data-customer-state]')).toHaveCount(0);
  });
});
