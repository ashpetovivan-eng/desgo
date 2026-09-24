import { test, expect } from '@playwright/test';

test('specializations, Telegram consent and notification preferences persist', async ({ page }) => {
  const user = { id: 'executor', username: 'Executor', email: 'executor@telegram.invalid', role: 'designer', role_selected: true, moderation_status: 'approved', balance: 0 };
  let pref = { user_id: user.id, topics: [] as string[], enabled: false, new_orders: true, events: true, campaigns: false, linked: true, blocked: false };
  let tests = 0;
  await page.addInitScript(() => {
    const noop = () => {};
    (window as any).Telegram = { WebApp: { initData: 'signed-test', ready: noop, expand: noop,
      isVersionAtLeast: () => true, setHeaderColor: noop, setBackgroundColor: noop,
      requestWriteAccess: (callback: (accepted: boolean) => void) => callback(true),
      BackButton: { show: noop, hide: noop, onClick: noop, offClick: noop } } };
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path === '/api/auth/telegram') json = { user, access_token: 'test', refresh_token: 'test' };
    if (path === '/api/me') json = user;
    if (path === '/api/designers/executor') json = { ...user, profile: { display_name: 'Executor', bio: 'Test executor profile', skills: ['Python'], min_budget: 100, max_budget: 1000 }, portfolio: [] };
    if (path === '/api/specializations') json = [{ id: 'python', name: 'Python-разработка', categories: ['coding'] }];
    if (path === '/api/me/notifications') {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON();
        expect(body.user_id).toBeUndefined();
        pref = { ...pref, ...body };
      }
      json = pref;
    }
    if (path === '/api/me/notifications/test') { tests++; json = { ok: true }; }
    await route.fulfill({ json });
  });
  await page.goto('/profile');
  await expect(page.getByLabel('Навыки через запятую')).toHaveCount(0);
  await expect(page.getByLabel('Никнейм исполнителя')).toHaveValue('Executor');
  await page.locator('#specializations').getByRole('button', { name: 'Python-разработка', exact: true }).click();
  await page.getByRole('button', { name: 'Сохранить специализации', exact: true }).click();
  await expect(page.getByText('Специализации сохранены', { exact: true })).toBeVisible();
  await page.getByLabel('Новости и рассылки DesGo (по желанию)', { exact: true }).check();
  await page.getByRole('button', { name: 'Сохранить настройки уведомлений' }).click();
  await expect(page.getByText('Настройки сохранены', { exact: true })).toBeVisible();
  expect(pref.topics).toEqual(['python']);
  expect(pref.enabled).toBe(false);
  await page.getByRole('button', { name: 'Разрешить сообщения от бота' }).click();
  await expect(page.getByText('Сообщения бота подключены', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Отправить мне проверочное сообщение' }).click();
  await expect.poll(() => tests).toBe(1);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Python-разработка', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Отключить все сообщения бота' }).click();
  await expect(page.getByText('Все сообщения бота отключены', { exact: true })).toBeVisible();
  expect(pref.enabled).toBe(false);
});

test('broadcast needs draft preview and explicit send confirmation', async ({ page }) => {
  const user = { id: 'admin', username: 'Admin', email: 'admin@example.com', role: 'superadmin', balance: 0 };
  let rows: any[] = [];
  let sends = 0;
  await page.addInitScript(user => localStorage.setItem('desgo-auth', JSON.stringify({ state: { user, access_token: 'test', refresh_token: 'test' }, version: 0 })), user);
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path === '/api/me') json = user;
    if (path === '/api/admin/stats') json = { users: 2, orders: 0, turnover: 0, commission: 0, escrow: 0 };
    if (path === '/api/admin/broadcasts') {
      if (route.request().method() === 'POST') {
        const row = { ...route.request().postDataJSON(), id: 'draft', status: 'draft', recipients: 2, counts: {}, created_at: '2026-09-23T12:00:00' };
        rows = [row]; json = row;
      } else json = rows;
    }
    if (path.endsWith('/send')) { sends++; rows[0].status = 'queued'; rows[0].counts = { pending: 2 }; json = { ok: true }; }
    if (path.endsWith('/cancel')) { rows[0].status = 'cancelled'; rows[0].counts = { skipped: 2 }; json = { ok: true }; }
    await route.fulfill({ json });
  });
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Рассылки', exact: true }).click();
  await page.getByLabel('Текст сообщения', { exact: true }).fill('Новости платформы');
  await page.getByRole('button', { name: 'Создать черновик и посмотреть' }).click();
  await expect(page.getByRole('heading', { name: 'Предпросмотр рассылки' })).toBeVisible();
  expect(sends).toBe(0);
  await page.getByRole('button', { name: 'Подтвердить отправку подписчикам' }).click();
  await expect.poll(() => sends).toBe(1);
  await page.getByRole('button', { name: 'Остановить / отменить' }).click();
  await expect(page.getByText(/Остановлена/)).toBeVisible();
});
