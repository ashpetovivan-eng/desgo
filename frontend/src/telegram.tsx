import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { post } from "./api";
import { useAuth } from "./store";
import { Alert, Loading } from "./ui";
import type { User } from "./types";

interface TelegramWebApp {
  initData: string;
  ready: () => void;
  expand: () => void;
  isVersionAtLeast: (version: string) => boolean;
  setHeaderColor: (color: string) => void;
  setBackgroundColor: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  BackButton: {
    show: () => void;
    hide: () => void;
    onClick: (fn: () => void) => void;
    offClick: (fn: () => void) => void;
  };
}
declare global {
  interface Window {
    Telegram?: { WebApp: TelegramWebApp };
  }
}
let loginRequest: Promise<void> | null = null;
function login(initData: string) {
  if (!loginRequest) {
    // A saved browser session must never select a different account inside Telegram.
    useAuth.getState().clear();
    loginRequest = post<{
      user: User;
      access_token: string;
      refresh_token: string;
    }>("/auth/telegram", { init_data: initData })
      .then((data) => {
        useAuth.getState().setSession(data);
      })
      .catch((error) => {
        loginRequest = null;
        throw error;
      });
  }
  return loginRequest;
}

export function TelegramProvider({ children }: { children: ReactNode }) {
  const tg = window.Telegram?.WebApp;
  const [loading, setLoading] = useState(!!tg?.initData);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const location = useLocation(),
    navigate = useNavigate();
  useEffect(() => {
    if (!tg?.initData) return;
    let active = true;
    document.documentElement.classList.add("telegram-app");
    tg.ready();
    tg.expand();
    if (tg.isVersionAtLeast("6.1")) {
      tg.setHeaderColor("#0E1621");
      tg.setBackgroundColor("#0E1621");
    }
    if (tg.isVersionAtLeast("7.10")) tg.setBottomBarColor?.("#0E1621");
    setLoading(true);
    setError("");
    login(tg.initData)
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tg, attempt]);
  useEffect(() => {
    if (!tg?.initData || !tg.isVersionAtLeast("6.1")) return;
    const back = () => {
      if (window.history.state?.idx > 0) navigate(-1);
      else navigate("/orders", { replace: true });
    };
    if (["/", "/orders", "/auth"].includes(location.pathname))
      tg.BackButton.hide();
    else tg.BackButton.show();
    tg.BackButton.onClick(back);
    return () => {
      tg.BackButton.offClick(back);
      tg.BackButton.hide();
    };
  }, [tg, location.pathname, navigate]);
  if (loading)
    return (
      <div className="auth-page">
        <Loading />
      </div>
    );
  if (error)
    return (
      <div className="auth-page">
        <h1>Вход через Telegram</h1>
        <Alert text={error} />
        <button
          className="button primary"
          onClick={() => setAttempt((x) => x + 1)}
        >
          Повторить
        </button>
      </div>
    );
  return children;
}
