import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, post, syncUser } from "../api";
import type { Appeal, DesignerProfile, Review, User } from "../types";
import { Alert, Empty, Loading, Modal, PageTitle, Stars, rub } from "../ui";
interface Stats {
  users: number;
  orders: number;
  turnover: number;
  commission: number;
  escrow: number;
}
export function AdminPage() {
  const [stats, setStats] = useState<Stats | null>(null),
    [users, setUsers] = useState<User[]>([]),
    [designers, setDesigners] = useState<DesignerProfile[]>([]),
    [reviews, setReviews] = useState<Review[]>([]),
    [appeals, setAppeals] = useState<Appeal[]>([]),
    [tab, setTab] = useState("designers"),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(""),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<Appeal | null>(null);
  const close = useCallback(() => setSelected(null), []);
  const load = useCallback(async () => {
    const [s, u, d, r, a] = await Promise.all([
      api<Stats>("/admin/stats"),
      api<User[]>("/admin/users"),
      api<DesignerProfile[]>("/admin/designers"),
      api<Review[]>("/admin/reviews"),
      api<Appeal[]>("/admin/appeals"),
    ]);
    setStats(s);
    setUsers(u);
    setDesigners(d);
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
              ["В escrow", rub(stats.escrow)],
            ].map(([title, value]) => (
              <div className="card" key={title}>
                <small>{title}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <div className="tabs">
            {[
              ["designers", `Дизайнеры (${designers.length})`],
              ["reviews", "Отзывы"],
              ["appeals", "Апелляции"],
              ["balance", "Балансы"],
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
          {tab === "designers" &&
            (designers.length ? (
              designers.map((d) => (
                <div className="card stack mb-4" key={d.user_id}>
                  <h2>{d.display_name}</h2>
                  <p className="preserve muted">
                    {d.bio || "Описание не заполнено"}
                  </p>
                  <div className="chips">
                    {d.skills.map((s) => (
                      <span className="tag" key={s}>
                        {s}
                      </span>
                    ))}
                  </div>
                  <Link className="text-button" to={`/designers/${d.user_id}`}>
                    Проверить портфолио ({d.portfolio_count}) →
                  </Link>
                  <div className="flex gap-3">
                    <button
                      className="button primary compact"
                      disabled={busy}
                      onClick={() =>
                        action(`designers/${d.user_id}`, { approved: true })
                      }
                    >
                      Одобрить
                    </button>
                    <button
                      className="button secondary compact"
                      disabled={busy}
                      onClick={() =>
                        action(`designers/${d.user_id}`, { approved: false })
                      }
                    >
                      Отклонить
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <Empty title="Все профили проверены" />
            ))}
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
                  Оплатить дизайнеру, удержать 15%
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
