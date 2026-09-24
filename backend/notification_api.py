from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, field_validator
from sqlalchemy import select, func, update
from .schemas import Schema
from .db import session, acquire_write_lock
from .security import current_user, admin
from .models import NotificationSettings, TelegramIdentity, Notification, Broadcast, DesignerProfile, AccountModeration
from .specializations import TOPICS, TOPIC_MAP
from .notifications import enqueue, campaign_recipients

router = APIRouter(prefix='/api')

class SettingsInput(Schema):
    topics: list[str] = Field(default_factory=lambda: [], max_length=14)
    enabled: bool = False
    new_orders: bool = True
    events: bool = True
    campaigns: bool = False

    @field_validator('topics')
    @classmethod
    def known_topics(cls, value):
        if any(topic not in TOPIC_MAP for topic in value):
            raise ValueError('Выберите специализации из списка')
        return list(dict.fromkeys(value))

class CampaignInput(Schema):
    text: str = Field(min_length=3, max_length=3000)
    audience: Literal['all', 'customer', 'designer'] = 'all'
    topic: str = ''

    @field_validator('topic')
    @classmethod
    def known_topic(cls, value):
        if value and value not in TOPIC_MAP:
            raise ValueError('Неизвестная специализация')
        return value

def serialize(obj):
    return {col.name: getattr(obj, col.name) for col in obj.__table__.columns}

@router.get('/specializations')
async def specializations():
    return TOPICS

@router.get('/me/notifications')
async def settings(user=Depends(current_user), db=Depends(session)):
    pref = await db.get(NotificationSettings, user.id)
    identity = await db.scalar(select(TelegramIdentity).where(TelegramIdentity.user_id == user.id))
    return {**(serialize(pref) if pref else SettingsInput().model_dump()), 'linked': bool(identity),
            'blocked': pref.blocked if pref else False}

@router.put('/me/notifications')
async def save_settings(data: SettingsInput, user=Depends(current_user), db=Depends(session)):
    uid = user.id
    await acquire_write_lock(db)
    identity = await db.scalar(select(TelegramIdentity).where(TelegramIdentity.user_id == uid))
    if data.enabled and not identity:
        raise HTTPException(400, 'Откройте Mini App через Telegram, чтобы подключить сообщения бота')
    pref = await db.get(NotificationSettings, uid)
    if not pref:
        pref = NotificationSettings(user_id=uid)
        db.add(pref)
    changed = set(pref.topics or []) != set(data.topics)
    profile = await db.get(DesignerProfile, uid)
    if profile and changed:
        profile.skills = [TOPIC_MAP[t]['name'] for t in data.topics]
        profile.is_verified = profile.is_moderated = False
        review = await db.get(AccountModeration, uid)
        if review:
            review.status, review.reason = 'draft', ''
            review.reviewed_at = review.reviewed_by = None
    for key, value in data.model_dump().items():
        setattr(pref, key, value)
    if data.enabled:
        pref.blocked = False
    await db.commit()
    return {'ok': True}

@router.post('/me/notifications/test')
async def test_notification(user=Depends(current_user), db=Depends(session)):
    uid = user.id
    await acquire_write_lock(db)
    from .notifications import eligible
    if not await eligible(db, uid, 'test'):
        raise HTTPException(400, 'Сначала подключите уведомления')
    # One pending test per account, so double clicking does not flood Telegram.
    pending = await db.scalar(select(Notification.id).where(Notification.user_id == uid, Notification.kind == 'test', Notification.status.in_(['pending', 'sending'])))
    if not pending:
        await enqueue(db, uid, 'Уведомления DesGo подключены. Настройки доступны в профиле.', kind='test')
    await db.commit()
    return {'ok': True}

@router.post('/admin/broadcasts')
async def create_broadcast(data: CampaignInput, user=Depends(admin), db=Depends(session)):
    row = Broadcast(created_by=user.id, **data.model_dump())
    db.add(row)
    await db.commit()
    return {**serialize(row), 'recipients': len(await campaign_recipients(db, row.audience, row.topic))}

@router.get('/admin/broadcasts')
async def broadcasts(user=Depends(admin), db=Depends(session)):
    result = []
    for row in (await db.scalars(select(Broadcast).order_by(Broadcast.created_at.desc()).limit(100))).all():
        counts = dict((await db.execute(select(Notification.status, func.count()).where(Notification.broadcast_id == row.id).group_by(Notification.status))).all())
        result.append({**serialize(row), 'counts': counts,
                       'recipients': len(await campaign_recipients(db, row.audience, row.topic)) if row.status == 'draft' else sum(counts.values())})
    return result

@router.post('/admin/broadcasts/{bid}/send')
async def send_broadcast(bid: str, user=Depends(admin), db=Depends(session)):
    await acquire_write_lock(db)
    row = await db.get(Broadcast, bid)
    if not row:
        raise HTTPException(404, 'Рассылка не найдена')
    if row.status != 'draft':
        return {'ok': True}  # Idempotent, including cancelled campaigns.
    recipients = await campaign_recipients(db, row.audience, row.topic)
    for uid in recipients:
        await enqueue(db, uid, row.text, '/orders', 'campaign', f'broadcast:{bid}', bid)
    row.status = 'queued'
    await db.commit()
    return {'ok': True, 'recipients': len(recipients)}

@router.post('/admin/broadcasts/{bid}/cancel')
async def cancel_broadcast(bid: str, user=Depends(admin), db=Depends(session)):
    await acquire_write_lock(db)
    row = await db.get(Broadcast, bid)
    if not row:
        raise HTTPException(404, 'Рассылка не найдена')
    row.status = 'cancelled'
    await db.execute(update(Notification).where(Notification.broadcast_id == bid, Notification.status == 'pending').values(status='skipped'))
    await db.commit()
    return {'ok': True}
