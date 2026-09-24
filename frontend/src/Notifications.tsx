import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, post } from './api';
import { useAuth } from './store';
import { Alert } from './ui';

export interface Specialization { id: string; name: string; categories: string[] }
interface Preferences { topics: string[]; enabled: boolean; new_orders: boolean; events: boolean; campaigns: boolean; linked: boolean; blocked: boolean }
export function NotificationPreferences({ onSaved, specializationTarget }: { onSaved?: () => Promise<void>; specializationTarget?: HTMLElement | null }) {
  const user = useAuth(s => s.user)!;
  const [topics, setTopics] = useState<Specialization[]>([]);
  const [pref, setPref] = useState<Preferences | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    Promise.all([api<Specialization[]>('/specializations'), api<Preferences>('/me/notifications')])
      .then(([topics, pref]) => { setTopics(topics); setPref(pref); }).catch(e => setError(e.message));
  }, []);
  async function save(next: Preferences) {
    const body = { topics: next.topics, enabled: next.enabled, new_orders: next.new_orders, events: next.events, campaigns: next.campaigns };
    await api('/me/notifications', { method: 'PUT', body: JSON.stringify(body) });
    setPref(await api<Preferences>('/me/notifications'));
    await onSaved?.();
  }
  async function task(fn: () => Promise<void>, message: string) {
    setBusy(true); setError(''); setMessage('');
    try { await fn(); setMessage(message); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function connect() {
    const tg = window.Telegram?.WebApp;
    if (!tg?.initData || !tg.requestWriteAccess || !tg.isVersionAtLeast('6.9'))
      throw new Error('Откройте профиль внутри Mini App в актуальной версии Telegram.');
    const accepted = await new Promise<boolean>(resolve => tg.requestWriteAccess!(resolve));
    if (!accepted) throw new Error('Разрешение не получено. Вы можете включить сообщения позже.');
    await save({ ...pref!, enabled: true });
  }
  return <section className="card stack mt-6" id="notifications">
    <h2>Уведомления</h2>
    <p className="muted">Бот может сообщать о событиях в заказах и новых задачах по вашим направлениям.</p>
    <Alert text={error} /><Alert text={message.startsWith("\u0421\u043f\u0435\u0446\u0438\u0430\u043b\u0438\u0437\u0430\u0446\u0438\u0438") ? "" : message} success />
    {pref && <>
      {user.role === 'designer' && specializationTarget && createPortal(<div className="card stack mb-4"><fieldset><legend>Ваши специализации</legend><p className="hint mb-3">Выберите направления работы. Они отображаются в профиле и используются для уведомлений о новых заказах. Изменение списка требует повторной модерации.</p><div className="chips">{topics.map(topic => <button type="button" className={`chip ${pref.topics.includes(topic.id) ? 'selected' : ''}`} aria-pressed={pref.topics.includes(topic.id)} key={topic.id} disabled={busy} onClick={() => setPref({ ...pref, topics: pref.topics.includes(topic.id) ? pref.topics.filter(id => id !== topic.id) : [...pref.topics, topic.id] })}>{topic.name}</button>)}</div></fieldset><Alert text={error} /><Alert text={message.startsWith("\u0421\u043f\u0435\u0446\u0438\u0430\u043b\u0438\u0437\u0430\u0446\u0438\u0438") ? message : ""} success /><button type="button" className="button secondary" disabled={busy} onClick={() => task(() => save(pref), 'Специализации сохранены')}>Сохранить специализации</button></div>, specializationTarget)}
      <p className="hint">{pref.enabled && !pref.blocked ? 'Сообщения бота подключены' : pref.blocked ? 'Бот заблокирован или не может написать. Разблокируйте его и подключите уведомления заново.' : 'Сообщения бота выключены'}</p>
      {!pref.linked && <p className="hint">Этот аккаунт не связан с Telegram. Настройка доставки доступна для аккаунта, созданного при входе через Mini App.</p>}
      <label className="notification-toggle"><input type="checkbox" checked={pref.events} onChange={e => setPref({ ...pref, events: e.target.checked })} />События заказов, сообщения, модерация и баланс</label>
      {user.role === 'designer' && <label className="notification-toggle"><input type="checkbox" checked={pref.new_orders} onChange={e => setPref({ ...pref, new_orders: e.target.checked })} />Новые заказы по моим специализациям</label>}
      <label className="notification-toggle"><input type="checkbox" checked={pref.campaigns} onChange={e => setPref({ ...pref, campaigns: e.target.checked })} />Новости и рассылки DesGo (по желанию)</label>
      {user.role === 'designer' && pref.new_orders && !pref.topics.length && <p className="hint">Выберите хотя бы одну специализацию в разделе «Услуги и навыки» для уведомлений о новых заказах.</p>}
      <button className="button secondary" disabled={busy} onClick={() => task(() => save(pref), 'Настройки сохранены')}>Сохранить настройки уведомлений</button>
      {(!pref.enabled || pref.blocked) ? <button className="button primary" disabled={busy || !pref.linked} onClick={() => task(connect, 'Уведомления подключены. Можно отправить проверочное сообщение.')}>Разрешить сообщения от бота</button> : <>
        <button className="button secondary" disabled={busy} onClick={() => task(async () => { await post('/me/notifications/test'); }, 'Проверочное сообщение добавлено в очередь отправки.')}>Отправить мне проверочное сообщение</button>
        <button className="text-button" disabled={busy} onClick={() => task(() => save({ ...pref, enabled: false }), 'Все сообщения бота отключены')}>Отключить все сообщения бота</button>
      </>}
    </>}
  </section>;
}
