import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Gift, LockKeyhole } from 'lucide-react';
import { api, post } from './api';
import { Alert, date, rub } from './ui';

interface Channel { required: boolean; subscribed: boolean; linked: boolean; channel: string; url: string }
interface Referrals {
  link: string; invited: number; active: number; percent: number; earned: number;
  levels: { active: number; percent: number }[];
  history: { id: string; amount: number; percent: number; created_at: string }[];
}

export function ChannelGate({ children, allowExisting = false }: { children: React.ReactNode; allowExisting?: boolean }) {
  const [status, setStatus] = useState<Channel | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () => api<Channel>('/me/channel').then(s => { if (active) { setStatus(s); setError(''); } }).catch(e => { if (active) setError(e.message); });
    void load();
    const timer = window.setInterval(load, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  async function check() {
    setBusy(true); setError('');
    try {
      const s = await post<Channel>('/me/channel/check'); setStatus(s);
      if (s.required && !s.subscribed) setError(s.linked ? 'Подписка пока не найдена. Подпишитесь и повторите проверку через 10 секунд.' : 'Откройте DesGo из Telegram, чтобы подтвердить подписку.');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  if (allowExisting || (status && (!status.required || status.subscribed))) return children;
  return <section className="panel stack channel-gate">
    <LockKeyhole size={32} />
    <h2>Подпишитесь, чтобы начать работу</h2>
    <p className="muted">В канале {status?.channel || '@steelz_design'} — новости проекта. Подписка нужна для новых заказов и откликов. Текущие сделки остаются доступны.</p>
    <a className="button primary" href={status?.url || 'https://t.me/steelz_design'} target="_blank" rel="noreferrer" onClick={e => {
      const tg = window.Telegram?.WebApp;
      if (tg?.openTelegramLink) { e.preventDefault(); tg.openTelegramLink(status?.url || 'https://t.me/steelz_design'); }
    }}>Подписаться на канал</a>
    <button className="button secondary" disabled={busy} onClick={check}>{busy ? 'Проверяем…' : 'Проверить подписку'}</button>
    {status && !status.linked && <p className="muted">Для проверки нужен вход через Telegram. Откройте приложение кнопкой в чате с ботом.</p>}
    <Alert text={error} />
    <Link className="text-button" to="/my-orders">Перейти к моим заказам</Link>
    <Link className="text-button" to="/profile">Открыть профиль</Link>
  </section>;
}

export function ReferralPanel() {
  const [data, setData] = useState<Referrals | null>(null);
  const [error, setError] = useState(''), [copied, setCopied] = useState(false);
  useEffect(() => { api<Referrals>('/me/referrals').then(setData).catch(e => setError(e.message)); }, []);
  const next = data?.levels?.find(level => level.active > data.active);
  return <section className="panel stack referral-panel">
    <h2><Gift size={22} /> Приглашайте друзей</h2>
    <p className="muted">Получайте 5–20% нашей комиссии с завершённых заказов приглашённых заказчиков. Бонус поступает на ваш баланс DesGo.</p>
    <Alert text={error} />
    {data?.link && <>
      <label>Ваша ссылка<input readOnly value={data.link} onFocus={e => e.target.select()} /></label>
      <button className="button secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(data.link); setCopied(true); setError(''); }
        catch { setError('Выделите и скопируйте ссылку из поля выше.'); }
      }}>{copied ? 'Ссылка скопирована' : 'Скопировать приглашение'}</button>
      <div className="referral-metrics"><div><small>Приглашено</small><strong>{data.invited}</strong></div><div><small>Активных</small><strong>{data.active}</strong></div><div><small>Ваш процент</small><strong>{data.percent}%</strong></div><div><small>Начислено</small><strong>{rub(data.earned)}</strong></div></div>
      <p>{next ? `До уровня ${next.percent}% — ещё ${next.active - data.active} активных приглашённых.` : 'У вас максимальный уровень — 20% комиссии.'}</p>
      <div className="referral-levels">{data.levels.map(l => <span key={l.active} className={data.percent === l.percent ? 'active' : ''}>{l.active}+ активных · {l.percent}%</span>)}</div>
      <p className="muted">Активный приглашённый — новый пользователь с завершённой покупкой. При заказе на 1 000 ₽ ваша выплата — {rub(150 * data.percent / 100)}. Процент определяется при завершении каждого заказа, включая заказ, повысивший уровень. Приглашения друзей ваших друзей не учитываются.</p>
      <p className="muted">Ссылка учитывается при первой регистрации. За возвраты и заказы, в которых вы сами исполнитель, бонус не начисляется. Повторные покупки приглашённого тоже приносят бонус.</p>
      {!!data.history.length && <><h3>Последние начисления</h3>{data.history.map(r => <div key={r.id} className="referral-history"><span>{date(r.created_at)} · {r.percent}% комиссии</span><strong>+{rub(r.amount)}</strong></div>)}</>}
    </>}
  </section>;
}
