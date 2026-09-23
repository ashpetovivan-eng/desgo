"""Channel access and first-touch referrals. Money changes share the settlement transaction."""
import os
import secrets
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP
import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func
from .db import Session, session, acquire_write_lock
from .models import (User, TelegramIdentity, ChannelMembership, ReferralCode, Referral,
                     ReferralReward, Transaction, now)
from .security import current_user
from .notifications import enqueue

router = APIRouter(prefix='/api')
LEVELS = [(1, 5), (5, 10), (15, 15), (30, 20)]

def channel_name():
    return os.getenv('REQUIRED_CHANNEL', '@steelz_design').strip()

def rate(active):
    return next(percent for threshold, percent in reversed(LEVELS) if active >= threshold) if active else 5

async def channel_status(db, user):
    channel = channel_name()
    exempt = user.role == 'superadmin' or not channel
    member = await db.get(ChannelMembership, user.id)
    fresh = bool(member and member.channel == channel and member.checked_at > now() - timedelta(minutes=5))
    linked = bool(await db.scalar(select(TelegramIdentity.telegram_id).where(TelegramIdentity.user_id == user.id)))
    return {'required': not exempt, 'subscribed': exempt or bool(fresh and member.subscribed),
            'linked': linked, 'channel': channel, 'url': f'https://t.me/{channel.lstrip("@")}'}

async def check_channel(uid, force=False):
    # Network call is outside any write lock; never log token-bearing request errors.
    async with Session() as db:
        user = await db.get(User, uid)
        status = await channel_status(db, user)
        member = await db.get(ChannelMembership, uid)
        if not status['required'] or (not force and status['subscribed']):
            return status
        if member and member.channel == channel_name() and member.checked_at > now() - timedelta(seconds=10):
            return status
        identity = await db.scalar(select(TelegramIdentity).where(TelegramIdentity.user_id == uid))
        if not identity:
            return status
        telegram_id = identity.telegram_id
    token = os.getenv('TELEGRAM_BOT_TOKEN', '')
    if not token:
        raise HTTPException(503, 'Проверка подписки пока не настроена. Обратитесь к администратору.')
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(f'https://api.telegram.org/bot{token}/getChatMember',
                                         json={'chat_id': channel_name(), 'user_id': int(telegram_id)})
        data = response.json()
        if response.status_code != 200 or not isinstance(data, dict) or not data.get('ok'):
            raise ValueError('Telegram check failed')
        result = data['result']
        subscribed = result.get('status') in ('creator', 'administrator', 'member') or (
            result.get('status') == 'restricted' and result.get('is_member') is True)
    except (httpx.RequestError, ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(503, 'Не удалось проверить подписку. Попробуйте позже. Бот должен быть администратором канала.')
    async with Session() as db:
        await acquire_write_lock(db)
        member = await db.get(ChannelMembership, uid)
        if not member:
            member = ChannelMembership(user_id=uid)
            db.add(member)
        member.channel, member.subscribed, member.checked_at = channel_name(), subscribed, now()
        await db.commit()
    return {**status, 'subscribed': subscribed}

async def require_channel(user=Depends(current_user)):
    status = await check_channel(user.id)
    if not status['subscribed']:
        raise HTTPException(403, 'Подпишитесь на канал и подтвердите подписку в профиле. Для проверки войдите через Telegram.')

@router.get('/me/channel')
async def get_channel(user=Depends(current_user), db=Depends(session)):
    return await check_channel(user.id)

@router.post('/me/channel/check')
async def verify_channel(user=Depends(current_user)):
    return await check_channel(user.id, force=True)

async def attach_referral(db, user, code):
    """Call only on account creation. Existing accounts can never change inviter."""
    if not code:
        return
    owner = await db.scalar(select(ReferralCode).where(ReferralCode.code == code))
    if not owner or owner.user_id == user.id or await db.get(Referral, user.id):
        return
    inviter = await db.get(User, owner.user_id)
    if inviter and not inviter.is_banned:
        db.add(Referral(user_id=user.id, inviter_id=inviter.id))

async def reward_referral(db, order, commission, platform):
    referral = await db.get(Referral, order.customer_id)
    if not referral or referral.inviter_id in (order.customer_id, order.assigned_designer_id):
        return
    if await db.scalar(select(ReferralReward.id).where(ReferralReward.order_id == order.id)):
        return
    inviter = await db.get(User, referral.inviter_id)
    if not inviter or inviter.is_banned:
        return
    if not referral.activated_at:
        referral.activated_at = now()
    await db.flush()
    active = await db.scalar(select(func.count()).select_from(Referral).where(
        Referral.inviter_id == inviter.id, Referral.activated_at.is_not(None)))
    percent = rate(active)
    amount = (commission * Decimal(percent) / Decimal(100)).quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
    inviter.balance += amount
    platform.balance -= amount
    db.add(ReferralReward(order_id=order.id, inviter_id=inviter.id, customer_id=order.customer_id,
                          commission=commission, percent=percent, amount=amount))
    db.add(Transaction(user_id=inviter.id, amount=amount, type='referral_bonus',
                       description=f'Реферальный бонус: {percent}% комиссии', related_order_id=order.id))
    db.add(Transaction(user_id=platform.id, amount=-amount, type='referral_expense',
                       description='Выплата реферального бонуса', related_order_id=order.id))
    await enqueue(db, inviter.id, f'Реферальный бонус +{amount} ₽\nПриглашённый заказчик завершил заказ.', '/profile')

@router.get('/me/referrals')
async def referrals(user=Depends(current_user), db=Depends(session)):
    uid = user.id
    await acquire_write_lock(db)
    code = await db.get(ReferralCode, uid)
    if not code:
        code = ReferralCode(user_id=uid, code=secrets.token_hex(12))
        db.add(code)
        await db.commit()
    invited = await db.scalar(select(func.count()).select_from(Referral).where(Referral.inviter_id == uid))
    active = await db.scalar(select(func.count()).select_from(Referral).where(Referral.inviter_id == uid, Referral.activated_at.is_not(None)))
    total = await db.scalar(select(func.coalesce(func.sum(ReferralReward.amount), 0)).where(ReferralReward.inviter_id == uid))
    rewards = (await db.scalars(select(ReferralReward).where(ReferralReward.inviter_id == uid).order_by(ReferralReward.created_at.desc()).limit(50))).all()
    bot = os.getenv('TELEGRAM_BOT_USERNAME', 'DesGo_robot').strip().lstrip('@')
    return {'link': f'https://t.me/{bot}?startapp=ref_{code.code}', 'invited': invited, 'active': active,
            'percent': rate(active), 'earned': total, 'levels': [{'active': n, 'percent': p} for n, p in LEVELS],
            'history': [{'id': r.id, 'amount': r.amount, 'percent': r.percent, 'created_at': r.created_at} for r in rewards]}
