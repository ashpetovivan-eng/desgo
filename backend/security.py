import os
import secrets
import time
from collections import defaultdict, deque
from datetime import timedelta
from uuid import uuid4
import bcrypt
from jose import jwt, JWTError
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy import select
from .db import ROOT, session
from .models import User, RefreshToken, AccountModeration, now

key_file = ROOT / 'data/jwt.key'
if not os.getenv('JWT_SECRET') and not key_file.exists():
    key_file.write_text(secrets.token_urlsafe(48))
SECRET = os.getenv('JWT_SECRET') or key_file.read_text().strip()
bearer = HTTPBearer(auto_error=False)
attempts = defaultdict(deque)

def rate_limit(request: Request):
    key = request.client.host if request.client else 'unknown'
    current = time.monotonic()
    for old_key in list(attempts):
        while attempts[old_key] and attempts[old_key][0] <= current - 60:
            attempts[old_key].popleft()
        if not attempts[old_key]:
            del attempts[old_key]
    bucket = attempts[key]
    if len(bucket) >= 10:
        raise HTTPException(429, 'Слишком много попыток. Повторите через минуту.', headers={'Retry-After': '60'})
    bucket.append(current)

def hash_password(value):
    return bcrypt.hashpw(value.encode(), bcrypt.gensalt()).decode()

def decode(token, kind='access'):
    try:
        data = jwt.decode(token, SECRET, algorithms=['HS256'], options={'require_exp': True, 'require_sub': True})
        if data.get('type') != kind:
            raise ValueError()
        return data
    except (JWTError, ValueError):
        raise HTTPException(401, 'Сессия истекла. Войдите снова.')

async def tokens(db, user):
    refresh_id = str(uuid4())
    expiry = now() + timedelta(days=30)
    db.add(RefreshToken(id=refresh_id, user_id=user.id, expires_at=expiry))
    def make(kind, exp, jti):
        return jwt.encode({'sub': user.id, 'type': kind, 'exp': exp, 'jti': jti}, SECRET, algorithm='HS256')
    return {'access_token': make('access', now() + timedelta(minutes=15), str(uuid4())),
            'refresh_token': make('refresh', expiry, refresh_id), 'token_type': 'bearer'}

async def require_approved(db, user):
    if user.role == 'superadmin':
        return
    review = await db.get(AccountModeration, user.id)
    if not review or review.status != 'approved':
        raise HTTPException(403, 'Заполните профиль и дождитесь одобрения аккаунта')

async def current_user(request: Request, auth: HTTPAuthorizationCredentials | None = Depends(bearer), db=Depends(session)):
    if not auth:
        raise HTTPException(401, 'Войдите в аккаунт')
    data = decode(auth.credentials)
    user = await db.get(User, data['sub'])
    if not user or user.is_banned:
        raise HTTPException(401, 'Аккаунт недоступен')
    if request.url.path == '/api/orders' or request.url.path.startswith('/api/orders/'):
        await require_approved(db, user)
    return user

async def admin(user=Depends(current_user)):
    if user.role != 'superadmin':
        raise HTTPException(403, 'Доступ только администратору')
    return user
