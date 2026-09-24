import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Snowflake } from "lucide-react";
import { Broadcasts } from '../Broadcasts';
import { OrdersPage } from './Marketplace';
import { api, post, syncUser } from "../api";
import type { Appeal, DesignerProfile, Portfolio, Review, User } from "../types";
import { Alert, Empty, Loading, Modal, PageTitle, Stars, rub } from "../ui";
interface Stats {
  users: number;
  orders: number;
  turnover: number;
  commission: number;
  referral_expenses: number;
  net_commission: number;
  escrow: number;
}
interface AccountApplication {
  user: User;
  profile: DesignerProfile | null;
  portfolio: Portfolio[];
}
export function AdminPage() {
  const [accounts, setAccounts] = useState<AccountApplication[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [stats, setStats] = useState<Stats | null>(null),
    [users, setUsers] = useState<User[]>([]),
    [reviews, setReviews] = useState<Review[]>([]),
    [appeals, setAppeals] = useState<Appeal[]>([]),
    [tab, setTab] = useState("accounts"),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(""),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<Appeal | null>(null);
  const close = useCallback(() => setSelected(null), []);
  const load = useCallback(async () => {
    setAccounts(await api<AccountApplication[]>('/admin/accounts'));
    const [s, u, r, a] = await Promise.all([
      api<Stats>("/admin/stats"),
      api<User[]>("/admin/users"),
      api<Review[]>("/admin/reviews"),
      api<Appeal[]>("/admin/appeals"),
    ]);
    setStats(s);
    setUsers(u);
    setReviews(r);
    setAppeals(a);
  }, []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);
  async function action(path: string, data: unknown) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await post(`/admin/${path}`, data);
      await load();
      await syncUser();
      setSuccess("Изменения сохранены");
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function balance(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    action("balance", {
      user_id: f.get("user_id"),
      amount: Number(f.get("amount")),
      description: f.get("description"),
    });
  }
  return (
    <>
      <PageTitle
        title="Управление DesGo"
        subtitle="Пользователи, модерация и расчёты"
      />
      <Alert text={error} />
      <Alert text={success} success />
      {!stats ? (
        !error && <Loading />
      ) : (
        <>
          <div className="stats-grid">
            {[
              ["Пользователи", stats.users],
              ["Заказы", stats.orders],
              ["Оборот", rub(stats.turnover)],
              ["Комиссия · 15%", rub(stats.commission)],
              ["Реферальные выплаты", rub(stats.referral_expenses || 0)],
              ["Комиссия после бонусов", rub(stats.net_commission ?? stats.commission)],
            ].map(([title, value]) => (
              <div className="card" key={title}>
                <small>{title}</small>
                <strong>{value}</strong>
              </div>
            ))}
            {Number(stats.escrow) > 0 && (
              <div className="card">
                <small className="flex items-center gap-2"><Snowflake size={16} aria-hidden="true" />Заморожено по всем заказам</small>
                <strong>{rub(stats.escrow)}</strong>
              </div>
            )}
          </div>
          <div className="tabs">
            {[
              ['orders', 'Все заказы'],
              ["accounts", `Аккаунты (${accounts.length})`],
              ["reviews", "Отзывы"],
              ["appeals", "Апелляции"],
              ["balance", "Балансы"],
              ["broadcasts", "Рассылки"],
            ].map(([id, title]) => (
              <button
                key={id}
                className={tab === id ? "active" : ""}
                onClick={() => setTab(id)}
              >
                {title}
              </button>
            ))}
          </div>
          <p className="hint mb-4">{tab === 'orders' ? '' : tab === 'broadcasts' ? 'Создайте черновик, проверьте текст и аудиторию, затем подтвердите отправку.' : tab === 'accounts' ? 'Проверьте данные и портфолио. При возврате укажите, что именно нужно исправить — пользователь увидит эту причину.' : tab === 'reviews' ? 'Одобренные отзывы появятся в профиле исполнителя.' : tab === 'appeals' ? 'Сначала откройте заказ и переписку, затем выберите решение по оплате.' : 'Выберите пользователя и укажите сумму. Пополнение и списание сохранятся в истории операций.'}</p>
          {tab === 'broadcasts' && <Broadcasts />}
          {tab === 'orders' && <OrdersPage administrative />}
          {tab === 'accounts' && (accounts.length ? accounts.map(({ user: applicant, profile, portfolio }) => (
            <section className="card stack mb-4" key={applicant.id}>
              <h2>{applicant.username} · {applicant.role === 'designer' ? 'Исполнитель' : 'Заказчик'}</h2>
              <img src={applicant.avatar_url} alt="Аватар заявителя" className="rounded-xl" width={80} height={80} />
              <p>{applicant.first_name} {applicant.last_name}</p>
              <small>ID: {applicant.id}</small>
              {profile && <>
                <h3>{profile.display_name}</h3><p className="preserve">{profile.bio}</p>
                <p>{profile.skills.join(', ')}</p>
                <p>{rub(profile.min_budget)} — {rub(profile.max_budget)}</p>
                <div className="portfolio-grid">{portfolio.map(item => <a key={item.id} href={item.file_url} target="_blank" rel="noreferrer"><img src={item.file_url} alt={item.description || 'Работа в портфолио'} /></a>)}</div>
              </>}
              <label>Причина отклонения<textarea maxLength={2000} value={reasons[applicant.id] || ''} onChange={e => setReasons({ ...reasons, [applicant.id]: e.target.value })} /></label>
              <div className="flex gap-3">
                <button className="button primary compact" disabled={busy} onClick={() => action(`accounts/${applicant.id}`, { approved: true })}>Одобрить аккаунт</button>
                <button className="button secondary compact" disabled={busy || (reasons[applicant.id] || '').trim().length < 3} onClick={() => action(`accounts/${applicant.id}`, { approved: false, reason: reasons[applicant.id] })}>Вернуть на доработку</button>
              </div>
            </section>
          )) : <Empty title="Нет аккаунтов на проверке" />)}
          {tab === "reviews" &&
            (reviews.length ? (
              reviews.map((r) => (
                <div key={r.id} className="card stack mb-4">
                  <Stars rating={r.rating} />
                  <p className="preserve">{r.text}</p>
                  <Link className="text-button" to={`/orders/${r.order_id}`}>
                    Посмотреть заказ →
                  </Link>
                  <p className="hint">
                    {r.is_moderated
                      ? r.is_approved
                        ? "Опубликован"
                        : "Отклонён"
                      : "На модерации"}
                  </p>
                  <div className="flex gap-3">
                    <button
                      className="button primary compact"
                      disabled={busy}
                      onClick={() =>
                        action(`reviews/${r.id}`, { approved: true })
                      }
                    >
                      Одобрить
                    </button>
                    <button
                      className="button secondary compact"
                      disabled={busy}
                      onClick={() =>
                        action(`reviews/${r.id}`, { approved: false })
                      }
                    >
                      Отклонить
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <Empty title="Отзывов пока нет" />
            ))}
          {tab === "appeals" &&
            (appeals.length ? (
              appeals.map((a) => (
                <div className="card stack mb-4" key={a.id}>
                  <h2>
                    {a.status === "pending" ? "Ожидает решения" : "Рассмотрена"}
                  </h2>
                  <p className="preserve">{a.reason}</p>
                  <Link className="text-button" to={`/orders/${a.order_id}`}>
                    Открыть заказ и переписку →
                  </Link>
                  {a.status === "pending" ? (
                    <button
                      className="button primary"
                      onClick={() => setSelected(a)}
                    >
                      Принять решение
                    </button>
                  ) : (
                    <p className="muted">{a.resolution}</p>
                  )}
                </div>
              ))
            ) : (
              <Empty title="Нет апелляций" />
            ))}
          {tab === "balance" && (
            <>
              <form className="card stack" onSubmit={balance}>
                <h2>Изменение баланса</h2>
                <label>
                  ID пользователя
                  <input
                    name="user_id"
                    aria-label="ID пользователя"
                    required
                    list="users"
                    placeholder="UUID пользователя"
                  />
                  <datalist id="users">
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.username} · {u.email}
                      </option>
                    ))}
                  </datalist>
                </label>
                <label>
                  Сумма, ₽
                  <input
                    name="amount"
                    type="number"
                    step="0.01"
                    required
                    min={-10000000}
                    max={10000000}
                    placeholder="1000 или −1000"
                  />
                  <small>
                    Положительная сумма — пополнение, отрицательная — списание.
                  </small>
                </label>
                <label>
                  Основание
                  <textarea
                    name="description"
                    required
                    minLength={3}
                    maxLength={500}
                    rows={2}
                  />
                </label>
                <button className="button primary" disabled={busy}>
                  Изменить баланс
                </button>
              </form>
              <h2 className="section-title">Пользователи</h2>
              <div className="stack">
                {users.map((u) => (
                  <div className="card user-row" key={u.id}>
                    <div>
                      <strong>{u.username}</strong>
                      <p className="muted">{u.email}</p>
                      <code>{u.id}</code>
                    </div>
                    <strong>{rub(u.balance)}</strong>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {selected && (
        <Modal title="Решение по апелляции" onClose={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              action(`appeals/${selected.id}/resolve`, {
                outcome: f.get("outcome"),
                resolution: f.get("resolution"),
              });
            }}
          >
            <label>
              Результат
              <select name="outcome">
                <option value="refund">Вернуть всю сумму заказчику</option>
                <option value="pay_designer">
                  Оплатить исполнителю, удержать 15%
                </option>
              </select>
            </label>
            <label>
              Обоснование
              <textarea
                name="resolution"
                required
                minLength={3}
                maxLength={3000}
                rows={4}
              />
            </label>
            <p className="hint">
              Решение завершит спор и выполнит расчёт по заказу.
            </p>
            <Alert text={error} />
            <button className="button primary" disabled={busy}>
              Подтвердить решение
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
