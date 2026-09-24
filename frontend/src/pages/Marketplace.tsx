import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Plus,
  Search,
  Clock3,
  MessageSquare,
  LockKeyhole,
  Check,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";
import { api, post, syncUser } from "../api";
import type { Specialization } from '../Notifications';
import { useAuth } from "../store";
import type { Category, Order, Designer } from "../types";
import {
  Alert,
  Avatar,
  Badge,
  Empty,
  Loading,
  PageTitle,
  Stars,
  rub,
  statuses,
} from "../ui";

export function OrdersPage({ mine = false, administrative = false }: { mine?: boolean; administrative?: boolean }) {
  const [page, setPage] = useState(0);
  const [orders, setOrders] = useState<Order[]>([]),
    [categories, setCategories] = useState<Category[]>([]),
    [category, setCategory] = useState(""),
    [status, setStatus] = useState(""),
    [q, setQ] = useState(""),
    [min, setMin] = useState(""),
    [max, setMax] = useState(""),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    api<Category[]>("/categories")
      .then(setCategories)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    let live = true;
    setLoading(true);
    const timer = setTimeout(() => {
      const params = new URLSearchParams({
        mine: String(mine),
        all_orders: String(administrative),
        offset: String(administrative ? page * 50 : 0),
        limit: administrative ? '50' : '200',
        q,
        category_id: category,
        status: mine || administrative ? status : "",
        min_budget: min || "0",
        max_budget: max || "100000000",
      });
      api<Order[]>(`/orders?${params}`)
        .then((data) => {
          if (live) {
            setOrders(data);
            setError("");
          }
        })
        .catch((e) => live && setError(e.message))
        .finally(() => live && setLoading(false));
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [mine, administrative, page, q, category, status, min, max, retry]);
  useEffect(() => setPage(0), [q, category, status, min, max]);
  return (
    <>
      <PageTitle
        title={administrative ? 'Все заказы' : mine ? "Мои заказы" : "Лента заказов"}
        subtitle={
          administrative ? 'Откройте заказ, чтобы проверить файлы, переписку и ход работы.' : mine
            ? "Все ваши проекты в одном месте"
            : "Найдите задачу, в которой раскроется ваш талант"
        }
        action={
          !administrative && <Link
            className="button primary compact"
            to="/orders/new"
            aria-label="Новый заказ"
          >
            <Plus size={18} />
            <span>Новый заказ</span>
          </Link>
        }
      />
      <section className="filters">
        <div className="search">
          <Search size={18} />
          <input
            aria-label="Поиск заказов"
            placeholder="Найти заказ…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="filter-row">
          <select
            aria-label="Категория"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">Все категории</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {(mine || administrative) && (
            <select
              aria-label="Статус"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">Все статусы</option>
              {Object.entries(statuses).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          )}
          <input
            aria-label="Бюджет от"
            type="number"
            min="0"
            placeholder="От, ₽"
            value={min}
            onChange={(e) => setMin(e.target.value)}
          />
          <input
            aria-label="Бюджет до"
            type="number"
            min="0"
            placeholder="До, ₽"
            value={max}
            onChange={(e) => setMax(e.target.value)}
          />
        </div>
      </section>
      {(q || category || status || min || max) && <button className="text-button mb-4" onClick={() => { setQ(''); setCategory(''); setStatus(''); setMin(''); setMax(''); }}>Сбросить фильтры</button>}
      <Alert text={error} />
      {administrative && <div className="flex items-center gap-3 mb-4"><button className="button secondary compact" disabled={loading || page === 0} onClick={() => setPage(p => p - 1)}>Назад</button><span>Страница {page + 1}</span><button className="button secondary compact" disabled={loading || orders.length < 50} onClick={() => setPage(p => p + 1)}>Далее</button></div>}
      {error && (
        <button className="text-button" onClick={() => setRetry((x) => x + 1)}>
          Повторить загрузку
        </button>
      )}
      {loading ? (
        <Loading />
      ) : orders.length ? (
        <div className="order-grid">
          {orders.map((o) => (
            <Link className="card order-card" key={o.id} to={`/orders/${o.id}`}>
              <div className="flex justify-between items-center gap-2">
                <span className="eyebrow">
                  {categories.find((c) => c.id === o.category_id)?.name}
                </span>
                <Badge status={o.status} />
              </div>
              <h2>{o.title}</h2>
              <p className="line-clamp-2 muted">{o.description}</p>
              <div className="order-meta">
                <span>
                  <Clock3 size={14} />
                  {o.deadline_hours} ч
                </span>
                <span>
                  <MessageSquare size={14} />
                  {o.responses_count} откликов
                </span>
              </div>
              <div className="card-footer">
                <strong>{rub(o.final_price)}</strong>
                <ArrowRight size={18} />
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <Empty
          action={!administrative && <Link className="button secondary" to={mine ? '/orders/new' : '/my-orders'}>{mine ? 'Создать первый заказ' : 'Мои заказы'}</Link>}
          title={
            mine ? "Ваш первый проект впереди" : "Пока нет подходящих заказов"
          }
        >
          {administrative ? 'Попробуйте изменить фильтры или вернитесь на предыдущую страницу.' : mine
            ? "Создайте заказ или откликнитесь на задачу в ленте."
            : "Попробуйте изменить фильтры или опубликуйте свою задачу."}
        </Empty>
      )}
    </>
  );
}
const packages = [
  {
    id: "base",
    name: "Base",
    mult: 1,
    description: "1 правка",
    hint: "Для простой и понятной задачи",
  },
  {
    id: "standard",
    name: "Standard",
    mult: 1.2,
    description: "2 правки",
    hint: "Больше свободы для деталей",
  },
  {
    id: "premium",
    name: "Premium",
    mult: 1.5,
    description: "Безлимитные правки · 48 ч",
    hint: "48 часов с первой сдачи работы",
  },
];
export function CreateOrderPage() {
  const [specializations, setSpecializations] = useState<Specialization[]>([]);
  const [specialization, setSpecialization] = useState('');
  useEffect(() => { api<Specialization[]>('/specializations').then(setSpecializations).catch(() => {}); }, []);
  const navigate = useNavigate(),
    user = useAuth((s) => s.user)!,
    [step, setStep] = useState(1),
    [categories, setCategories] = useState<Category[]>([]),
    [title, setTitle] = useState(""),
    [description, setDescription] = useState(""),
    [category, setCategory] = useState(""),
    [budget, setBudget] = useState("100"),
    [deadline, setDeadline] = useState(24),
    [pack, setPack] = useState("base"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Category[]>("/categories")
      .then(setCategories)
      .catch((e) => setError(e.message));
  }, []);
  const price =
    Math.round(
      Number(budget) * (packages.find((p) => p.id === pack)?.mult || 1) * 100,
    ) / 100;
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (step === 1 && !category) {
      setError("Выберите категорию");
      return;
    }
    if (step < 3) {
      setStep(step + 1);
      return;
    }
    setBusy(true);
    try {
      const order = await post<Order>("/orders", {
        title,
        description,
        category_id: category,
        specialization,
        budget: Number(budget),
        deadline_hours: deadline,
        revision_package: pack,
      });
      await syncUser();
      navigate(`/orders/${order.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="form-page">
      <PageTitle title="Новый заказ" back />
      <p className="muted mb-4">Шаг {step} из 3 · {step === 1 ? 'Расскажите о задаче' : step === 2 ? 'Укажите бюджет и срок' : 'Проверьте стоимость перед публикацией'}</p>
      <div className="steps">
        {["Задача", "Бюджет и срок", "Правки"].map((s, i) => (
          <div className={step >= i + 1 ? "active" : ""} key={s}>
            <span>{step > i + 1 ? <Check size={14} /> : i + 1}</span>
            <small>{s}</small>
          </div>
        ))}
      </div>
      <form onSubmit={submit} className="stack order-form">
        {step === 1 && (
          <>
            <label>
              Название задачи
              <input
                placeholder="Что нужно сделать? Например, обложка для YouTube"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                minLength={3}
                maxLength={150}
                required
              />
            </label>
            <fieldset>
              <legend>Категория</legend>
              <div className="chips">
                {categories.map((c) => (
                  <button
                    type="button"
                    className={`chip ${category === c.id ? "selected" : ""}`}
                    aria-pressed={category === c.id}
                    key={c.id}
                    onClick={() => { setCategory(c.id); setSpecialization(''); }}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </fieldset>
            <label>
              Описание
              <textarea
                placeholder="Опишите задачу подробно… Прикрепите ссылки на референсы, если есть."
                rows={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                minLength={10}
                maxLength={10000}
                required
              />
            </label>
            {category && <><label>Специализация исполнителя<select value={specialization} onChange={e => setSpecialization(e.target.value)}><option value="">Любая в этой категории</option>{specializations.filter(t => t.categories.includes(categories.find(c => c.id === category)?.slug || '')).map(t => <option value={t.id} key={t.id}>{t.name}</option>)}</select><small>Уточните направление, чтобы уведомление получили подходящие исполнители.</small></label><p className="hint">Форматы готовой работы: {categories.find(c => c.id === category)?.allowed_extensions.join(', ')}. Ограничения действуют при сдаче результата, материалы для обсуждения можно отправлять в чат.</p></>}
          </>
        )}
        {step === 2 && (
          <>
            <label>
              Ваш бюджет, ₽
              <input
                type="number"
                min={100}
                max={10000000}
                step="0.01"
                required
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
              <small>Минимальный бюджет — 100 ₽</small>
            </label>
            <fieldset>
              <legend>Срок выполнения</legend>
              <div className="chips">
                {[12, 24, 48, 72, 168].map((h) => (
                  <button
                    type="button"
                    key={h}
                    aria-pressed={deadline === h}
                    className={`chip ${deadline === h ? "selected" : ""}`}
                    onClick={() => setDeadline(h)}
                  >
                    {h === 168 ? "7 дней" : `${h} ч`}
                  </button>
                ))}
              </div>
              <p className="hint">Срок отсчитывается с выбора исполнителя.</p>
            </fieldset>
            <p className="hint flex gap-2">
              <LockKeyhole size={16} />
              Деньги будут зарезервированы при публикации. Исполнитель получит оплату после принятия работы.
            </p>
          </>
        )}
        {step === 3 && (
          <>
            <fieldset>
              <legend>Пакет правок</legend>
              <div className="stack gap-3">
                {packages.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`package ${pack === p.id ? "selected" : ""}`}
                    aria-pressed={pack === p.id}
                    onClick={() => setPack(p.id)}
                  >
                    <div>
                      <strong>
                        {p.name} <span>×{p.mult.toFixed(1)}</span>
                      </strong>
                      <p>{p.description}</p>
                      <small>{p.hint}</small>
                    </div>
                    <span className="radio">
                      {pack === p.id && <Check size={13} />}
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="summary card">
              <h2>{title}</h2>
              <p className="muted">{categories.find(c => c.id === category)?.name}</p>
              <div>
                <span>Бюджет</span>
                <span>{rub(budget)}</span>
              </div>
              <div>
                <span>Срок</span>
                <span>{deadline} ч</span>
              </div>
              <div className="total">
                <strong>Будет заморожено</strong>
                <strong>{rub(price)}</strong>
              </div>
              <small>На вашем балансе: {rub(user.balance)}</small>
            </div>
            {Number(user.balance) < price && (
              <div className="stack"><Alert text={`Не хватает ${rub(price - Number(user.balance))}. Передайте администратору свой ID для пополнения.`} /><code className="user-id">{user.id}</code><p className="hint">ID можно выделить и скопировать. После пополнения нажмите кнопку ниже — введённая задача сохранится на этом экране.</p><button type="button" className="button secondary" onClick={() => syncUser().catch(e => setError(e.message))}>Обновить баланс</button></div>
            )}
          </>
        )}
        <Alert text={error} />
        <div className="form-actions">
          {step > 1 && (
            <button
              className="button secondary"
              type="button"
              onClick={() => setStep(step - 1)}
            >
              Назад
            </button>
          )}
          <button
            className="button primary"
            disabled={busy || (step === 3 && Number(user.balance) < price)}
          >
            {busy
              ? "Публикуем…"
              : step === 3
                ? "Опубликовать задачу"
                : "Продолжить"}
          </button>
        </div>
      </form>
    </div>
  );
}
export function DesignersPage() {
  const [data, setData] = useState<Designer[] | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    api<Designer[]>("/designers")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  return (
    <>
      <PageTitle
        title="Исполнители"
        subtitle="Специалисты по дизайну, монтажу и программированию"
      />
      <Alert text={error} />
      {!data && !error ? (
        <Loading />
      ) : data?.length ? (
        <div className="order-grid">
          {data.map((d) => (
            <Link
              to={`/designers/${d.id}`}
              key={d.id}
              className="card designer-card"
            >
              <Avatar
                name={d.profile.display_name}
                url={d.avatar_url}
                size={60}
              />
              <h2>{d.profile.display_name}</h2>
              <Stars rating={d.rating} />
              <p className="muted line-clamp-2">
                {d.profile.bio || "Исполнитель DesGo"}
              </p>
              <div className="chips">
                {[...new Set([...(d.specializations || []), ...d.profile.skills])].map((s) => (
                  <span className="tag" key={s}>
                    {s}
                  </span>
                ))}
              </div>
              <strong>от {rub(d.profile.min_budget)}</strong>
            </Link>
          ))}
        </div>
      ) : (
        <Empty title="Исполнители скоро появятся">
          Здесь будут профили, одобренные модератором.
        </Empty>
      )}
    </>
  );
}
export function DesignerPage() {
  const { id } = useParams(),
    [data, setData] = useState<Designer | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    api<Designer>(`/designers/${id}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [id]);
  return (
    <>
      <PageTitle title="Профиль исполнителя" back />
      <Alert text={error} />
      {!data ? (
        !error && <Loading />
      ) : (
        <>
          <section className="card stack">
            <div className="flex gap-4 items-center">
              <Avatar
                name={data.profile.display_name}
                url={data.avatar_url}
                size={72}
              />
              <div>
                <h1>{data.profile.display_name}</h1>
                <Stars rating={data.rating} />{" "}
                <span className="muted">{data.reviews_count} отзывов</span>
              </div>
            </div>
            {data.profile.is_verified && (
              <span className="verified">
                <ShieldCheck size={16} />
                Профиль проверен
              </span>
            )}
            <p className="preserve">{data.profile.bio}</p>
            <div className="chips">
              {[...new Set([...(data.specializations || []), ...data.profile.skills])].map((s) => (
                <span key={s} className="tag">
                  {s}
                </span>
              ))}
            </div>
            <strong>
              {rub(data.profile.min_budget)} — {rub(data.profile.max_budget)}
            </strong>
          </section>
          <h2 className="section-title">Портфолио · {data.portfolio.length}</h2>
          {data.portfolio.length ? (
            <div className="portfolio-grid">
              {data.portfolio.map((p) => (
                <figure className="card" key={p.id}>
                  <a href={p.file_url} target="_blank" rel="noreferrer">
                    <img
                      src={p.file_url}
                      alt={p.description || "Работа исполнителя"}
                    />
                  </a>
                  {p.description && <figcaption>{p.description}</figcaption>}
                </figure>
              ))}
            </div>
          ) : (
            <Empty title="Портфолио ещё не заполнено" />
          )}
          <h2 className="section-title">Отзывы</h2>
          {data.reviews.length ? (
            data.reviews.map((r) => (
              <div key={r.id} className="card mb-3">
                <Stars rating={r.rating} />
                <p className="preserve mt-3">{r.text}</p>
              </div>
            ))
          ) : (
            <Empty title="Пока нет отзывов" />
          )}
        </>
      )}
    </>
  );
}
