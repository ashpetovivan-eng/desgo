import { test, expect, type Page } from "@playwright/test";
import { submitAccount } from './moderation-setup';

test("mobile onboarding matches design and registration works", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "DesGo" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Продолжить", exact: true }),
  ).toBeDisabled();
  await page.screenshot({
    path: "test-results/welcome-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: /Я заказчик/ }).click();
  await page.getByRole("button", { name: "Продолжить", exact: true }).click();
  await page.getByLabel("Никнейм", { exact: true }).fill("Тестовый заказчик");
  await page
    .getByLabel("Email", { exact: true })
    .fill(`browser${Date.now()}@example.com`);
  await page.getByLabel("Пароль", { exact: true }).fill("password123");
  await page
    .getByRole("button", { name: "Зарегистрироваться", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Оформите аккаунт" }),
  ).toBeVisible();
  await page.goto('/orders/new');
  await expect(page).toHaveURL(/\/profile$/);
  await page.screenshot({
    path: "test-results/new-order-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Оформите аккаунт" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("customer and designer complete a real order with chat, revision and review", async ({
  browser,
  request,
}) => {
  const stamp = Date.now(),
    password = "password123";
  const adminResp = await request.post("http://127.0.0.1:8000/api/auth/login", {
    data: { email: "admin@desgo.ru", password: "admin123" },
  });
  expect(adminResp.ok()).toBeTruthy();
  const admin = await adminResp.json(),
    adminHeaders = { Authorization: `Bearer ${admin.access_token}` };
  const register = async (prefix: string) => {
    const r = await request.post("http://127.0.0.1:8000/api/auth/register", {
      data: {
        email: `${prefix}${stamp}@example.com`,
        password,
        username:
          prefix === "customer" ? "Мария · заказчик" : "Алексей · исполнитель",
      },
    });
    expect(r.ok()).toBeTruthy();
    return r.json();
  };
  const customer = await register("customer"),
    designer = await register("designer");
  const designerHeaders = { Authorization: `Bearer ${designer.access_token}` };
  expect(
    (
      await request.put("http://127.0.0.1:8000/api/me/designer", {
        headers: designerHeaders,
        data: {
          display_name: "Алексей",
          bio: "Исполнитель обложек и айдентики",
          skills: ["Figma", "Photoshop"],
        },
      })
    ).ok(),
  ).toBeTruthy();
  for (const session of [customer, designer]) {
    await submitAccount(request, session, session === designer);
    expect((await request.post(`http://127.0.0.1:8000/api/admin/accounts/${session.user.id}`,
      { headers: adminHeaders, data: { approved: true } })).ok()).toBeTruthy();
    session.user.moderation_status = 'approved';
  }
  expect(
    (
      await request.post("http://127.0.0.1:8000/api/admin/balance", {
        headers: adminHeaders,
        data: {
          user_id: customer.user.id,
          amount: 1000,
          description: "Browser test topup",
        },
      })
    ).ok(),
  ).toBeTruthy();
  designer.user.role = "designer";
  const cc = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    }),
    dc = await browser.newContext({ viewport: { width: 390, height: 844 } });
  async function seed(page: Page, session: unknown) {
    await page.addInitScript(
      (data) =>
        localStorage.setItem(
          "desgo-auth",
          JSON.stringify({ state: data, version: 0 }),
        ),
      session,
    );
    await page.goto("/orders");
  }
  const cp = await cc.newPage(),
    dp = await dc.newPage(),
    errors: string[] = [];
  cp.on("pageerror", (e) => errors.push(e.message));
  dp.on("pageerror", (e) => errors.push(e.message));
  await seed(cp, customer);
  await seed(dp, designer);
  await cp.goto("/orders/new");
  await cp.getByLabel("Название задачи").fill("Обложка для нового видео");
  await cp.getByRole("button", { name: "YouTube-превью", exact: true }).click();
  await cp
    .getByLabel("Описание", { exact: true })
    .fill("Нужна обложка для видео о путешествии. Используем синие оттенки.");
  await cp.getByRole("button", { name: "Продолжить", exact: true }).click();
  await cp.getByLabel("Ваш бюджет, ₽").fill("100");
  await cp.getByRole("button", { name: "Продолжить", exact: true }).click();
  await cp.getByRole("button", { name: /Standard/ }).click();
  await cp.getByRole("button", { name: "Опубликовать задачу" }).click();
  await expect(cp).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
  await expect(
    cp.getByRole("heading", { name: "Обложка для нового видео" }),
  ).toBeVisible();
  const orderPath = new URL(cp.url()).pathname;
  await dp.goto(orderPath);
  await dp.getByRole("button", { name: "Откликнуться", exact: true }).click();
  await dp
    .getByRole("dialog")
    .getByLabel("Сообщение", { exact: true })
    .fill("Сделаю обложку, примеры в портфолио.");
  await dp.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(dp.getByText("Отклик отправлен")).toBeVisible();
  await cp.reload();
  await cp.getByRole("button", { name: "Выбрать исполнителя" }).click();
  await expect(cp.getByText("В работе", { exact: true })).toBeVisible();
  await dp.reload();
  await expect(dp.getByText("● На связи")).toBeVisible();
  await dp
    .getByRole("textbox", { name: "Сообщение", exact: true })
    .fill("Здравствуйте! Приступаю к работе.");
  await dp.getByRole("button", { name: "Отправить сообщение" }).click();
  await expect(
    cp.getByText("Здравствуйте! Приступаю к работе.", { exact: true }),
  ).toBeVisible();
  const originalImage = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGNkYPjPgA0wYRUdtBIAy0MBD1YkjLoAAAAASUVORK5CYII=', 'base64');
  await cp.locator('.chat input[type=file]').setInputFiles({ name: 'chat-photo.png', mimeType: 'image/png', buffer: originalImage });
  await expect(cp.locator('.chat .chips')).toBeVisible();
  await cp.locator('.chat button.send').click();
  const preview = dp.getByAltText('chat-photo.png');
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(8);
  const downloadEvent = dp.waitForEvent('download');
  await dp.locator('.chat .file-link').click();
  const downloaded = await downloadEvent;
  expect(downloaded.suggestedFilename()).toBe('chat-photo.png');
  const stream = await downloaded.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  expect(Buffer.concat(chunks).equals(originalImage)).toBeTruthy();
  async function submit() {
    await dp.getByRole("button", { name: "Сдать работу", exact: true }).click();
    await dp
      .getByRole("dialog")
      .locator("input[type=file]")
      .setInputFiles({
        name: "design.png",
        mimeType: "image/png",
        buffer: originalImage,
      });
    await dp.getByRole("button", { name: "Отправить", exact: true }).click();
    await expect(dp.getByRole("dialog")).not.toBeVisible();
  }
  await submit();
  await cp.reload();
  await cp
    .getByRole("button", { name: "Запросить правку", exact: true })
    .click();
  await cp
    .getByRole("dialog")
    .getByLabel("Сообщение", { exact: true })
    .fill("Сделайте заголовок крупнее");
  await cp.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(cp.getByText("Нужны правки", { exact: true })).toBeVisible();
  await dp.reload();
  await expect(
    dp.getByText("Правка №1: Сделайте заголовок крупнее"),
  ).toBeVisible();
  await submit();
  await cp.reload();
  await cp.getByRole("button", { name: "Принять работу", exact: true }).click();
  await cp.getByRole("button", { name: "Подтвердить приёмку" }).click();
  await expect(cp.getByText("Завершён", { exact: true })).toBeVisible();
  await cp.getByRole("button", { name: "Оставить отзыв" }).click();
  await cp
    .getByRole("dialog")
    .getByLabel("Сообщение", { exact: true })
    .fill("Спасибо, отличный результат!");
  await cp.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(cp.getByText("Отзыв на модерации")).toBeVisible();
  await cp.screenshot({
    path: "test-results/completed-desktop.png",
    fullPage: true,
  });
  await dp.goto("/profile");
  await expect(dp.locator(".balance-card strong")).toContainText("102,00");
  const result = await request.get("http://127.0.0.1:8000/api/me", {
    headers: designerHeaders,
  });
  expect(Number((await result.json()).balance)).toBe(102);
  await dp.screenshot({
    path: "test-results/profile-mobile.png",
    fullPage: true,
  });
  expect(
    await dp.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
  expect(errors).toEqual([]);
  await cc.close();
  await dc.close();
});
