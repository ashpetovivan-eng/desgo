import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  LoaderCircle,
  X,
  FolderOpen,
  Star,
  Download,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { downloadFile, fileAccess, type FileAccess } from "./api";
export const rub = (value: number | string) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(Number(value));
export const date = (value: string) =>
  new Date(value + "Z").toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
export const statuses: Record<string, string> = {
  open: "Ищем исполнителя",
  in_progress: "В работе",
  submitted: "На проверке",
  revision: "Нужны правки",
  disputed: "Арбитраж",
  completed: "Завершён",
  refunded: "Возврат выполнен",
};
export function Badge({ status }: { status: string }) {
  return (
    <span className={`badge ${status}`}>{statuses[status] || status}</span>
  );
}
export function Avatar({
  name,
  url,
  size = 44,
}: {
  name: string;
  url?: string;
  size?: number;
}) {
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, minWidth: size }}
    >
      {url ? <img src={url} alt={name} /> : name?.slice(0, 2).toUpperCase()}
    </span>
  );
}
export function Stars({ rating }: { rating: number }) {
  return (
    <span className="stars">
      <Star size={13} fill="currentColor" />
      {Number(rating).toFixed(1)}
    </span>
  );
}
export function PageTitle({
  title,
  subtitle,
  back,
  action,
}: {
  title: string;
  subtitle?: string;
  back?: boolean;
  action?: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <header className="page-title">
      <div className="flex items-center gap-3">
        {back && (
          <button
            className="icon-button"
            aria-label="Назад"
            onClick={() => navigate(-1)}
          >
            <ArrowLeft size={19} />
          </button>
        )}
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>
      {action}
    </header>
  );
}
export function Empty({
  title = "Пока ничего нет",
  children,
  action,
}: {
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <FolderOpen size={42} strokeWidth={1.2} />
      <h3>{title}</h3>
      <p>{children}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}
export function Loading() {
  return (
    <div className="empty" role="status">
      <LoaderCircle className="spin" />
      Загрузка…
    </div>
  );
}
export function Alert({
  text,
  success = false,
}: {
  text: string;
  success?: boolean;
}) {
  return text ? (
    <div
      className={`alert ${success ? "success" : ""}`}
      role={success ? "status" : "alert"}
    >
      {success && <CheckCircle2 size={18} />} {text}
    </div>
  ) : null;
}
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    const prev = document.activeElement as HTMLElement;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") {
        const nodes = Array.from(
          document.querySelectorAll<HTMLElement>(
            '[role="dialog"] button,[role="dialog"] input,[role="dialog"] textarea,[role="dialog"] select',
          ),
        ).filter((n) => !(n as HTMLButtonElement).disabled);
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    document
      .querySelector<HTMLButtonElement>('[role="dialog"] button')
      ?.focus();
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = "";
      prev?.focus();
    };
  }, [onClose]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex justify-between items-center mb-6">
          <h2>{title}</h2>
          <button
            className="icon-button"
            aria-label="Закрыть"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
export function FileLink({
  url,
  label = "Скачать файл",
}: {
  url: string;
  label?: string;
}) {
  const [error, setError] = useState("");
  const [file, setFile] = useState<FileAccess | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setError('');
    fileAccess(url).then(data => { if (active) setFile(data); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [url, attempt]);
  return (
    <>
      {file?.file_type.startsWith('image/') && <a href={file.url + '&preview=true'} target="_blank" rel="noreferrer"><img src={file.url + '&preview=true'} alt={file.original_name} loading="lazy" style={{ maxWidth: '100%', maxHeight: 320, borderRadius: 12, objectFit: 'contain' }} onError={() => setError('Не удалось показать фото. Обновите предпросмотр или скачайте оригинал.')} /></a>}
      {file?.file_type.startsWith('video/') && <video src={file.url + '&preview=true'} controls playsInline preload="metadata" style={{ maxWidth: '100%', maxHeight: 320, borderRadius: 12 }} onError={() => setError('Не удалось воспроизвести видео. Обновите предпросмотр или скачайте оригинал.')} />}
      <button
        className="file-link"
        disabled={busy}
        onClick={async () => { setBusy(true); setError(''); try { await downloadFile(url); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }}
      >
        <Download size={16} />
        {busy ? 'Подготовка…' : file ? `Скачать ${file.original_name}` : label}
      </button>
      <Alert text={error} />
      {error && <button className="text-button" onClick={() => setAttempt(x => x + 1)}>Обновить предпросмотр</button>}
    </>
  );
}
