import { test, expect } from '@playwright/test';

for (const initialRole of ['customer', 'designer']) {
  test(`Telegram role selection: ${initialRole}`, async ({ page }) => {
    let role = initialRole;
    let updates = 0;
    let fail = true;
    const user = () => ({ id: 'test-user', username: 'Tester', email: 'test@telegram.invalid', role, moderation_status: 'approved', balance: 0, rating: 0, reviews_count: 0 });
    await page.addInitScript(() => {
      const noop = () => {};
      (window as any).Telegram = { WebApp: {
        initData: 'test-data', ready: noop, expand: noop,
        isVersionAtLeast: () => true, setHeaderColor: noop,
        setBackgroundColor: noop, setBottomBarColor: noop,
        BackButton: { show: noop, hide: noop, onClick: noop, offClick: noop },
      } };
    });
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      let data: unknown = [];
      if (path === '/api/auth/telegram') data = { user: user(), access_token: 'test', refresh_token: 'test' };
      if (path === '/api/me') data = user();
      if (path === '/api/me/designer') {
        updates++;
        if (fail) {
          fail = false;
          await route.fulfill({ status: 503, json: { detail: 'Попробуйте снова' } });
          return;
        }
        role = 'designer';
        data = {};
      }
      if (path === '/api/designers/test-user') data = { ...user(), profile: { skills: [], display_name: 'Tester', min_budget: 100, max_budget: 1000 }, portfolio: [] };
      await route.fulfill({ json: data });
    });
    await page.goto('/');
    await expect(page.getByText('Выберите роль', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Продолжить', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Я заказчик' }).click();
    await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
    await expect(page).toHaveURL(/\/designers$/);
    expect(updates).toBe(0);
    await page.reload();
    await expect(page.getByText('Выберите роль', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Я дизайнер' }).click();
    await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
    if (initialRole === 'customer') {
      await expect(page.getByRole('alert')).toHaveText('Попробуйте снова');
      await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
      await expect(page).toHaveURL(/\/profile$/);
      expect(updates).toBe(2);
    } else {
      await expect(page).toHaveURL(/\/orders$/);
      expect(updates).toBe(0);
    }
    await expect(page.getByText('Выберите роль', { exact: true })).toHaveCount(0);
  });
}
