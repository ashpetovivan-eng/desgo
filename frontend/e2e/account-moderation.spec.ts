import { test, expect } from '@playwright/test';

for (const role of ['customer', 'designer']) {
  test(`Account gate and status refresh: ${role}`, async ({ page }) => {
    let status = 'draft';
    const user = { id: 'applicant', username: 'Applicant', email: 'applicant@example.com', role,
      first_name: '', last_name: '', avatar_url: '', balance: 0, rating: 0, reviews_count: 0 };
    await page.addInitScript(user => {
      localStorage.setItem('desgo-auth', JSON.stringify({ state: { user, access_token: 'test', refresh_token: 'test' }, version: 0 }));
    }, user);
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      let json: unknown = [];
      if (path === '/api/me') json = { ...user, moderation_status: status, moderation_reason: status === 'rejected' ? 'Уточните описание' : '' };
      if (path === '/api/me/moderation') { status = 'pending'; json = { status }; }
      if (path === '/api/designers/applicant') json = { ...user, profile: { display_name: 'Applicant', bio: '', skills: [], min_budget: 100, max_budget: 1000 }, portfolio: [] };
      await route.fulfill({ json });
    });
    await page.goto('/orders/new');
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByRole('heading', { name: 'Оформите аккаунт' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Новый заказ' })).toHaveCount(0);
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
