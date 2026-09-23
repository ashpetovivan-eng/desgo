import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { TelegramProvider } from "./telegram";
import "./styles.css";
const root = ReactDOM.createRoot(document.getElementById("root")!);
async function bootstrap() {
  const params = new URLSearchParams(location.hash.slice(1));
  const fromTelegram = params.has('tgWebAppData') || new URLSearchParams(location.search).has('tgWebAppData');
  if (fromTelegram && !window.Telegram?.WebApp) {
    root.render(<div className="auth-page">Подключение к Telegram…</div>);
    try {
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        const timer = window.setTimeout(() => { script.remove(); reject(new Error('timeout')); }, 8000);
        script.src = 'https://telegram.org/js/telegram-web-app.js';
        script.async = true;
        script.onload = () => { clearTimeout(timer); window.Telegram?.WebApp ? resolve() : reject(new Error('SDK unavailable')); };
        script.onerror = () => { clearTimeout(timer); reject(new Error('network')); };
        document.head.appendChild(script);
      });
    } catch {
      root.render(<div className="auth-page"><h1>Не удалось подключиться к Telegram</h1><p>Проверьте соединение и откройте мини-приложение снова.</p><button className="button primary" onClick={() => location.reload()}>Повторить</button></div>);
      return;
    }
  }
  root.render(
  <React.StrictMode>
    <BrowserRouter>
      <TelegramProvider>
        <App />
      </TelegramProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
}
void bootstrap();
