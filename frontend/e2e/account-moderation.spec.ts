import { test, expect } from '@playwright/test';

for (const role of ['customer', 'designer']) {
  test(`Account gate and status refresh: ${role}`, async ({ page }) => {
    await page.route(/\/(avatar|example)\.png$/, route => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGNkYPjPgA0wYRUdtBIAy0MBD1YkjLoAAAAASUVORK5CYII=', 'base64') }));
    let status = 'draft';
    const user = { id: 'applicant', username: 'Applicant', email: 'applicant@example.com', role,
      first_name: 'Test', last_name: 'Applicant', avatar_url: '/avatar.png', balance: 0, rating: 0, reviews_count: 0 };
    await page.addInitScript(user => {
      localStorage.setItem('desgo-auth', JSON.stringify({ state: { user, access_token: 'test', refresh_token: 'test' }, version: 0 }));
    }, user);
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      let json: unknown = [];
      if (path === '/api/me/notifications') json = { topics: [], enabled: false, events: true, new_orders: true, campaigns: false, linked: false, blocked: false };
      if (path === '/api/me') json = { ...user, moderation_status: status, moderation_reason: status === 'rejected' ? 'Уточните описание' : '' };
      if (path === '/api/me/moderation') { status = 'pending'; json = { status }; }
      if (path === '/api/designers/applicant') json = { ...user, profile: { display_name: 'Applicant', bio: 'Professional graphic designer', skills: ['Figma'], min_budget: 100, max_budget: 1000 }, portfolio: [{ id: 'example', file_url: '/example.png', description: 'Example' }] };
      await route.fulfill({ json });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/orders/new');
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByRole('heading', { name: 'Оформите аккаунт' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Новый заказ' })).toHaveCount(0);
    await expect(page.locator('progress')).toHaveAttribute('value', role === 'customer' ? '2' : '4');
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/profile-${role}-mobile.png`, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: `test-results/profile-${role}-desktop.png`, fullPage: true });
    await page.getByLabel('Фамилия', { exact: true }).fill('Applicant updated');
    await expect(page.getByRole('button', { name: 'Отправить аккаунт на модерацию' })).toBeDisabled();
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Отправить аккаунт на модерацию' })).toBeEnabled();
    await page.getByRole('button', { name: 'Отправить аккаунт на модерацию' }).click();
    await expect(page.getByRole('heading', { name: 'Аккаунт на модерации' })).toBeVisible();
    status = 'rejected';
    await page.getByRole('button', { name: 'Проверить статус' }).click();
    await expect(page.getByText('Уточните описание', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Отправить аккаунт на модерацию' }).click();
    await expect(page.getByRole('heading', { name: 'Аккаунт на модерации' })).toBeVisible();
    status = 'approved';
    await page.getByRole('button', { name: 'Проверить статус' }).click();
    await expect(page.getByRole('heading', { name: 'Аккаунт одобрен' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Лента', exact: true }).first()).toBeVisible();
  });
}
