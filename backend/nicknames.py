import unicodedata
from fastapi import HTTPException
from sqlalchemy import select
from .models import User, Nickname, DesignerProfile

def clean(value):
    return ' '.join(unicodedata.normalize('NFKC', value).split())

def key(value):
    return clean(value).casefold()

async def claim(db, user, value, automatic=False):
    name = clean(value)[:60]
    if len(name) < 2:
        if not automatic:
            raise HTTPException(422, 'Никнейм должен содержать от 2 до 60 символов')
        name = 'Пользователь'
    candidate, counter = name, 0
    while True:
        existing = await db.scalar(select(Nickname).where(Nickname.normalized == key(candidate)))
        if not existing or existing.user_id == user.id:
            break
        if not automatic:
            raise HTTPException(409, 'Этот никнейм уже занят. Выберите другой.')
        counter += 1
        suffix = '_' + user.id[:8] + (str(counter) if counter > 1 else '')
        candidate = name[:60-len(suffix)] + suffix
    record = await db.get(Nickname, user.id)
    if not record:
        record = Nickname(user_id=user.id)
        db.add(record)
    record.normalized = key(candidate)
    user.username = candidate
    profile = await db.get(DesignerProfile, user.id)
    if profile:
        profile.display_name = candidate
    await db.flush()

async def migrate(db):
    # Called under the global write lock. Oldest account keeps an existing duplicate name.
    users = (await db.scalars(select(User).order_by(User.created_at, User.id))).all()
    for user in users:
        if not await db.get(Nickname, user.id):
            await claim(db, user, user.username, automatic=True)
