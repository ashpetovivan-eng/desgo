import { test, expect } from '@playwright/test';

test('regular browser loads without requesting blocked Telegram SDK', async ({page}) => {
  const telegramRequests: string[] = [];
  await page.route('https://telegram.org/**', route => {
    telegramRequests.push(route.request().url());
    return route.abort();
  });
  await page.goto('/');
  await expect(page.getByRole('heading', {name: 'DesGo', exact: true})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Я заказчик', exact: false})).toBeVisible();
  expect(telegramRequests).toEqual([]);
});
