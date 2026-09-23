import { useAuth } from "./store";
import type { Upload, User } from "./types";
let refreshing: Promise<boolean> | null = null;
export async function refreshSession() {
  if (!refreshing)
    refreshing = (async () => {
      const token = useAuth.getState().refresh_token;
      if (!token) return false;
      try {
        const response = await fetch("/api/auth/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: token }),
        });
        if (!response.ok) {
          useAuth.getState().clear();
          return false;
        }
        useAuth.getState().setSession(await response.json());
        return true;
      } catch {
        return false;
      }
    })().finally(() => {
      refreshing = null;
    });
  return refreshing;
}
export async function api<T = unknown>(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  if (useAuth.getState().access_token)
    headers.set("Authorization", `Bearer ${useAuth.getState().access_token}`);
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { ...options, headers });
  } catch {
    throw new Error("Нет связи с сервером. Проверьте подключение и повторите.");
  }
  if (response.status === 401 && retry && !path.startsWith("/auth/")) {
    if (await refreshSession()) return api<T>(path, options, false);
    useAuth.getState().clear();
  }
  if (!response.ok) {
    let detail;
    try {
      detail = (await response.json()).detail;
    } catch {
      detail = null;
    }
    throw new Error(
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? "Проверьте заполнение полей."
          : "Сервер недоступен. Попробуйте ещё раз.",
    );
  }
  return response.json();
}
export const post = <T = unknown>(path: string, data: unknown = {}) =>
  api<T>(path, { method: "POST", body: JSON.stringify(data) });
export async function syncUser() {
  const user = await api<User>("/me");
  useAuth.getState().setUser(user);
}
export async function uploadFiles(files: FileList | File[], orderId?: string) {
  const list = Array.from(files);
  if (list.some((f) => f.size > 50 * 1024 * 1024))
    throw new Error("Максимальный размер файла — 50 МБ");
  const form = new FormData();
  list.forEach((f) => form.append("files", f));
  return api<Upload[]>("/upload" + (orderId ? `?order_id=${encodeURIComponent(orderId)}` : ''), { method: "POST", body: form });
}
export interface FileAccess { url: string; original_name: string; file_type: string }
export async function fileAccess(url: string) {
  if (!/^\/api\/files\/[a-zA-Z0-9_.-]+$/.test(url)) throw new Error("Некорректный адрес файла");
  return post<FileAccess>(url.slice(4) + '/link');
}
export async function downloadFile(url: string) {
  const file = await fileAccess(url);
  const href = new URL(file.url, location.origin).href;
  const tg = window.Telegram?.WebApp;
  if (tg?.initData && tg.isVersionAtLeast('8.0') && tg.downloadFile) {
    tg.downloadFile({ url: href, file_name: file.original_name });
    return;
  }
  if (tg?.initData && tg.openLink) { tg.openLink(href); return; }
  const a = document.createElement('a');
  a.href = href;
  a.download = file.original_name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
