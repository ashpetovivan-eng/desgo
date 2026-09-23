import { test, expect } from '@playwright/test';

test('channel gate verifies subscription and keeps existing orders accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const user = { id: 'channel-user', username: 'Customer', role: 'customer', moderation_status: 'approved', role_selected: true, balance: 0 };
  await page.addInitScript(user => localStorage.setItem('desgo-auth', JSON.stringify({ state: { user, access_token: 'test', refresh_token: 'test' }, version: 0 })), user);
  let subscribed = false;
  let checks = 0;
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path === '/api/me') json = user;
    if (path === '/api/me/channel' || path === '/api/me/channel/check') {
      if (path.endsWith('/check')) { checks++; subscribed = checks > 1; }
      json = { required: true, subscribed, linked: true, channel: '@steelz_design', url: 'https://t.me/steelz_design' };
    }
    return route.fulfill({ json });
  });
  await page.goto('/orders');
  await expect(page.getByRole('heading', { name: 'Подпишитесь, чтобы начать работу' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Подписаться на канал' })).toHaveAttribute('href', 'https://t.me/steelz_design');
  await page.screenshot({ path: 'test-results/channel-mobile.png', fullPage: true });
  await page.getByRole('link', { name: 'Перейти к моим заказам' }).click();
  await expect(page.getByRole('heading', { name: 'Мои заказы', exact: true })).toBeVisible();
  await page.goto('/orders');
  await page.getByRole('button', { name: 'Проверить подписку' }).click();
  await expect(page.getByText(/Подписка пока не найдена/)).toBeVisible();
  await page.getByRole('button', { name: 'Проверить подписку' }).click();
  await expect(page.getByRole('heading', { name: 'Лента заказов', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('referral profile shows levels, personal link and credited bonus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const user = { id: 'ref-user', email: 'ref@telegram.invalid', username: 'Inviter', role: 'customer', moderation_status: 'approved', role_selected: true, balance: 15, first_name: 'Test', last_name: 'User', avatar_url: '', rating: 0, reviews_count: 0 };
  await page.addInitScript(user => localStorage.setItem('desgo-auth', JSON.stringify({ state: { user, access_token: 'test', refresh_token: 'test' }, version: 0 })), user);
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path === '/api/me') json = user;
    if (path === '/api/me/channel') json = { required: true, subscribed: true, linked: true, channel: '@steelz_design', url: 'https://t.me/steelz_design' };
    if (path === '/api/me/notifications') json = { topics: [], enabled: false, new_orders: true, events: true, campaigns: false, linked: true, blocked: false };
    if (path === '/api/me/referrals') json = { link: 'https://t.me/DesGo_robot?startapp=ref_abc', invited: 8, active: 5, percent: 10, earned: 15, levels: [{active:1,percent:5},{active:5,percent:10},{active:15,percent:15},{active:30,percent:20}], history: [{id:'reward',amount:15,percent:10,created_at:'2026-09-23T12:00:00'}] };
    return route.fulfill({ json });
  });
  await page.goto('/profile');
  await expect(page.getByLabel('Ваша ссылка')).toHaveValue('https://t.me/DesGo_robot?startapp=ref_abc');
  await expect(page.getByText('До уровня 15% — ещё 10 активных приглашённых.')).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Последние начисления'})).toBeVisible();
  await page.locator('.referral-panel').screenshot({ path: 'test-results/referrals-mobile.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
