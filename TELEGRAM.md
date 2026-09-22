# DesGo в Telegram Mini App

Бот открывает размещённое по HTTPS приложение. Для первого теста без домена используется временный Cloudflare Quick Tunnel. Компьютер и терминал должны оставаться включёнными.

## Первый запуск на этом компьютере

1. Откройте `.env` в корне проекта и заполните `TELEGRAM_BOT_TOKEN` токеном своего бота из BotFather. Не добавляйте токен в frontend или переписку. Если файла нет: `.\.venv\Scripts\python.exe -m backend.miniapp_setup`.
2. В `.env` уже сгенерированы случайные `JWT_SECRET` и `ADMIN_PASSWORD`. `PUBLIC_APP_URL` оставьте пустым для временного туннеля.
3. Из корня проекта выполните:

   ```powershell
   .\start-telegram.ps1
   ```

4. Скопируйте выведенный **Mini App URL** вида `https://….trycloudflare.com`.
5. В [@BotFather](https://t.me/BotFather) отправьте `/setmenubutton`, выберите своего бота, укажите этот URL и название кнопки `DesGo`.
6. Откройте личный чат со своим ботом и нажмите кнопку **DesGo**. Приложение откроется внутри Telegram и автоматически выполнит вход.

После перезапуска временного туннеля URL может измениться — обновите его в BotFather. Ctrl+C в терминале выключит и туннель, и сервер Mini App. Простой переход на этот URL в обычном браузере открывает обычный вход: подписанные данные Telegram приходят при запуске кнопкой из Telegram.

Туннель по умолчанию использует HTTP/2, чтобы обходить сбои регистрации QUIC. Ссылка печатается только после регистрации соединения и успешной проверки публичного `/api/health`. При необходимости протокол можно задать в `.env`: `TUNNEL_PROTOCOL=http2` (также доступны `auto` и `quic`).

**Вход администратора:** email `admin@desgo.ru`, пароль — значение справа от `ADMIN_PASSWORD=` в `.env`, без кавычек. Старый `admin123` после первого публичного запуска больше не действует. Локальный адрес админки при запущенном Mini App: `http://127.0.0.1:8001/admin`. Это браузерный вход, отдельно от автоматического Telegram-аккаунта.

Если Cloudflare не подключается, локальное приложение и админку можно запустить независимо: `./start-telegram.ps1 -Local`. Такой запуск не выдаёт публичную ссылку и не открывается с телефона через Telegram. Ошибка `context deadline exceeded` относится к установлению туннеля, а не к паролю администратора. Сам факт выдачи адреса `trycloudflare.com` не означает, что он работает.

Для дополнительной кнопки запуска в профиле бота можно настроить Main Mini App через `/mybots` → ваш бот → Bot Settings → Configure Mini App. Для кнопки меню отдельный процесс бота, polling или webhook не нужны.

## Если cloudflared ещё не установлен

Из корня проекта загрузите официальный Windows-бинарник:

```powershell
Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile '.tools/cloudflared.exe'
```

## Что изменено

- Подключён официальный Telegram WebApp SDK, `ready`, `expand`, тёмные цвета панелей и нативная кнопка «Назад».
- Добавлены безопасные отступы Telegram и высота viewport.
- `POST /api/auth/telegram` проверяет HMAC подпись `initData` и свежесть `auth_date` (до одного часа). Данные из `initDataUnsafe` для входа не используются.
- Telegram ID связан с внутренним UUID отдельной таблицей `telegram_identities`. Новая таблица создаётся автоматически, существующие пользователи и заказы сохраняются.
- Первый вход создаёт аккаунт заказчика. В профиле можно нажать «Стать дизайнером».
- Существующие email-аккаунты не объединяются с Telegram автоматически. Админка доступна через обычный браузер по публичному URL: `admin@desgo.ru` и пароль из `.env`.
- При первом запуске публичного режима стандартный пароль `admin123`, если он ещё используется, заменяется на `ADMIN_PASSWORD` из `.env`. Уже изменённый пароль не перезаписывается. JWT-ключ из `.env` потребует повторного входа в старые сессии.
- FastAPI раздаёт `frontend/dist` вместе с API и WebSocket по одному адресу. Туннель направлен на **8001**, а не на Vite 5173. Неизвестные `/api/…` возвращают 404, клиентские маршруты открывают SPA.

## Постоянное размещение

Временный Quick Tunnel предназначен для разработки. Для постоянной работы нужен сервер с постоянным HTTPS-адресом, обратным прокси с поддержкой WebSocket, постоянным хранилищем SQLite и uploads. Задайте `PUBLIC_APP_URL=https://ваш-домен` и направьте HTTPS-прокси на приложение. Запускайте один worker до перехода на общий broker чата и распределённый rate limiter.

`start-telegram.ps1` при заполненном `PUBLIC_APP_URL` не создаёт временный туннель: настроенный вами прокси должен вести на локальный порт 8001.

После изменения frontend пересоберите его: в `frontend` выполните `npm run build` (локальный Node.js находится в `.tools/node-v22.14.0-win-x64`).

Официальные инструкции: [Telegram Mini Apps](https://core.telegram.org/bots/webapps#launching-mini-apps-from-the-menu-button), [проверка initData](https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app), [Cloudflare Quick Tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/).
