import { test, expect } from "@playwright/test";
import { submitAccount } from './moderation-setup';

test("admin moderates designer, updates balance and resolves appeal in UI", async ({
  page,
  request,
}) => {
  const stamp = Date.now(),
    base = "http://127.0.0.1:8000/api";
  const reg = async (name: string) => {
    const r = await request.post(`${base}/auth/register`, {
      data: {
        email: `${name}${stamp}@example.com`,
        password: "password123",
        username: name,
      },
    });
    expect(r.ok()).toBeTruthy();
    return r.json();
  };
  const customer = await reg("admincustomer"),
    designer = await reg("admindesigner");
  const ch = { Authorization: `Bearer ${customer.access_token}` },
    dh = { Authorization: `Bearer ${designer.access_token}` };
  await request.put(`${base}/me/designer`, {
    headers: dh,
    data: {
      display_name: `Профиль ${stamp}`,
      bio: "Тест модерации профиля",
      skills: ["Figma"],
    },
  });
  await page.goto("/auth");
  await submitAccount(request, customer);
  await submitAccount(request, designer, true);
  await page.getByLabel("Email", { exact: true }).fill("admin@desgo.ru");
  await page.getByLabel("Пароль", { exact: true }).fill("admin123");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Лента заказов" }),
  ).toBeVisible();
  await page.goto("/admin");
  const card = page
    .locator(".card")
    .filter({
      has: page.getByRole("heading", { name: 'admindesigner · Исполнитель', exact: true }),
    });
  await card.getByRole("button", { name: "Одобрить аккаунт", exact: true }).click();
  await page.locator('.card').filter({ has: page.getByRole('heading', { name: 'admincustomer · Заказчик', exact: true }) })
    .getByRole('button', { name: 'Одобрить аккаунт', exact: true }).click();
  await expect(page.getByText("Изменения сохранены")).toBeVisible();
  await page.getByRole("button", { name: "Балансы", exact: true }).click();
  await page
    .getByLabel("ID пользователя", { exact: true })
    .fill(customer.user.id);
  await page.getByLabel("Сумма, ₽", { exact: false }).fill("500");
  await page
    .getByLabel("Основание", { exact: true })
    .fill("Пополнение для проверки");
  await page.getByRole("button", { name: "Изменить баланс" }).click();
  await expect(page.getByText("Изменения сохранены")).toBeVisible();
  const categories = await (await request.get(`${base}/categories`)).json();
  const orderResp = await request.post(`${base}/orders`, {
    headers: ch,
    data: {
      title: "Спорный заказ",
      description: "Проверяем возврат по апелляции",
      category_id: categories[0].id,
      budget: 100,
      deadline_hours: 24,
      revision_package: "base",
    },
  });
  expect(orderResp.ok()).toBeTruthy();
  const order = await orderResp.json();
  const response = await (
    await request.post(`${base}/orders/${order.id}/responses`, {
      headers: dh,
      data: { text: "Мой отклик" },
    })
  ).json();
  expect(
    (
      await request.post(`${base}/orders/${order.id}/assign/${response.id}`, {
        headers: ch,
      })
    ).ok(),
  ).toBeTruthy();
  expect(
    (
      await request.post(`${base}/orders/${order.id}/appeal`, {
        headers: ch,
        data: { text: `Причина спора ${stamp}` },
      })
    ).ok(),
  ).toBeTruthy();
  await page.reload();
  await page.getByRole("button", { name: "Апелляции", exact: true }).click();
  const appeal = page
    .locator(".card")
    .filter({ hasText: `Причина спора ${stamp}` });
  await appeal.getByRole("button", { name: "Принять решение" }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Обоснование")
    .fill("Возвращаем оплату заказчику");
  await page.getByRole("button", { name: "Подтвердить решение" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  const me = await (await request.get(`${base}/me`, { headers: ch })).json();
  expect(Number(me.balance)).toBe(500);
  await page.screenshot({
    path: "test-results/admin-desktop.png",
    fullPage: true,
  });
});
