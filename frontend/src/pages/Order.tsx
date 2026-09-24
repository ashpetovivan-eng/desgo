import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link, useParams } from "react-router-dom";
import {
  Clock3,
  LockKeyhole,
  Paperclip,
  Send,
  Upload as UploadIcon,
  Star,
} from "lucide-react";
import { api, post, refreshSession, syncUser, uploadFiles } from "../api";
import { useAuth } from "../store";
import type { ChatMessage, Order } from "../types";
import {
  Alert,
  Avatar,
  Badge,
  Empty,
  FileLink,
  Loading,
  Modal,
  PageTitle,
  Stars,
  date,
  rub,
} from "../ui";

export function OrderPage() {
  const { id } = useParams(),
    user = useAuth((s) => s.user)!,
    [order, setOrder] = useState<Order | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [modal, setModal] = useState(""),
    [text, setText] = useState(""),
    [rating, setRating] = useState(5),
    [files, setFiles] = useState<File[]>([]);
  const close = useCallback(() => {
    setModal("");
    setText("");
    setFiles([]);
  }, []);
  const reload = useCallback(async () => {
    setOrder(await api<Order>(`/orders/${id}`));
  }, [id]);
  useEffect(() => {
    reload().catch((e) => setError(e.message));
    const timer = setInterval(() => reload().catch(() => {}), 15000);
    return () => clearInterval(timer);
  }, [reload]);
  async function action(path: string, data: unknown = {}) {
    setBusy(true);
    setError("");
    try {
      await post(`/orders/${id}/${path}`, data);
      await reload();
      await syncUser();
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submitModal(e: FormEvent) {
    e.preventDefault();
    if (modal === "submit") {
      setBusy(true);
      setError("");
      try {
        if (files.some(file => !order?.allowed_extensions.includes('.' + file.name.split('.').pop()?.toLowerCase())))
          throw new Error('Выберите файлы в форматах: ' + order?.allowed_extensions.join(', '));
        const result = await uploadFiles(files, id);
        await action("submit", {
          files: result.map((f) => f.file_url),
          description: text,
        });
      } catch (e) {
        setError((e as Error).message);
        setBusy(false);
      }
    } else
      await action(
        modal,
        modal === "reviews"
          ? { text, rating }
          : modal === "accept"
            ? {}
            : { text },
      );
  }
  if (!order)
    return (
      <>
        <Alert text={error} />
        {!error && <Loading />}
      </>
    );
  const owner = order.customer_id === user.id,
    assigned = order.assigned_designer_id === user.id,
    participant = owner || assigned || user.role === "superadmin";
  const revisionAllowed =
    order.revision_package === "premium"
      ? !!order.first_submitted_at &&
        Date.now() <
          new Date(order.first_submitted_at + "Z").getTime() + 48 * 3600000
      : order.revision_count < (order.revision_package === "base" ? 1 : 2);
  const titles: Record<string, string> = {
    responses: "Откликнуться на заказ",
    revision: "Запросить правку",
    appeal: "Подать апелляцию",
    reviews: "Оставить отзыв",
    submit: "Сдать работу",
    accept: "Принять работу",
    'admin-accept': 'Принять работу за заказчика',
  };
  return (
    <>
      <PageTitle title="Заказ" back action={<Badge status={order.status} />} />
      <Alert text={!modal ? error : ""} />
      {user.role === 'superadmin' && <section className="card stack mb-5"><h2>Действия администратора</h2><p className="muted">Проверьте результат по ТЗ и переписку. Приёмка завершит заказ и перечислит оплату исполнителю.</p>{order.status === 'submitted' && <><p className="hint">Работа на проверке с {date(order.updated_at)}. Причину вмешательства увидят обе стороны в чате.</p><button className="button primary" onClick={() => setModal('admin-accept')}>Принять за заказчика</button></>}{order.status === 'disputed' && <Link className="button secondary" to="/admin">Рассмотреть апелляцию в управлении</Link>}</section>}
      <div className="next-action card mb-5"><strong>Что дальше</strong><p>{order.status === 'open' ? owner ? 'Дождитесь откликов и выберите исполнителя ниже.' : 'Изучите задачу и отправьте отклик с примерами работ.' : order.status === 'in_progress' || order.status === 'revision' ? assigned ? 'Обсудите детали в чате. Когда работа будет готова, нажмите «Сдать работу».' : 'Исполнитель работает над задачей. Детали можно уточнить в чате.' : order.status === 'submitted' ? owner ? 'Откройте файлы работы. Затем примите результат или запросите правку.' : 'Работа отправлена. Ожидайте решения заказчика.' : order.status === 'disputed' ? 'Спор рассматривает администратор. Пояснения и файлы можно добавить в чат.' : order.status === 'completed' ? 'Заказ завершён. Файлы и переписка доступны ниже.' : 'Деньги возвращены заказчику. История заказа сохранена.'}</p></div>
      <div className="detail-grid">
        <div>
          <section className="card stack">
            <h1>{order.title}</h1>
            <p className="preserve muted">{order.description}</p>
            <div className="flex items-center gap-3">
              <Avatar
                name={order.customer.username}
                url={order.customer.avatar_url}
                size={36}
              />
              <div>
                <strong>{order.customer.username}</strong>
                <small className="block muted">
                  Заказчик · {date(order.created_at)}
                </small>
              </div>
            </div>
            <div className="detail-numbers">
              <div>
                <small>Стоимость заказа</small>
                <strong>{rub(order.final_price)}</strong>
              </div>
              <div>
                <small>
                  <Clock3 size={13} /> Срок
                </small>
                <strong>{order.deadline_hours} ч</strong>
              </div>
            </div>
            {order.assigned_at && (
              <p className="hint">
                Сдать до{" "}
                {date(
                  new Date(
                    new Date(order.assigned_at + "Z").getTime() +
                      order.deadline_hours * 3600000,
                  )
                    .toISOString()
                    .replace("Z", ""),
                )}
              </p>
            )}
            <div className="escrow-note">
              <LockKeyhole size={16} />
              {["completed", "refunded"].includes(order.status)
                ? "Расчёты по заказу завершены"
                : "Деньги зарезервированы до завершения заказа"}
            </div>
            <p className="hint">
              Пакет {order.revision_package} · Использовано правок:{" "}
              {order.revision_count}
              {order.revision_package === "premium"
                ? " · Окно 48 ч с первой сдачи"
                : ` из ${order.revision_package === "base" ? 1 : 2}`}
            </p>
            {assigned && (
              <p className="hint">
                Ваша выплата после приёмки:{" "}
                {rub(Number(order.final_price) * 0.85)}. Комиссия — 15%.
              </p>
            )}
            <div className="stack gap-3">
              {order.status === "open" &&
                !owner &&
                user.role === "designer" &&
                !order.responses.length && (
                  <button
                    className="button primary"
                    onClick={() => setModal("responses")}
                  >
                    Откликнуться
                  </button>
                )}
              {order.status === "open" &&
                !owner &&
                user.role === "customer" && (
                  <Link className="button secondary" to="/profile">
                    Стать исполнителем для отклика
                  </Link>
                )}
              {assigned &&
                ["in_progress", "revision"].includes(order.status) && (
                  <button
                    className="button primary"
                    onClick={() => setModal("submit")}
                  >
                    <UploadIcon size={18} />
                    Сдать работу
                  </button>
                )}
              {owner && order.status === "submitted" && (
                <>
                  <button
                    className="button primary"
                    onClick={() => setModal("accept")}
                  >
                    Принять работу
                  </button>
                  <button
                    className="button secondary"
                    disabled={!revisionAllowed}
                    onClick={() => setModal("revision")}
                  >
                    {revisionAllowed ? "Запросить правку" : "Правки исчерпаны"}
                  </button>
                </>
              )}
              {(owner || assigned) &&
                ["in_progress", "submitted", "revision"].includes(
                  order.status,
                ) && (
                  <button
                    className="text-button danger"
                    onClick={() => setModal("appeal")}
                  >
                    Подать апелляцию
                  </button>
                )}
              {owner && order.status === "completed" && !order.review && (
                <button
                  className="button primary"
                  onClick={() => setModal("reviews")}
                >
                  Оставить отзыв
                </button>
              )}
            </div>
          </section>
          {order.appeal && (
            <section className="card mt-4">
              <h2>Апелляция</h2>
              <p className="preserve muted mt-3">{order.appeal.reason}</p>
              <p className="hint mt-3">
                {order.appeal.status === "pending"
                  ? "Ожидает решения администратора"
                  : order.appeal.resolution}
              </p>
            </section>
          )}
          {order.files.length > 0 && (
            <section className="card mt-4">
              <h2 className="mb-4">Файлы работы</h2>
              {order.files.map((f, i) => (
                <div className="mb-3" key={f.id}>
                  <FileLink
                    url={f.file_url}
                    label={`Файл ${i + 1} · ${f.file_type.split("/")[1]}`}
                  />
                  {f.description && (
                    <p className="hint preserve">{f.description}</p>
                  )}
                </div>
              ))}
            </section>
          )}
          {order.review && owner && (
            <section className="card mt-4">
              <Stars rating={order.review.rating} />
              <p className="preserve mt-3">{order.review.text}</p>
              <p className="hint mt-3">
                {order.review.is_moderated
                  ? order.review.is_approved
                    ? "Отзыв опубликован"
                    : "Отзыв отклонён модератором"
                  : "Отзыв на модерации"}
              </p>
            </section>
          )}
          {(owner || order.responses.length > 0) && (
            <>
              <h2 className="section-title">
                Отклики · {order.responses.length}
              </h2>
              {order.responses.length ? (
                order.responses.map((r) => (
                  <section className="card stack mb-3" key={r.id}>
                    <Link
                      className="flex gap-3 items-center"
                      to={`/designers/${r.designer.id}`}
                    >
                      <Avatar
                        name={r.profile.display_name}
                        url={r.designer.avatar_url}
                      />
                      <div>
                        <h3>{r.profile.display_name}</h3>
                        <Stars rating={r.designer.rating} />
                      </div>
                    </Link>
                    <div className="chips">
                      {r.profile.skills.map((s) => (
                        <span className="tag" key={s}>
                          {s}
                        </span>
                      ))}
                    </div>
                    <p className="preserve muted">{r.message}</p>
                    <Link
                      className="text-button"
                      to={`/designers/${r.designer.id}`}
                    >
                      Посмотреть портфолио →
                    </Link>
                    {owner && order.status === "open" ? (
                      <button
                        disabled={busy}
                        className="button secondary"
                        onClick={() => action(`assign/${r.id}`)}
                      >
                        Выбрать исполнителя
                      </button>
                    ) : (
                      <p className="hint">
                        {r.status === "accepted"
                          ? "Исполнитель выбран"
                          : r.status === "rejected"
                            ? "Выбран другой исполнитель"
                            : "Отклик отправлен"}
                      </p>
                    )}
                  </section>
                ))
              ) : (
                <Empty title="Ожидаем первые отклики">
                  Исполнители увидят ваш заказ в ленте.
                </Empty>
              )}
            </>
          )}
        </div>
        {participant && <Chat orderId={order.id} status={order.status} />}
      </div>
      {modal && (
        <Modal title={titles[modal]} onClose={close}>
          <form onSubmit={submitModal} className="stack">
            {modal === 'admin-accept' && <p className="muted">Исполнителю будет перечислено {rub(Number(order.final_price) * 0.85)}. Комиссия — 15%, реферальный бонус рассчитывается по обычным правилам. Подтвердите соответствие работы ТЗ и укажите, почему требуется ваше вмешательство.</p>}
            {modal === "accept" ? (
              <p className="muted">
                Подтвердите, что результат вас устраивает. После приёмки{" "}
                {rub(Number(order.final_price) * 0.85)} будет перечислено
                исполнителю, комиссия платформы составит 15%.
              </p>
            ) : (
              <>
                {modal === "reviews" && (
                  <div className="rating-input" aria-label="Оценка">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-label={`${n} звёзд`}
                        aria-pressed={rating === n}
                        onClick={() => setRating(n)}
                      >
                        <Star
                          fill={n <= rating ? "currentColor" : "none"}
                          size={30}
                        />
                      </button>
                    ))}
                  </div>
                )}
                {modal === "submit" && (
                  <label className="upload-zone">
                    <UploadIcon />
                    Выберите файлы работы
                    <input
                      type="file"
                      accept={order.allowed_extensions.join(',')}
                      multiple
                      required
                      onChange={(e) =>
                        setFiles(Array.from(e.target.files || []))
                      }
                    />
                    <small>
                      До 50 МБ на файл · {order.allowed_extensions.join(', ')}
                    </small>
                  </label>
                )}
                <label>
                  {modal === 'admin-accept' ? 'Причина приёмки администратором' : modal === "submit" ? "Комментарий к работе" : "Сообщение"}
                  <textarea
                    rows={4}
                    maxLength={modal === "submit" ? 2000 : 5000}
                    required={modal !== "submit"}
                    minLength={modal === 'admin-accept' ? 10 : undefined}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={
                      modal === "revision"
                        ? "Опишите, что нужно изменить…"
                        : modal === "appeal"
                          ? "Опишите проблему для администратора…"
                          : "Напишите сообщение…"
                    }
                  />
                </label>
              </>
            )}
            <Alert text={error} />
            <button className="button primary" disabled={busy}>
              {busy
                ? "Отправка…"
                : modal === "accept" || modal === 'admin-accept'
                  ? "Подтвердить приёмку"
                  : "Отправить"}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

function Chat({ orderId, status }: { orderId: string; status: string }) {
  const user = useAuth((s) => s.user)!,
    [messages, setMessages] = useState<ChatMessage[]>([]),
    [text, setText] = useState(""),
    [attachments, setAttachments] = useState<string[]>([]),
    [online, setOnline] = useState(false),
    [error, setError] = useState(""),
    [uploading, setUploading] = useState(false),
    [sending, setSending] = useState(false),
    socket = useRef<WebSocket | null>(null),
    end = useRef<HTMLDivElement>(null),
    pending = useRef<number | undefined>();
  useEffect(() => {
    let disposed = false,
      timer: ReturnType<typeof setTimeout>;
    async function connect() {
      try {
        await api("/me");
        if (disposed) return;
        const ws = new WebSocket(
          `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/ws/orders/${orderId}`,
        );
        socket.current = ws;
        ws.onopen = () =>
          ws.send(JSON.stringify({ token: useAuth.getState().access_token }));
        ws.onmessage = (e) => {
          const event = JSON.parse(e.data);
          if (event.type === "ready") {
            setOnline(true);
            setError("");
            api<ChatMessage[]>(`/orders/${orderId}/messages`)
              .then((history) =>
                setMessages((existing) => {
                  const all = new Map(history.map((m) => [m.id, m]));
                  existing.forEach((m) => all.set(m.id, m));
                  return [...all.values()].sort((a, b) =>
                    a.created_at.localeCompare(b.created_at),
                  );
                }),
              )
              .catch((e) => setError(e.message));
          }
          if (event.type === "message") {
            setMessages((prev) =>
              prev.some((m) => m.id === event.message.id)
                ? prev
                : [...prev, event.message],
            );
            if (event.message.sender_id === user.id) {
              clearTimeout(pending.current);
              setSending(false);
              setText("");
              setAttachments([]);
            }
          }
          if (event.type === "error") {
            setError(event.detail);
            setSending(false);
            clearTimeout(pending.current);
          }
        };
        ws.onclose = () => {
          setOnline(false);
          setSending(false);
          if (!disposed)
            timer = setTimeout(async () => {
              await refreshSession();
              connect();
            }, 3000);
        };
        ws.onerror = () => setError("Чат переподключается…");
      } catch (e) {
        if (!disposed) {
          setError((e as Error).message);
          timer = setTimeout(connect, 5000);
        }
      }
    }
    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(pending.current);
      socket.current?.close();
    };
  }, [orderId, user.id, status]);
  useEffect(() => {
    let active = true;
    const refresh = () => api<ChatMessage[]>(`/orders/${orderId}/messages`).then(history => {
      if (active) setMessages(existing => {
        if (JSON.stringify(existing) === JSON.stringify(history)) return existing;
        const all = new Map(existing.map(m => [m.id, m]));
        history.forEach(m => all.set(m.id, m));
        return [...all.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
      });
    }).catch(() => {});
    refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [orderId]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);
  async function attach(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setError("");
    try {
      if (files.length + attachments.length > 10)
        throw new Error("Не более 10 вложений");
      const result = await uploadFiles(files);
      setAttachments((a) => [...a, ...result.map((f) => f.file_url)]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }
  function send(e: FormEvent) {
    e.preventDefault();
    if (!online || sending || (!text.trim() && !attachments.length)) return;
    setSending(true);
    socket.current?.send(JSON.stringify({ text, attachments }));
    pending.current = window.setTimeout(() => {
      setSending(false);
      setError(
        "Не получено подтверждение отправки. Проверьте историю перед повтором.",
      );
    }, 10000);
  }
  return (
    <section className="card chat">
      <header>
        <h2>Чат заказа</h2>
        <small className={online ? "verified" : "muted"}>
          {online ? "● На связи" : "Подключение…"}
        </small>
      </header>
      <div className="messages" aria-live="polite">
        {messages.length ? (
          messages.map((m) => (
            <div
              key={m.id}
              className={`message ${m.sender_id === user.id ? "own" : ""}`}
            >
              <small>{m.sender_role === 'superadmin' && <span className="admin-chat-badge">Администратор</span>}{m.sender_name || (m.sender_id === user.id ? 'Вы' : 'Участник заказа')}</small>
              <p className="preserve">{m.text}</p>
              {m.attachments.map((url, i) => (
                <FileLink key={url} url={url} label={`Вложение ${i + 1}`} />
              ))}
              <small>{date(m.created_at)}</small>
            </div>
          ))
        ) : (
          <Empty title="Начните обсуждение">
            Сообщения и файлы останутся в заказе.
          </Empty>
        )}
        <div ref={end} />
      </div>
      <Alert text={error} />
      <p className="hint px-3">Скрепка — прикрепить файл. Фото и MP4 можно посмотреть в чате и скачать без сжатия. До 50 МБ на файл.</p>
      {attachments.length > 0 && (
        <div className="chips p-3">
          {attachments.map((a, i) => (
            <button
              className="chip"
              key={a}
              onClick={() => setAttachments((x) => x.filter((v) => v !== a))}
            >
              Файл {i + 1} ×
            </button>
          ))}
        </div>
      )}
      <form className="chat-input" onSubmit={send}>
        <label className="icon-button" aria-label="Прикрепить файлы">
          <Paperclip size={20} />
          <input
            className="sr-only"
            type="file"
            multiple
            disabled={uploading || sending}
            onChange={(e) => {
              attach(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <input
          aria-label="Сообщение"
          placeholder={uploading ? "Загрузка…" : "Сообщение…"}
          value={text}
          maxLength={5000}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          className="icon-button send"
          aria-label="Отправить сообщение"
          disabled={
            !online ||
            uploading ||
            sending ||
            (!text.trim() && !attachments.length)
          }
        >
          <Send size={19} />
        </button>
      </form>
    </section>
  );
}
