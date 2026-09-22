import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  Camera,
  Copy,
  LogOut,
  Palette,
  ShieldCheck,
  Trash2,
  Wallet,
  Snowflake,
} from "lucide-react";
import { api, post, syncUser, uploadFiles } from "../api";
import { useAuth } from "../store";
import type { Designer, Transaction } from "../types";
import { Alert, Avatar, Empty, Modal, PageTitle, date, rub } from "../ui";

export function ProfilePage() {
  const user = useAuth((s) => s.user)!,
    [designer, setDesigner] = useState<Designer | null>(null),
    [transactions, setTransactions] = useState<Transaction[]>([]),
    [editing, setEditing] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(""),
    [busy, setBusy] = useState(false);
  const close = useCallback(() => setEditing(false), []);
  const load = useCallback(async () => {
    setTransactions(await api<Transaction[]>("/me/transactions"));
    if (user.role === "designer")
      setDesigner(await api<Designer>(`/designers/${user.id}`));
  }, [user.id, user.role]);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);
  useEffect(() => {
    if (user.moderation_status !== 'pending') return;
    const timer = window.setInterval(() => { syncUser().catch(() => {}); }, 15000);
    return () => window.clearInterval(timer);
  }, [user.moderation_status]);
  async function task(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await fn();
      await syncUser();
      await load();
      setSuccess("Изменения сохранены");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    await task(async () => {
      await api("/me", {
        method: "PATCH",
        body: JSON.stringify({ ...data, avatar_url: user.avatar_url }),
      });
      close();
    });
  }
  async function saveDesigner(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await task(async () => {
      await api("/me/designer", {
        method: "PUT",
        body: JSON.stringify({
          display_name: f.get("display_name"),
          bio: f.get("bio"),
          skills: String(f.get("skills"))
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          min_budget: Number(f.get("min_budget")),
          max_budget: Number(f.get("max_budget")),
        }),
      });
    });
  }
  return (
    <>
      <PageTitle
        title="Мой профиль"
        action={
          user.role === "superadmin" ? (
            <Link to="/admin" className="button secondary compact">
              <ShieldCheck size={18} />
              Управление
            </Link>
          ) : undefined
        }
      />
      <Alert text={error} />
      <Alert text={success} success />
      {user.role !== 'superadmin' && (
        <section className="card stack mb-5">
          <h2>{user.moderation_status === 'approved' ? 'Аккаунт одобрен' : user.moderation_status === 'pending' ? 'Аккаунт на модерации' : user.moderation_status === 'rejected' ? 'Нужно исправить профиль' : 'Оформите аккаунт'}</h2>
          {user.moderation_status === 'approved' ? <p className="muted">Можно приступать к работе. Изменение профиля потребует повторной проверки.</p> : <>
            <p className="muted">Заполните имя в сервисе, имя и фамилию, загрузите аватар.{user.role === 'designer' && ' Добавьте описание от 10 символов, навыки, диапазон цен и хотя бы одну работу в портфолио.'} Сохраните данные, затем отправьте аккаунт на проверку.</p>
            {user.moderation_reason && <Alert text={user.moderation_reason} />}
            {user.moderation_status === 'pending' ? <p>После одобрения администратором откроется доступ к заказам. Если изменить профиль, заявку нужно отправить заново.</p> :
              <button className="button primary" disabled={busy} onClick={() => task(async () => { await post('/me/moderation'); })}>Отправить аккаунт на модерацию</button>}
            <button className="text-button" disabled={busy} onClick={() => task(async () => {})}>Проверить статус</button>
          </>}
        </section>
      )}
      <div className="profile-grid">
        <section className="card stack">
          <div className="flex items-center gap-4">
            <label className="avatar-upload">
              <Avatar name={user.username} url={user.avatar_url} size={72} />
              <Camera size={18} />
              <input
                aria-label="Загрузить аватар"
                className="sr-only"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                disabled={busy}
                onChange={(e) => {
                  const files = e.target.files;
                  if (files?.length)
                    task(async () => {
                      const result = await uploadFiles(files);
                      await api("/me", {
                        method: "PATCH",
                        body: JSON.stringify({
                          username: user.username,
                          first_name: user.first_name,
                          last_name: user.last_name,
                          avatar_url: result[0].file_url,
                        }),
                      });
                    });
                  e.target.value = "";
                }}
              />
            </label>
            <div>
              <h2>{user.username}</h2>
              <p className="muted">
                {user.email.endsWith("@telegram.invalid")
                  ? "Аккаунт Telegram"
                  : user.email}
              </p>
              <span className="tag">
                {user.role === "designer"
                  ? "Дизайнер"
                  : user.role === "superadmin"
                    ? "Администратор"
                    : "Заказчик"}
              </span>
            </div>
          </div>
          <button className="button secondary" onClick={() => setEditing(true)}>
            Редактировать профиль
          </button>
          <div className="user-id">
            <small>ID для пополнения баланса</small>
            <code>{user.id}</code>
            <button
              className="text-button"
              onClick={() =>
                navigator.clipboard
                  .writeText(user.id)
                  .then(() => setSuccess("ID скопирован"))
                  .catch(() => setError("Скопируйте ID вручную"))
              }
            >
              <Copy size={14} />
              Скопировать
            </button>
          </div>
          <div className="balance-card">
            <Wallet size={22} />
            <small>Доступный баланс</small>
            <strong>{rub(user.balance)}</strong>
            <p>
              Для пополнения обратитесь к администратору и передайте свой ID.
            </p>
          </div>
          {Number(user.frozen_balance) > 0 && (
            <div className="balance-card">
              <Snowflake size={22} aria-hidden="true" />
              <small>Заморожено</small>
              <strong>{rub(user.frozen_balance!)}</strong>
              <p>Зарезервировано по вашим заказам до завершения работы или возврата.</p>
            </div>
          )}
          {user.role === "customer" && (
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                task(async () => {
                  await api("/me/designer", {
                    method: "PUT",
                    body: JSON.stringify({ display_name: user.username }),
                  });
                })
              }
            >
              <Palette size={18} />
              Стать дизайнером
            </button>
          )}
          {(user.role === 'superadmin' || user.moderation_status === 'approved') && <Link to="/my-orders" className="text-button">
            История заказов →
          </Link>}
          <button
            className="text-button danger"
            onClick={async () => {
              try {
                await post("/auth/logout", {
                  refresh_token: useAuth.getState().refresh_token,
                });
              } catch {}
              useAuth.getState().clear();
            }}
          >
            <LogOut size={16} />
            Выйти из аккаунта
          </button>
        </section>
        <section>
          <h2 className="mb-4">История операций</h2>
          {transactions.length ? (
            <div className="card transactions">
              {transactions.map((t) => (
                <div key={t.id}>
                  <div>
                    <p>{t.description}</p>
                    <small>{date(t.created_at)}</small>
                  </div>
                  <strong className={Number(t.amount) > 0 ? "verified" : ""}>
                    {Number(t.amount) > 0 ? "+" : ""}
                    {rub(t.amount)}
                  </strong>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="Пока нет операций">
              Пополнения, резервирование и выплаты появятся здесь.
            </Empty>
          )}
        </section>
      </div>
      {user.role === "designer" && designer && (
        <>
          <h2 className="section-title">Профиль дизайнера</h2>
          <p
            className={`alert ${designer.profile.is_verified ? "success" : ""}`}
          >
            {designer.profile.is_verified
              ? "Профиль одобрен. Вы можете откликаться на заказы."
              : designer.profile.is_moderated
                ? "Профиль отклонён. Дополните его и отправьте повторно."
                : "Заполните профиль и портфолио, затем отправьте аккаунт на модерацию кнопкой вверху."}
          </p>
          <form
            className="card stack"
            onSubmit={saveDesigner}
            key={JSON.stringify(designer.profile)}
          >
            <div className="two-cols">
              <label>
                Имя дизайнера
                <input
                  name="display_name"
                  defaultValue={designer.profile.display_name}
                  required
                  minLength={2}
                  maxLength={60}
                />
              </label>
              <label>
                Навыки через запятую
                <input
                  name="skills"
                  defaultValue={designer.profile.skills.join(", ")}
                  placeholder="Figma, Photoshop, 3D"
                />
              </label>
            </div>
            <label>
              О себе
              <textarea
                name="bio"
                rows={4}
                maxLength={3000}
                defaultValue={designer.profile.bio}
              />
            </label>
            <div className="two-cols">
              <label>
                Бюджет от, ₽
                <input
                  type="number"
                  name="min_budget"
                  min={100}
                  max={10000000}
                  step="0.01"
                  required
                  defaultValue={designer.profile.min_budget}
                />
              </label>
              <label>
                Бюджет до, ₽
                <input
                  type="number"
                  name="max_budget"
                  min={100}
                  max={10000000}
                  step="0.01"
                  required
                  defaultValue={designer.profile.max_budget}
                />
              </label>
            </div>
            <p className="hint">
              После изменения профиля или портфолио отправьте аккаунт на повторную проверку.
            </p>
            <button className="button primary" disabled={busy}>
              Сохранить профиль дизайнера
            </button>
          </form>
          <h2 className="section-title">
            Портфолио · {designer.portfolio.length}/20
          </h2>
          <label className="upload-zone mb-5">
            Добавить изображения
            <input
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={busy || designer.portfolio.length >= 20}
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                if (files.length)
                  task(async () => {
                    if (files.length + designer.portfolio.length > 20)
                      throw new Error("Не более 20 изображений в портфолио");
                    const uploaded = await uploadFiles(files);
                    await post("/me/portfolio", {
                      files: uploaded.map((f) => f.file_url),
                    });
                  });
                e.target.value = "";
              }}
            />
            <small>PNG, JPG, WebP, GIF · до 50 МБ</small>
          </label>
          <div className="portfolio-grid">
            {designer.portfolio.map((p) => (
              <figure className="card" key={p.id}>
                <img
                  src={p.file_url}
                  alt={p.description || "Работа в портфолио"}
                />
                <button
                  className="text-button danger mt-3"
                  disabled={busy}
                  onClick={() =>
                    task(async () => {
                      await api(`/me/portfolio/${p.id}`, { method: "DELETE" });
                    })
                  }
                >
                  <Trash2 size={15} />
                  Удалить
                </button>
              </figure>
            ))}
          </div>
        </>
      )}
      {editing && (
        <Modal title="Редактировать профиль" onClose={close}>
          <form className="stack" onSubmit={saveProfile}>
            <label>
              Имя в сервисе
              <input
                name="username"
                defaultValue={user.username}
                required
                minLength={2}
                maxLength={60}
              />
            </label>
            <label>
              Имя
              <input
                name="first_name"
                required
                defaultValue={user.first_name}
                maxLength={60}
              />
            </label>
            <label>
              Фамилия
              <input
                name="last_name"
                required
                defaultValue={user.last_name}
                maxLength={60}
              />
            </label>
            <Alert text={error} />
            <button className="button primary" disabled={busy}>
              Сохранить
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
