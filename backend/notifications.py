"""Transactional outbox. No live Telegram calls are made by request handlers."""
import asyncio
import logging
import os
from datetime import timedelta
from uuid import uuid4
import httpx
from sqlalchemy import select, or_
from .db import Session, acquire_write_lock
from .models import Notification, NotificationSettings, TelegramIdentity, User, AccountModeration, Broadcast, now
from .specializations import matches

logger = logging.getLogger(__name__)

async def eligible(db, uid, kind):
    user = await db.get(User, uid)
    settings = await db.get(NotificationSettings, uid)
    identity = await db.scalar(select(TelegramIdentity).where(TelegramIdentity.user_id == uid))
    if not user or user.is_banned or not identity or not settings or not settings.enabled or settings.blocked:
        return None
    if not getattr(settings, {'order': 'new_orders', 'event': 'events', 'campaign': 'campaigns', 'test': 'enabled'}[kind]):
        return None
    if kind == 'order':
        review = await db.get(AccountModeration, uid)
        if user.role != 'designer' or not review or review.status != 'approved':
            return None
    return identity.telegram_id

async def enqueue(db, uid, text, path='/profile', kind='event', key=None, broadcast_id=None):
    if not uid or not await eligible(db, uid, kind):
        return
    event_key = f'{uid}:{key or uuid4()}'
    if await db.scalar(select(Notification.id).where(Notification.event_key == event_key)):
        return
    db.add(Notification(user_id=uid, text=text[:3500], path=path, kind=kind,
                        event_key=event_key, broadcast_id=broadcast_id))

async def order_event(db, order, text, exclude=None):
    for uid in {order.customer_id, order.assigned_designer_id} - {None, exclude}:
        await enqueue(db, uid, f'{text}\nЗаказ: {order.title}', f'/orders/{order.id}')

async def notify_admins(db, text, path='/admin'):
    for uid in (await db.scalars(select(User.id).where(User.role == 'superadmin'))).all():
        await enqueue(db, uid, text, path)

async def new_order(db, order, category):
    specialization = order.brief_data.get('specialization', '')
    rows = (await db.scalars(select(NotificationSettings).where(NotificationSettings.enabled == True, NotificationSettings.new_orders == True))).all()
    for settings in rows:
        if settings.user_id != order.customer_id and matches(settings.topics, category.slug, specialization):
            await enqueue(db, settings.user_id, f'Новый заказ по вашей специализации\n{order.title}\nБюджет: {order.final_price} ₽',
                          f'/orders/{order.id}', 'order', f'new-order:{order.id}')

async def campaign_recipients(db, audience, topic):
    rows = (await db.execute(select(User, NotificationSettings).join(NotificationSettings, NotificationSettings.user_id == User.id)
                            .where(NotificationSettings.enabled == True, NotificationSettings.campaigns == True))).all()
    return [user.id for user, settings in rows if (audience == 'all' or user.role == audience)
            and (not topic or topic in settings.topics) and await eligible(db, user.id, 'campaign')]

async def deliver_one(client, token, origin):
    async with Session() as db:
        await acquire_write_lock(db)
        item = await db.scalar(select(Notification).where(Notification.status.in_(['pending', 'sending']), Notification.available_at <= now())
                               .order_by(Notification.created_at).limit(1))
        if not item:
            return False
        chat_id = await eligible(db, item.user_id, item.kind)
        broadcast = await db.get(Broadcast, item.broadcast_id) if item.broadcast_id else None
        if not chat_id or (broadcast and broadcast.status == 'cancelled'):
            item.status = 'skipped'
            await db.commit()
            return True
        item.status = 'sending'
        item.attempts += 1
        item.available_at = now() + timedelta(seconds=90)
        uid, nid, attempts = item.user_id, item.id, item.attempts
        payload = {'chat_id': chat_id, 'text': item.text, 'link_preview_options': {'is_disabled': True}}
        if origin.startswith('https://'):
            payload['reply_markup'] = {'inline_keyboard': [[{'text': 'Открыть DesGo', 'web_app': {'url': origin + item.path}}]]}
        await db.commit()
    status, reason, delay, blocked, rate_limited = 'sent', '', 0, False, False
    try:
        response = await client.post(f'https://api.telegram.org/bot{token}/sendMessage', json=payload)
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError('Invalid Telegram response')
        if not data.get('ok'):
            code = data.get('error_code', response.status_code)
            reason = f'Telegram: {code}'  # Never store or log token-bearing URLs or raw responses.
            blocked = code == 403
            if code == 429:
                rate_limited = True
                delay = max(1, min(int(data.get('parameters', {}).get('retry_after', 60)), 86400))
                status = 'pending'
            elif code >= 500:
                status, delay = ('pending', min(2 ** attempts * 10, 3600)) if attempts < 5 else ('failed', 0)
            else:
                status = 'failed'
    except (httpx.RequestError, ValueError, TypeError):
        reason = 'Нет ответа от Telegram'
        status, delay = ('pending', min(2 ** attempts * 10, 3600)) if attempts < 5 else ('failed', 0)
    async with Session() as db:
        await acquire_write_lock(db)
        item = await db.get(Notification, nid)
        item.status, item.last_error = status, reason
        item.available_at = now() + timedelta(seconds=delay)
        if status == 'sent':
            item.sent_at = now()
        if blocked:
            settings = await db.get(NotificationSettings, uid)
            if settings:
                settings.blocked = True
        await db.commit()
    return delay if rate_limited else True

async def worker():
    token = os.getenv('TELEGRAM_BOT_TOKEN', '')
    origin = (os.getenv('PUBLIC_APP_URL') or os.getenv('RENDER_EXTERNAL_URL', '')).rstrip('/')
    async with httpx.AsyncClient(timeout=15) as client:
        while True:
            try:
                worked = await deliver_one(client, token, origin)
            except Exception:
                logger.warning('Notification worker will retry after a database or delivery error')
                worked = False
            await asyncio.sleep(max(1.1, worked) if type(worked) is int else 1.1 if worked else 5)
