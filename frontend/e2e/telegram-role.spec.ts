import { test, expect } from '@playwright/test';

for (const initialRole of ['customer', 'designer']) {
  test(`Telegram role selection: ${initialRole}`, async ({ page }) => {
    let role = 'customer';
    let selected = false;
    let updates = 0;
    let fail = true;
    const user = () => ({ id: 'test-user', username: 'Tester', email: 'test@telegram.invalid', role, moderation_status: 'approved', role_selected: selected, balance: 0, rating: 0, reviews_count: 0 });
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
      if (path === '/api/me/notifications') data = { topics: [], enabled: false, events: true, new_orders: true, campaigns: false, linked: true, blocked: false };
      if (path === '/api/auth/telegram') data = { user: user(), access_token: 'test', refresh_token: 'test' };
      if (path === '/api/me') data = user();
      if (path === '/api/me/role') {
        updates++;
        if (fail) {
          fail = false;
          await route.fulfill({ status: 503, json: { detail: 'Попробуйте снова' } });
          return;
        }
        role = route.request().postDataJSON().role;
        selected = true;
        data = {};
      }
      if (path === '/api/designers/test-user') data = { ...user(), profile: { skills: [], display_name: 'Tester', min_budget: 100, max_budget: 1000 }, portfolio: [] };
      await route.fulfill({ json: data });
    });
    await page.goto('/');
    await expect(page.getByText('Выберите роль', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Продолжить', exact: true })).toBeDisabled();
    await page.getByRole('button').nth(initialRole === 'customer' ? 0 : 1).click();
    await page.getByRole('button').nth(2).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByRole('button').nth(2).click();
    await expect(page).toHaveURL(/\/profile$/);
    expect(updates).toBe(2);
    await page.reload();
    await expect(page.locator('.profile-grid')).toBeVisible();
    expect(updates).toBe(2);
  });
}
