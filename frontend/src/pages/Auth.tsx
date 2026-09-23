import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, LockKeyhole } from "lucide-react";
import { post } from "../api";
import { useAuth } from "../store";
import { Alert } from "../ui";
import type { User } from "../types";
export function AuthPage() {
  const [search] = useSearchParams(),
    [signup, setSignup] = useState(search.has("role") || search.has('ref')),
    [show, setShow] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    try {
      const result = await post<{
        user: User;
        access_token: string;
        refresh_token: string;
      }>(`/auth/${signup ? "register" : "login"}`, {
        email: form.get("email"),
        password: form.get("password"),
        ...(signup
          ? {
              username: form.get("username"),
              referral_code: search.get('ref') || '',
              role: search.get("role") === "designer" ? "designer" : "customer",
            }
          : {}),
      });
      useAuth.getState().setSession(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page">
      <Link className="text-button" to="/">
        <ArrowLeft size={18} />
        Назад
      </Link>
      <div className="auth-header">
        <span className="brand">DesGo</span>
        <p>Дизайн, монтаж и код — в одном месте.</p>
      </div>
      <div className="icon-tile">
        <LockKeyhole size={28} />
      </div>
      <h1>{signup ? "Создать аккаунт" : "С возвращением"}</h1>
      <p className="muted mb-8">
        {signup
          ? "Ваш следующий проект начинается здесь."
          : "Войдите, чтобы продолжить работу."}
      </p>
      <form onSubmit={submit} className="stack">
        {signup && (
          <label>
            Ваше имя
            <input
              name="username"
              autoComplete="name"
              required
              minLength={2}
              maxLength={60}
              placeholder="Как к вам обращаться?"
            />
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            name="email"
            autoComplete="email"
            placeholder="you@example.com"
            required
          />
        </label>
        <label>
          Пароль
          <div className="password-field">
            <input
              name="password"
              type={show ? "text" : "password"}
              autoComplete={signup ? "new-password" : "current-password"}
              required
              minLength={8}
              maxLength={72}
              placeholder="Не менее 8 символов"
            />
            <button
              type="button"
              className="icon-button"
              onClick={() => setShow(!show)}
              aria-label={show ? "Скрыть пароль" : "Показать пароль"}
            >
              {show ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </label>
        <Alert text={error} />
        <button disabled={busy} className="button primary">
          {busy ? "Подождите…" : signup ? "Зарегистрироваться" : "Войти"}
        </button>
      </form>
      <button
        className="text-button centered"
        onClick={() => {
          setSignup(!signup);
          setError("");
        }}
      >
        {signup ? "Уже есть аккаунт? Войти" : "Нет аккаунта? Создать"}
      </button>
    </div>
  );
}
export function TermsPage() {
  return (
    <div className="auth-page">
      <Link className="text-button" to="/">
        ← На главную
      </Link>
      <h1>Как работает DesGo</h1>
      <div className="stack muted">
        <p>
          Заказчик публикует задачу с бюджетом от 100 ₽. Полная стоимость с
          учётом пакета правок резервируется на внутреннем балансе.
        </p>
        <p>
          После выбора исполнителя участники обсуждают работу в чате заказа.
          Заказчик принимает результат или запрашивает правки согласно
          выбранному пакету. Для Premium окно правок составляет 48 часов с
          первой сдачи.
        </p>
        <p>
          После приёмки исполнитель получает 85% стоимости, комиссия платформы —
          15%. Спорные ситуации рассматривает администратор.
        </p>
        <p>
          В этой MVP-версии пополнение и списание средств выполняет
          администратор. Подключение банковских платежей не предусмотрено.
        </p>
        <p>
          Загружайте только файлы, которые вы вправе использовать. Файлы заказа
          доступны его участникам и администратору; портфолио и аватары
          публичны.
        </p>
      </div>
    </div>
  );
}
