import { test, expect } from '@playwright/test';

test('admin finds submitted orders and confirms acceptance with a reason', async ({ page }) => {
  const user = {id:'admin', username:'Admin', role:'superadmin', balance:0};
  await page.addInitScript(user => localStorage.setItem('desgo-auth', JSON.stringify({state:{user,access_token:'test',refresh_token:'test'},version:0})), user);
  let accepted = false;
  const order = {id:'admin-order',title:'Проверить готовый баннер',description:'Баннер согласно согласованному ТЗ',customer_id:'customer',assigned_designer_id:'executor',customer:{id:'customer',username:'Customer'},budget:1000,final_price:1000,deadline_hours:24,revision_package:'base',revision_count:0,created_at:'2026-09-20T10:00:00',updated_at:'2026-09-21T10:00:00',first_submitted_at:'2026-09-21T10:00:00',responses:[],responses_count:0,files:[],allowed_extensions:['.png'],review:null,appeal:null};
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    let json: unknown = [];
    if (path === '/api/me') json = user;
    if (path === '/api/admin/stats') json = {users:3,orders:1,turnover:0,commission:0,escrow:1000};
    if (path === '/api/orders') {
      expect(url.searchParams.get('all_orders')).toBe('true');
      json = [{...order,status:accepted?'completed':'submitted'}];
    }
    if (path === '/api/orders/admin-order') json = {...order,status:accepted?'completed':'submitted'};
    if (path === '/api/orders/admin-order/messages') json = [{id:'message',order_id:'admin-order',sender_id:'admin',sender_name:'Admin',sender_role:'superadmin',text:'Проверяю работу',attachments:[],created_at:'2026-09-24T10:00:00'}];
    if (path === '/api/orders/admin-order/admin-accept') {
      expect(route.request().postDataJSON()).toEqual({text:'Заказчик не отвечает, результат соответствует ТЗ.'});
      accepted = true; json = {...order,status:'completed'};
    }
    return route.fulfill({json});
  });
  await page.goto('/admin');
  await page.getByRole('button',{name:'Все заказы',exact:true}).click();
  await page.getByLabel('Статус',{exact:true}).selectOption('submitted');
  await page.getByRole('link').filter({hasText:'Проверить готовый баннер'}).click();
  await expect(page.locator('.admin-chat-badge')).toHaveText('Администратор');
  await expect(page.locator('.admin-chat-badge')).toHaveCSS('background-color','rgb(86, 35, 46)');
  await page.getByRole('button',{name:'Принять за заказчика',exact:true}).click();
  expect(accepted).toBe(false);
  await page.getByLabel('Причина приёмки администратором').fill('Заказчик не отвечает, результат соответствует ТЗ.');
  await page.getByRole('button',{name:'Подтвердить приёмку',exact:true}).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  expect(accepted).toBe(true);
  await expect(page.getByRole('button',{name:'Принять за заказчика',exact:true})).not.toBeVisible();
  await expect(page.getByText('Расчёты по заказу завершены')).toBeVisible();
});
