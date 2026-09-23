import { test, expect } from "@playwright/test";

test("Telegram SDK launch signs in and uses native back button", async ({
  page,
}) => {
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: "" }),
  );
  await page.addInitScript(() => {
    const calls: string[] = [];
    (window as any).tgCalls = calls;
    (window as any).Telegram = {
      WebApp: {
        initData: "signed-telegram-data",
        ready: () => calls.push("ready"),
        expand: () => calls.push("expand"),
        isVersionAtLeast: () => true,
        setHeaderColor: () => {},
        setBackgroundColor: () => {},
        setBottomBarColor: () => {},
        BackButton: {
          show: () => calls.push("back-show"),
          hide: () => {},
          onClick: () => {},
          offClick: () => {},
        },
      },
    };
  });
  const user = {
    id: "telegram-user",
    email: "user@telegram.invalid",
    username: "Telegram User",
    role: "customer",
    moderation_status: 'approved',
    role_selected: true,
    balance: 0,
    avatar_url: "",
    first_name: "Telegram",
    last_name: "User",
    rating: 0,
    reviews_count: 0,
  };
  let logins = 0;
  await page.route("**/api/auth/telegram", async (route) => {
    logins++;
    expect(route.request().postDataJSON()).toEqual({
      init_data: "signed-telegram-data",
    });
    await route.fulfill({
      json: { user, access_token: "access", refresh_token: "refresh" },
    });
  });
  await page.route("**/api/me", (route) => route.fulfill({ json: user }));
  await page.route('**/api/me/channel', route => route.fulfill({ json: { required: true, subscribed: true, linked: true, channel: '@steelz_design', url: 'https://t.me/steelz_design' } }));
  await page.route("**/api/orders?*", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/categories", (route) => route.fulfill({ json: [] }));
  await page.goto("/");
  await page.route('**/api/designers', route => route.fulfill({ json: [] }));
  await expect(
    page.getByRole("heading", { name: "Лента заказов", exact: true }),
  ).toBeVisible();
  expect(logins).toBe(1);
  await page
    .getByRole("link", { name: "Новый заказ", exact: true })
    .last()
    .click();
  await expect(
    page.getByRole("heading", { name: "Новый заказ" }),
  ).toBeVisible();
  const calls = await page.evaluate(() => (window as any).tgCalls);
  expect(calls).toContain("ready");
  expect(calls).toContain("expand");
  expect(calls).toContain("back-show");
});
