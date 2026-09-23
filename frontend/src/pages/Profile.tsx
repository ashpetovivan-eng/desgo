import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { NotificationPreferences } from '../Notifications';
import { ReferralPanel, ChannelGate } from '../Growth';
import {
  Camera,
  Copy,
  LogOut,
  Palette,
  ShieldCheck,
  Trash2,
  Wallet,
  Snowflake,
  CheckCircle2,
  Circle,
} from "lucide-react";
import { api, post, syncUser, uploadFiles } from "../api";
import { useAuth } from "../store";
import type { Designer, Transaction } from "../types";
import { Alert, Avatar, Empty, Modal, PageTitle, date, rub } from "../ui";

export function ProfilePage() {
  const [basicDirty, setBasicDirty] = useState(false);
  const [designerDirty, setDesignerDirty] = useState(false);
  const [confirmation, setConfirmation] = useState<{ title: string; description: string; run: () => Promise<void> } | null>(null);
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
  async function task(fn: () => Promise<void>, message = 'Изменения сохранены') {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await fn();
      await syncUser();
      await load();
      setSuccess(message);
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
      setBasicDirty(false);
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
      setDesignerDirty(false);
    });
  }
  const approved = user.role === 'superadmin' || user.moderation_status === 'approved';
  const pendingReview = user.moderation_status === 'pending';
  const settingUp = !approved && !pendingReview;
  const checklist = [
    { title: 'Имя и фамилия', hint: 'Как к вам обращаться', done: !!user.first_name?.trim() && !!user.last_name?.trim() && user.username.trim().length >= 2, target: 'personal-data' },
    { title: 'Аватар', hint: 'Фото или изображение профиля', done: !!user.avatar_url, target: 'profile-avatar' },
    ...(user.role === 'designer' ? [
      { title: 'Услуги и навыки', hint: 'Описание, навыки и стоимость работы', done: !!designer && designer.profile.display_name.trim().length >= 2 && designer.profile.bio.trim().length >= 10 && designer.profile.skills.length > 0 && Number(designer.profile.min_budget) >= 100 && Number(designer.profile.max_budget) >= Number(designer.profile.min_budget), target: 'designer-data' },
      { title: 'Портфолио', hint: 'Хотя бы одна ваша работа', done: !!designer?.portfolio.length, target: 'portfolio-data' },
    ] : []),
  ];
  const completed = checklist.filter(item => item.done).length;
  const canSubmit = completed === checklist.length && !basicDirty && !designerDirty;
  function goTo(target: string) {
    const element = document.getElementById(target);
    element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    element?.querySelector<HTMLElement>('input, textarea, button')?.focus({ preventScroll: true });
  }
    const personalForm = (
          <form className="stack" onSubmit={saveProfile} onChange={() => setBasicDirty(true)}>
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
  );
  return (
    <>
      <PageTitle
        title="Мой профиль"
        subtitle={settingUp ? 'Заполните профиль, чтобы начать работу' : undefined}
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
        <section className="card stack mb-5 setup-overview">
          <h2>{user.moderation_status === 'approved' ? 'Аккаунт одобрен' : user.moderation_status === 'pending' ? 'Аккаунт на модерации' : user.moderation_status === 'rejected' ? 'Нужно исправить профиль' : 'Оформите аккаунт'}</h2>
          {user.moderation_status === 'approved' ? <p className="muted">Можно приступать к работе. Изменение профиля потребует повторной проверки.</p> : <>
            <p className="muted">Сначала заполните профиль, затем отправьте его администратору. После одобрения откроется доступ к заказам.</p>
            {settingUp && <>
              <div className="setup-progress"><strong>Готово {completed} из {checklist.length}</strong><span>{Math.round(completed / checklist.length * 100)}%</span></div>
              <progress className="profile-progress" value={completed} max={checklist.length} aria-label="Заполнение профиля" />
              <div className="setup-checklist">{checklist.map(item => <button key={item.target} className="setup-step" onClick={() => goTo(item.target)}>
                {item.done ? <CheckCircle2 size={22} className="verified" /> : <Circle size={22} />}
                <span><strong>{item.title}</strong><small>{item.done ? 'Сохранено' : item.hint}</small></span><span aria-hidden="true">→</span>
              </button>)}</div>
              <p className="hint">{basicDirty || designerDirty ? 'Есть несохранённые изменения. Нажмите «Сохранить» в заполненном разделе.' : canSubmit ? 'Всё готово. Можно отправлять на проверку.' : 'Нажмите на незавершённый шаг, чтобы перейти к заполнению.'}</p>
            </>}
            {user.moderation_reason && <Alert text={user.moderation_reason} />}
            {user.moderation_status === 'pending' ? <p>После одобрения администратором откроется доступ к заказам. Если изменить профиль, заявку нужно отправить заново.</p> :
              <button className="button primary" disabled={busy || !canSubmit} onClick={() => task(async () => { await post('/me/moderation'); }, 'Заявка отправлена. Статус обновится автоматически.')}>{busy ? 'Отправляем…' : 'Отправить аккаунт на модерацию'}</button>}
            {pendingReview && <button className="text-button" disabled={busy} onClick={() => task(async () => {}, 'Статус обновлён')}>Проверить статус</button>}
          </>}
        </section>
      )}
      <div className={`profile-grid ${!approved ? 'profile-setup-grid' : ''}`}>
        <section className="card stack">
          <div className="flex items-center gap-4">
            <label className="avatar-upload" id="profile-avatar">
              <Avatar name={user.username} url={user.avatar_url} size={72} />
              <Camera size={18} />
              <input
                aria-label="Загрузить аватар"
                id="avatar-file"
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
                  ? "Исполнитель"
                  : user.role === "superadmin"
                    ? "Администратор"
                    : "Заказчик"}
              </span>
            </div>
          </div>
          <label className="button secondary" htmlFor="avatar-file">{busy ? 'Сохраняем…' : user.avatar_url ? 'Изменить аватар' : 'Загрузить аватар'}</label>
          <p className="hint">PNG, JPG, WebP или GIF · до 50 МБ. Аватар сохраняется сразу.</p>
          {settingUp ? <section id="personal-data" className="stack"><h2>Личные данные</h2><p className="hint">Все три поля обязательны. Имя в сервисе видно другим пользователям.</p>{personalForm}</section> : <button className="button secondary" id="personal-data" onClick={() => setEditing(true)}>
            Редактировать профиль
          </button>}
          <details className="profile-finances" open={approved || undefined}><summary>Баланс и пополнение</summary>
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
          </details>
          {user.role === "customer" && (
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => setConfirmation({ title: 'Стать исполнителем?', description: 'Понадобится заполнить услуги, добавить портфолио и пройти проверку. Заказывать услуги вы по-прежнему сможете.', run: async () => {
                  await api("/me/designer", {
                    method: "PUT",
                    body: JSON.stringify({ display_name: user.username }),
                  });
                } })}
            >
              <Palette size={18} />
              Стать исполнителем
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
        {approved && <section>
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
        </section>}
      </div>
      {user.role === "designer" && designer && (
        <>
          <h2 className="section-title" id="designer-data">Услуги и навыки</h2>
          <p
            className={designer.profile.is_verified ? 'alert success' : 'hint mb-4'}
          >
            {designer.profile.is_verified
              ? "Профиль одобрен. Вы можете откликаться на заказы."
              : designer.profile.is_moderated
                ? "Профиль отклонён. Дополните его и отправьте повторно."
                : pendingReview ? "Аккаунт отправлен на проверку. Изменения потребуют повторной отправки." : "Сохраните услуги и добавьте примеры работ. Затем отправьте аккаунт на проверку."}
          </p>
          <form
            className="card stack"
            onSubmit={saveDesigner}
            onChange={() => setDesignerDirty(true)}
            key={JSON.stringify(designer.profile)}
          >
            <div className="two-cols">
              <label>
                Имя исполнителя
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
                  required
                  defaultValue={designer.profile.skills.join(", ")}
                  placeholder="Figma, Photoshop, 3D"
                />
              </label>
            </div>
            <label>
              О себе
              <textarea
                name="bio"
                required
                minLength={10}
                placeholder="Какие задачи вы решаете? Расскажите об опыте и стиле работы. Минимум 10 символов."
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
              {busy ? 'Сохраняем…' : 'Сохранить профиль исполнителя'}
            </button>
            <p className="hint" aria-live="polite">{designerDirty ? 'Изменения ещё не сохранены' : 'Показаны сохранённые данные'}</p>
          </form>
          <h2 className="section-title" id="portfolio-data">
            Портфолио · {designer.portfolio.length}/20
          </h2>
          <p className="hint mb-4">Добавьте от 1 до 20 примеров: дизайн, кадры из видео или скриншоты приложений. Изображения сохраняются сразу после загрузки.</p>
          <label className="upload-zone mb-5">
            <span className="button secondary">{busy ? 'Загрузка…' : 'Добавить работы в портфолио'}</span>
            <input
              className="sr-only"
              aria-label="Добавить изображения в портфолио"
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
                  onClick={() => setConfirmation({ title: 'Удалить работу?', description: 'Работа исчезнет из портфолио. После изменения портфолио потребуется повторная проверка аккаунта.', run: async () => {
                      await api(`/me/portfolio/${p.id}`, { method: "DELETE" });
                    } })}
                >
                  <Trash2 size={15} />
                  Удалить
                </button>
              </figure>
            ))}
          </div>
        </>
      )}
      {settingUp && <div className="setup-finish card stack"><h2>Последний шаг — проверка аккаунта</h2><p className="muted">{canSubmit ? 'Все обязательные разделы сохранены.' : 'Завершите шаги и сохраните изменения перед отправкой.'}</p><button className="button primary" disabled={busy || !canSubmit} onClick={() => task(async () => { await post('/me/moderation'); }, 'Заявка отправлена. Дождитесь одобрения.')}>Отправить на проверку</button><button className="text-button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>К списку шагов ↑</button></div>}
      <NotificationPreferences />
      <ChannelGate><p className="hint">Подписка подтверждена. Новые заказы и отклики доступны после одобрения аккаунта.</p></ChannelGate>
      <ReferralPanel />
      {editing && (
        <Modal title="Редактировать профиль" onClose={() => { setBasicDirty(false); close(); }}>
          {personalForm}
        </Modal>
      )}
      {confirmation && <Modal title={confirmation.title} onClose={() => { if (!busy) setConfirmation(null); }}><div className="stack"><p className="muted">{confirmation.description}</p><Alert text={error} /><button className="button primary" disabled={busy} onClick={() => task(async () => { await confirmation.run(); setConfirmation(null); })}>{busy ? 'Сохраняем…' : 'Подтвердить'}</button><button className="button secondary" disabled={busy} onClick={() => setConfirmation(null)}>Отмена</button></div></Modal>}
    </>
  );
}
