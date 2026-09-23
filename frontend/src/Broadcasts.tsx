import { useEffect, useState } from 'react';
import { api, post } from './api';
import { Alert, Empty, date } from './ui';
import type { Specialization } from './Notifications';
interface Campaign { id: string; text: string; audience: string; topic: string; status: string; created_at: string; recipients: number; counts: Record<string, number> }
export function Broadcasts() {
  const [rows, setRows] = useState<Campaign[]>([]);
  const [topics, setTopics] = useState<Specialization[]>([]);
  const [text, setText] = useState('');
  const [audience, setAudience] = useState('all');
  const [topic, setTopic] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Campaign | null>(null);
  const load = () => api<Campaign[]>('/admin/broadcasts').then(setRows);
  useEffect(() => {
    load().catch(e => setError(e.message));
    api<Specialization[]>('/specializations').then(setTopics).catch(e => setError(e.message));
    const timer = window.setInterval(() => { load().catch(() => {}); }, 10000);
    return () => window.clearInterval(timer);
  }, []);
  async function task(fn: () => Promise<void>) {
    setBusy(true); setError('');
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <div className="stack">
    <Alert text={error} />
    <form className="card stack" onSubmit={e => { e.preventDefault(); task(async () => { const draft = await post<Campaign>('/admin/broadcasts', { text, audience, topic }); setPreview(draft); }); }}>
      <h2>Рассылка от бота</h2><p className="muted">Только пользователям, которые разрешили сообщения бота и подписались на рассылки. Сначала создайте черновик и проверьте аудиторию.</p>
      <label>Получатели<select value={audience} onChange={e => setAudience(e.target.value)}><option value="all">Все подписчики</option><option value="customer">Заказчики</option><option value="designer">Исполнители</option></select></label>
      <label>Специализация<select value={topic} onChange={e => setTopic(e.target.value)}><option value="">Все специализации</option>{topics.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <label>Текст сообщения<textarea required minLength={3} maxLength={3000} rows={6} value={text} onChange={e => setText(e.target.value)} /></label>
      <button className="button secondary" disabled={busy}>Создать черновик и посмотреть</button>
    </form>
    {preview && <section className="card stack"><h2>Предпросмотр рассылки</h2><p className="preserve">{preview.text}</p><strong>Получателей сейчас: {preview.recipients}</strong><p className="hint">К сообщению добавится кнопка «Открыть DesGo». Итоговая аудитория определяется при запуске с учётом новых подписок и отписок.</p><button className="button primary" disabled={busy || !preview.recipients} onClick={() => task(async () => { await post(`/admin/broadcasts/${preview.id}/send`); setPreview(null); setText(''); })}>Подтвердить отправку подписчикам</button><button className="text-button" disabled={busy} onClick={() => setPreview(null)}>Оставить черновиком</button></section>}
    <h2>История рассылок</h2>
    {!rows.length && <Empty title="Рассылок пока нет" />}
    {rows.map(row => <section className="card stack" key={row.id}><small>{date(row.created_at)} · {row.status === 'draft' ? 'Черновик' : row.status === 'cancelled' ? 'Остановлена' : (row.counts.pending || row.counts.sending) ? 'Отправляется' : 'Обработана'}</small><p className="preserve">{row.text}</p><p className="hint">Получателей: {row.recipients} · Отправлено: {row.counts.sent || 0} · В очереди: {(row.counts.pending || 0) + (row.counts.sending || 0)} · Ошибок: {row.counts.failed || 0} · Пропущено: {row.counts.skipped || 0}</p>{row.status === 'draft' && <button className="button secondary" disabled={busy} onClick={() => setPreview(row)}>Предпросмотр и запуск</button>}{row.status !== 'cancelled' && <button className="text-button" disabled={busy} onClick={() => task(async () => { await post(`/admin/broadcasts/${row.id}/cancel`); if (preview?.id === row.id) setPreview(null); })}>Остановить / отменить</button>}</section>)}
    <p className="hint">Остановка отменяет ожидающие сообщения. Уже переданные Telegram сообщения не отзываются. Отправка идёт постепенно; при спящем сервере очередь продолжит работу после его запуска.</p>
  </div>;
}
