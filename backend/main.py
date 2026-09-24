import asyncio
import io
import os
import secrets
import time
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from uuid import uuid4
import bcrypt
from PIL import Image, UnidentifiedImageError
from fastapi import FastAPI, Depends, HTTPException, Request, UploadFile, File, WebSocket, WebSocketDisconnect, Query
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select, update, delete, func, or_, text
from sqlalchemy.exc import IntegrityError
from pydantic import ValidationError
from .db import Base, engine, Session, session, ROOT, acquire_write_lock, IS_SQLITE
from .cloud_config import validate_cloud_config
from .storage import configured_storage
from .models import *
from .schemas import *
from .security import current_user, admin, tokens, decode, hash_password, rate_limit, require_approved, SECRET
from jose import jwt
from .file_policy import delivery_formats, TEXT_SOURCE
from .telegram_auth import validate_init_data
from .specializations import TOPIC_MAP
from .notifications import enqueue, new_order, order_event, worker, notify_admins
from .notification_api import router as notification_router
from .growth import router as growth_router, attach_referral, reward_referral, require_channel
from .nicknames import claim as claim_nickname, migrate as migrate_nicknames

UPLOADS = Path(os.getenv('UPLOAD_DIR', str(ROOT / 'uploads')))
UPLOADS.mkdir(parents=True, exist_ok=True)
CATEGORIES = [('YouTube-превью', 'youtube'), ('Логотип', 'logo'), ('Оформление соцсетей', 'social'), ('Баннер', 'banner'), ('Миниатюра', 'thumbnail'), ('3D', '3d'), ('Моушн-дизайн', 'motion'), ('Другое', 'other')]
CATEGORIES += [('Монтаж видео', 'video-editing'), ('Программирование', 'coding')]
CATEGORIES += [('Веб-дизайн', 'web-design')]
MULTIPLIERS = {'base': Decimal('1'), 'standard': Decimal('1.2'), 'premium': Decimal('1.5')}
validate_cloud_config()
file_storage = configured_storage()
PUBLIC_ORIGIN = (os.getenv('PUBLIC_APP_URL') or os.getenv('RENDER_EXTERNAL_URL', '')).strip().rstrip('/')
ALLOWED_ORIGINS = ['http://localhost:3000', 'http://localhost:5173', 'http://localhost:8000', 'http://127.0.0.1:5173']
if PUBLIC_ORIGIN:
    from urllib.parse import urlsplit
    public_url = urlsplit(PUBLIC_ORIGIN)
    if public_url.scheme != 'https' or not public_url.netloc or public_url.path not in ('', '/') or public_url.query or public_url.fragment or public_url.username:
        raise RuntimeError('PUBLIC_APP_URL must be an HTTPS origin, e.g. https://desgo.example.com')
    ALLOWED_ORIGINS.append(PUBLIC_ORIGIN)

def dump(obj):
    return {c.name: getattr(obj, c.name) for c in obj.__table__.columns if c.name != 'password_hash'}

def public_user(user):
    return {k: getattr(user, k) for k in ['id', 'username', 'avatar_url', 'rating', 'reviews_count']}

def require(condition, message='Действие недоступно', code=400):
    if not condition:
        raise HTTPException(code, message)

async def get_or_404(db, model, id):
    obj = await db.get(model, id)
    require(obj is not None, 'Не найдено', 404)
    return obj

async def write_lock(db):
    await acquire_write_lock(db)

async def locked_user(db, user):
    uid = user.id
    await write_lock(db)
    return await db.get(User, uid)

def participant(order, user):
    return user.role == 'superadmin' or user.id in (order.customer_id, order.assigned_designer_id)

def ledger(db, uid, amount, kind, description, order_id=None):
    db.add(Transaction(user_id=uid, amount=amount, type=kind, description=description, related_order_id=order_id))

@asynccontextmanager
async def lifespan(app):
    if file_storage:
        await file_storage.ensure_bucket()
    async with engine.begin() as connection:
        if not IS_SQLITE:
            await connection.execute(text('SELECT pg_advisory_xact_lock(734291001)'))
        await connection.run_sync(Base.metadata.create_all)
        if not IS_SQLITE:
            # SQLAlchemy-created public tables must not be readable via Supabase Data API.
            # Backend DB role (postgres) bypasses RLS; anon/authenticated receive no policies.
            for table in Base.metadata.sorted_tables:
                await connection.execute(text(f'ALTER TABLE "{table.name}" ENABLE ROW LEVEL SECURITY'))
    async with Session() as db:
        await acquire_write_lock(db)
        administrator = await db.scalar(select(User).where(User.email == 'admin@desgo.ru'))
        if PUBLIC_ORIGIN:
            configured_password = os.getenv('ADMIN_PASSWORD', '')
            if len(configured_password) < 12 or configured_password in ('admin123', 'replace-before-first-start'):
                raise RuntimeError('Set a unique ADMIN_PASSWORD of at least 12 characters before exposing the app')
            if administrator and bcrypt.checkpw(b'admin123', administrator.password_hash.encode()):
                administrator.password_hash = hash_password(configured_password)
                await db.execute(delete(RefreshToken).where(RefreshToken.user_id == administrator.id))
        if not administrator:
            db.add(User(email='admin@desgo.ru', username='Администратор', password_hash=hash_password(os.getenv('ADMIN_PASSWORD', 'admin123')), role='superadmin'))
        for name, slug in CATEGORIES:
            if not await db.scalar(select(Category).where(Category.slug == slug)):
                db.add(Category(name=name, slug=slug))
        await db.flush()
        await migrate_nicknames(db)
        for profile in (await db.scalars(select(DesignerProfile))).all():
            pref = await db.get(NotificationSettings, profile.user_id)
            profile.skills = [TOPIC_MAP[t]['name'] for t in pref.topics if t in TOPIC_MAP] if pref else []
        await db.commit()
    task = asyncio.create_task(worker()) if os.getenv('TELEGRAM_BOT_TOKEN') and os.getenv('NOTIFICATIONS_ENABLED', '1') != '0' else None
    try:
        yield
    finally:
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        await engine.dispose()

app = FastAPI(title='DesGo API', lifespan=lifespan, redirect_slashes=False)
app.include_router(notification_router)
app.include_router(growth_router)
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_credentials=True, allow_methods=['*'], allow_headers=['*'])

@app.get('/api/health')
async def health(db=Depends(session)):
    await db.execute(text('SELECT 1'))
    return {'status': 'ok'}

@app.post('/api/auth/register', status_code=201, dependencies=[Depends(rate_limit)])
async def register(data: Register, db=Depends(session)):
    await write_lock(db)
    user = User(email=str(data.email).lower(), username=data.username, role=data.role, password_hash=await asyncio.to_thread(hash_password, data.password))
    db.add(user)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, 'Этот email уже зарегистрирован')
    await claim_nickname(db, user, data.username)
    if data.role == 'designer':
        db.add(DesignerProfile(user_id=user.id, display_name=user.username))
    await attach_referral(db, user, data.referral_code)
    result = await tokens(db, user)
    await db.commit()
    return {**result, 'user': dump(user)}

@app.post('/api/auth/login', dependencies=[Depends(rate_limit)])
async def login(data: Credentials, db=Depends(session)):
    user = await db.scalar(select(User).where(User.email == str(data.email).lower()))
    valid = user and await asyncio.to_thread(bcrypt.checkpw, data.password.encode(), user.password_hash.encode())
    require(valid and not user.is_banned, 'Неверный email или пароль', 401)
    result = await tokens(db, user)
    await db.commit()
    return {**result, 'user': dump(user)}

@app.post('/api/auth/telegram', dependencies=[Depends(rate_limit)])
async def telegram_login(data: TelegramLogin, db=Depends(session)):
    telegram_user = validate_init_data(data.init_data)
    await write_lock(db)
    identity = await db.get(TelegramIdentity, str(telegram_user['id']))
    if identity:
        user = await db.get(User, identity.user_id)
    else:
        # Identity is linked only by signed Telegram ID, never by a supplied email/name.
        user = User(email=f'{uuid4()}@telegram.invalid',
                    username=(telegram_user['first_name'].strip() or 'Пользователь Telegram')[:60],
                    first_name=telegram_user['first_name'][:60],
                    last_name=str(telegram_user.get('last_name', ''))[:60],
                    password_hash=await asyncio.to_thread(hash_password, secrets.token_urlsafe(32)))
        db.add(user)
        await db.flush()
        await claim_nickname(db, user, user.username, automatic=True)
        db.add(TelegramIdentity(telegram_id=str(telegram_user['id']), user_id=user.id))
        start_param = telegram_user.get('_start_param', '')
        if start_param.startswith('ref_'):
            await attach_referral(db, user, start_param[4:])
    require(user and not user.is_banned, 'Аккаунт недоступен', 403)
    # Only the ID from verified initData may grant the project owner admin access.
    # An explicit empty environment value disables automatic promotion.
    owner_id = os.getenv('TELEGRAM_OWNER_ID', '6368182350').strip()
    if owner_id and str(telegram_user['id']) == owner_id:
        user.role = 'superadmin'
        profile = await db.get(DesignerProfile, user.id)
        if profile:
            profile.is_verified = False
    result = await tokens(db, user)
    await db.commit()
    return {**result, 'user': {**dump(user), 'role_selected': await role_selected(db, user)}}

@app.post('/api/auth/refresh', dependencies=[Depends(rate_limit)])
async def refresh(data: Refresh, db=Depends(session)):
    payload = decode(data.refresh_token, 'refresh')
    await write_lock(db)
    record = await db.get(RefreshToken, payload['jti'])
    require(record and record.expires_at > now(), 'Сессия истекла', 401)
    user = await db.get(User, record.user_id)
    require(user and not user.is_banned, 'Аккаунт недоступен', 401)
    await db.delete(record)
    result = await tokens(db, user)
    await db.commit()
    return {**result, 'user': dump(user)}

@app.post('/api/auth/logout')
async def logout(data: Refresh, db=Depends(session)):
    payload = decode(data.refresh_token, 'refresh')
    await db.execute(delete(RefreshToken).where(RefreshToken.id == payload['jti']))
    await db.commit()
    return {'ok': True}

@app.get('/api/me')
async def me(user=Depends(current_user), db=Depends(session)):
    frozen = await db.scalar(select(func.coalesce(func.sum(Order.final_price), 0)).where(
        Order.customer_id == user.id, Order.status.not_in(['completed', 'refunded'])))
    review = await db.get(AccountModeration, user.id)
    return {**dump(user), 'frozen_balance': frozen, 'role_selected': await role_selected(db, user),
            'moderation_status': 'approved' if user.role == 'superadmin' else review.status if review else 'draft',
            'moderation_reason': review.reason if review else ''}

async def role_selected(db, user):
    return bool(user.role in ('designer', 'superadmin') or await db.get(RoleSelection, user.id)
                or await db.get(AccountModeration, user.id))

@app.post('/api/me/role')
async def select_role(data: RoleInput, user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    if not await role_selected(db, user):
        if data.role == 'designer':
            user.role = 'designer'
            db.add(DesignerProfile(user_id=user.id, display_name=user.username))
        db.add(RoleSelection(user_id=user.id))
        await db.commit()
    return {'role_selected': True}

async def reset_moderation(db, user):
    if user.role == 'superadmin':
        return
    review = await db.get(AccountModeration, user.id)
    if review:
        review.status = 'draft'
        review.reason = ''
    profile = await db.get(DesignerProfile, user.id)
    if profile:
        profile.is_verified = False
        profile.is_moderated = False

async def validate_account(db, user):
    require(len(user.username.strip()) >= 2 and bool(user.first_name.strip()) and bool(user.last_name.strip()),
            'Заполните имя в сервисе, имя и фамилию')
    require(bool(user.avatar_url), 'Загрузите аватар')
    await owned_upload(db, user.avatar_url, user.id, True)
    if user.role == 'designer':
        profile = await db.get(DesignerProfile, user.id)
        pref = await db.get(NotificationSettings, user.id)
        require(profile and len(profile.bio.strip()) >= 10 and pref and bool(pref.topics),
                'Заполните описание (от 10 символов) и выберите специализации из списка')
        require(profile.min_budget >= 100 and profile.max_budget >= profile.min_budget, 'Проверьте диапазон цен')
        require(await db.scalar(select(func.count()).select_from(PortfolioItem).where(PortfolioItem.designer_id == user.id)) > 0,
                'Добавьте хотя бы одну работу в портфолио')

@app.post('/api/me/moderation')
async def submit_account(user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    require(user.role != 'superadmin', 'Администратору модерация не нужна')
    await validate_account(db, user)
    review = await db.get(AccountModeration, user.id)
    if not review:
        review = AccountModeration(user_id=user.id)
        db.add(review)
    require(review.status not in ('pending', 'approved'), 'Заявка уже отправлена или одобрена')
    review.status, review.reason, review.submitted_at = 'pending', '', now()
    review.reviewed_at = review.reviewed_by = None
    await notify_admins(db, f'Новый аккаунт на модерации: {user.username}')
    await db.commit()
    return dump(review)

async def owned_upload(db, url, uid, image_only=False):
    item = await db.scalar(select(Upload).where(Upload.file_url == url, Upload.user_id == uid))
    require(item is not None, 'Файл не найден или принадлежит другому пользователю')
    require(not image_only or item.file_type.startswith('image/'), 'Нужно изображение')
    return item

@app.patch('/api/me')
async def edit_me(data: ProfileEdit, user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    if data.avatar_url:
        await owned_upload(db, data.avatar_url, user.id, True)
    if any(getattr(user, key) != value for key, value in data.model_dump().items()):
        await reset_moderation(db, user)
    await claim_nickname(db, user, data.username)
    for key, value in data.model_dump().items():
        if key != 'username':
            setattr(user, key, value)
    await db.commit()
    return dump(user)

@app.get('/api/me/transactions')
async def transactions(user=Depends(current_user), db=Depends(session)):
    return [dump(x) for x in (await db.scalars(select(Transaction).where(Transaction.user_id == user.id).order_by(Transaction.created_at.desc()))).all()]

@app.put('/api/me/designer')
async def become_designer(data: DesignerEdit, user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    require(user.role != 'superadmin', 'Администратор не может стать исполнителем')
    await reset_moderation(db, user)
    profile = await db.get(DesignerProfile, user.id)
    if not profile:
        profile = DesignerProfile(user_id=user.id)
        db.add(profile)
    for key, value in data.model_dump(exclude={'skills', 'display_name'}).items():
        setattr(profile, key, value)
    profile.display_name = user.username
    pref = await db.get(NotificationSettings, user.id)
    profile.skills = [TOPIC_MAP[t]['name'] for t in pref.topics] if pref else []
    profile.is_moderated = False
    profile.is_verified = False
    user.role = 'designer'
    await db.commit()
    return dump(profile)

@app.get('/api/designers')
async def designers(db=Depends(session)):
    rows = (await db.execute(select(User, DesignerProfile).join(DesignerProfile, User.id == DesignerProfile.user_id)
                            .join(AccountModeration, AccountModeration.user_id == User.id)
                            .where(DesignerProfile.is_verified == True, User.is_banned == False, AccountModeration.status == 'approved'))).all()
    return [{**public_user(u), 'profile': dump(p), 'specializations': await public_topics(db, u.id)} for u, p in rows]

async def public_topics(db, uid):
    settings = await db.get(NotificationSettings, uid)
    return [TOPIC_MAP[topic]['name'] for topic in settings.topics if topic in TOPIC_MAP] if settings else []

@app.get('/api/designers/{uid}')
async def designer(uid: str, db=Depends(session)):
    user = await get_or_404(db, User, uid)
    profile = await get_or_404(db, DesignerProfile, uid)
    portfolio = (await db.scalars(select(PortfolioItem).where(PortfolioItem.designer_id == uid))).all()
    reviews = (await db.scalars(select(Review).where(Review.to_user_id == uid, Review.is_approved == True).order_by(Review.created_at.desc()))).all()
    return {**public_user(user), 'profile': dump(profile), 'specializations': await public_topics(db, uid), 'portfolio': [dump(p) for p in portfolio], 'reviews': [dump(r) for r in reviews]}

@app.post('/api/me/portfolio', status_code=201)
async def add_portfolio(data: FilesInput, user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    await reset_moderation(db, user)
    profile = await get_or_404(db, DesignerProfile, user.id)
    count = await db.scalar(select(func.count()).select_from(PortfolioItem).where(PortfolioItem.designer_id == user.id))
    require(count + len(data.files) <= 20, 'В портфолио может быть не более 20 изображений')
    for url in data.files:
        upload = await owned_upload(db, url, user.id, True)
        db.add(PortfolioItem(designer_id=user.id, file_url=url, file_type=upload.file_type, description=data.description))
    profile.portfolio_count = count + len(data.files)
    profile.is_moderated = False
    profile.is_verified = False
    await db.commit()
    return {'ok': True}

@app.delete('/api/me/portfolio/{pid}')
async def remove_portfolio(pid: str, user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    await reset_moderation(db, user)
    item = await get_or_404(db, PortfolioItem, pid)
    require(item.designer_id == user.id, 'Нет доступа', 403)
    await db.delete(item)
    profile = await db.get(DesignerProfile, user.id)
    profile.portfolio_count -= 1
    await db.commit()
    return {'ok': True}

@app.get('/api/categories')
async def categories(db=Depends(session)):
    return [{**dump(c), 'allowed_extensions': delivery_formats(c.slug)} for c in (await db.scalars(select(Category).where(Category.is_active == True))).all()]

@app.get('/api/orders')
async def orders(mine: bool = False, all_orders: bool = False, offset: int = Query(0, ge=0), limit: int = Query(200, ge=1, le=200), category_id: str = '', status: str = '', q: str = '', min_budget: float = 0, max_budget: float = 100000000, user=Depends(current_user), db=Depends(session)):
    query = select(Order)
    if all_orders:
        require(user.role == 'superadmin', 'Доступ только администратору', 403)
    elif mine:
        responses = select(OrderResponse.order_id).where(OrderResponse.designer_id == user.id)
        query = query.where(or_(Order.customer_id == user.id, Order.assigned_designer_id == user.id, Order.id.in_(responses)))
    else:
        query = query.where(Order.status == 'open')
    if category_id:
        query = query.where(Order.category_id == category_id)
    if status:
        query = query.where(Order.status == status)
    if q:
        query = query.where(Order.title.icontains(q, autoescape=True))
    query = query.where(Order.budget >= min_budget, Order.budget <= max_budget).order_by(Order.created_at.desc(), Order.id).offset(offset).limit(limit)
    result = []
    for order in (await db.scalars(query)).all():
        result.append({**dump(order), 'responses_count': await db.scalar(select(func.count()).select_from(OrderResponse).where(OrderResponse.order_id == order.id))})
    return result

@app.post('/api/orders', status_code=201)
async def create_order(data: OrderCreate, user=Depends(current_user), db=Depends(session), channel=Depends(require_channel)):
    user = await locked_user(db, user)
    await require_approved(db, user)
    category = await get_or_404(db, Category, data.category_id)
    require(category.is_active, 'Категория недоступна')
    require(not data.specialization or (data.specialization in TOPIC_MAP and category.slug in TOPIC_MAP[data.specialization]['categories']), 'Специализация не соответствует категории')
    multiplier = MULTIPLIERS[data.revision_package]
    price = (data.budget * multiplier).quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
    require(user.balance >= price, 'Недостаточно средств. Пополнение доступно через администратора.')
    fields = data.model_dump(exclude={'specialization'})
    fields['brief_data']['specialization'] = data.specialization
    order = Order(**fields, revision_multiplier=multiplier, final_price=price, customer_id=user.id)
    db.add(order)
    await db.flush()
    user.balance -= price
    ledger(db, user.id, -price, 'escrow', f'Резерв по заказу «{order.title}»', order.id)
    await new_order(db, order, category)
    await db.commit()
    return dump(order)

@app.get('/api/orders/{oid}')
async def order_detail(oid: str, user=Depends(current_user), db=Depends(session)):
    order = await get_or_404(db, Order, oid)
    category = await db.get(Category, order.category_id)
    has_response = await db.scalar(select(OrderResponse.id).where(OrderResponse.order_id == oid, OrderResponse.designer_id == user.id))
    require(order.status == 'open' or participant(order, user) or has_response, 'Нет доступа', 403)
    responses = []
    query = select(OrderResponse).where(OrderResponse.order_id == oid)
    if user.id != order.customer_id and user.role != 'superadmin':
        query = query.where(OrderResponse.designer_id == user.id)
    for response in (await db.scalars(query)).all():
        designer_user = await db.get(User, response.designer_id)
        profile = await db.get(DesignerProfile, response.designer_id)
        responses.append({**dump(response), 'designer': public_user(designer_user), 'profile': dump(profile)})
    files = (await db.scalars(select(OrderFile).where(OrderFile.order_id == oid))).all() if participant(order, user) else []
    review = await db.scalar(select(Review).where(Review.order_id == oid))
    appeal = await db.scalar(select(Appeal).where(Appeal.order_id == oid)) if participant(order, user) else None
    return {**dump(order), 'allowed_extensions': delivery_formats(category.slug), 'responses': responses, 'files': [dump(f) for f in files], 'review': dump(review) if review else None, 'appeal': dump(appeal) if appeal else None, 'customer': public_user(await db.get(User, order.customer_id))}

@app.post('/api/orders/{oid}/responses', status_code=201)
async def respond(oid: str, data: TextInput, user=Depends(current_user), db=Depends(session), channel=Depends(require_channel)):
    user = await locked_user(db, user)
    await require_approved(db, user)
    order = await get_or_404(db, Order, oid)
    profile = await db.get(DesignerProfile, user.id)
    require(profile and profile.is_verified, 'Для отклика нужно одобрение профиля модератором', 403)
    require(order.status == 'open' and order.customer_id != user.id, 'На этот заказ нельзя откликнуться')
    require(not await db.scalar(select(OrderResponse.id).where(OrderResponse.order_id == oid, OrderResponse.designer_id == user.id)), 'Вы уже откликнулись', 409)
    response = OrderResponse(order_id=oid, designer_id=user.id, message=data.text)
    db.add(response)
    await enqueue(db, order.customer_id, f'Новый отклик от {user.username}\nЗаказ: {order.title}', f'/orders/{oid}')
    await db.commit()
    return dump(response)

@app.post('/api/orders/{oid}/assign/{rid}')
async def assign(oid: str, rid: str, user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    await require_approved(db, user)
    order = await get_or_404(db, Order, oid)
    require(order.customer_id == user.id, 'Нет доступа', 403)
    require(order.status == 'open', 'Исполнитель уже выбран')
    response = await get_or_404(db, OrderResponse, rid)
    require(response.order_id == oid, 'Отклик относится к другому заказу')
    chosen = await db.get(User, response.designer_id)
    profile = await db.get(DesignerProfile, chosen.id)
    require(not chosen.is_banned and profile.is_verified, 'Профиль исполнителя недоступен')
    await db.execute(update(OrderResponse).where(OrderResponse.order_id == oid).values(status='rejected'))
    response.status = 'accepted'
    order.assigned_designer_id = response.designer_id
    order.status = 'in_progress'
    order.assigned_at = now()
    await order_event(db, order, 'Исполнитель выбран. Можно приступать к работе.')
    await db.commit()
    return dump(order)

@app.post('/api/orders/{oid}/submit')
async def submit(oid: str, data: FilesInput, user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    await require_approved(db, user)
    order = await get_or_404(db, Order, oid)
    require(order.assigned_designer_id == user.id, 'Нет доступа', 403)
    require(order.status in ('in_progress', 'revision'), 'Работу сейчас нельзя сдать')
    category = await db.get(Category, order.category_id)
    extensions = delivery_formats(category.slug)
    for url in data.files:
        upload = await owned_upload(db, url, user.id)
        require(Path(upload.file_url).suffix.lower() in extensions,
                'Для этой категории допустимы: ' + ', '.join(extensions))
        db.add(OrderFile(order_id=oid, file_url=url, file_type=upload.file_type, uploaded_by=user.id, description=data.description))
    order.status = 'submitted'
    order.first_submitted_at = order.first_submitted_at or now()
    await order_event(db, order, 'Работа сдана. Проверьте результат.', exclude=user.id)
    await db.commit()
    return dump(order)

async def settle(db, order, refund=False):
    price = Decimal(order.final_price)
    if refund:
        customer = await db.get(User, order.customer_id)
        customer.balance += price
        ledger(db, customer.id, price, 'refund', 'Возврат из escrow', order.id)
        order.status = 'refunded'
    else:
        require(order.assigned_designer_id is not None, 'Исполнитель не назначен')
        commission = (price * Decimal('.15')).quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
        designer_user = await db.get(User, order.assigned_designer_id)
        designer_user.balance += price - commission
        ledger(db, designer_user.id, price - commission, 'payout', 'Оплата работы (комиссия 15% удержана)', order.id)
        platform = await db.scalar(select(User).where(User.email == 'admin@desgo.ru'))
        platform.balance += commission
        ledger(db, platform.id, commission, 'commission', 'Комиссия платформы 15%', order.id)
        await reward_referral(db, order, commission, platform)
        order.status = 'completed'
    order.completed_at = now()
    await order_event(db, order, 'Средства возвращены заказчику.' if refund else 'Работа принята. Оплата зачислена исполнителю с учётом комиссии 15%.')

@app.post('/api/orders/{oid}/accept')
async def accept(oid: str, user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    await require_approved(db, user)
    order = await get_or_404(db, Order, oid)
    require(order.customer_id == user.id, 'Нет доступа', 403)
    require(order.status == 'submitted', 'Заказ не ожидает приёмки')
    await settle(db, order)
    await db.commit()
    return dump(order)

@app.post('/api/orders/{oid}/admin-accept')
async def admin_accept(oid: str, data: TextInput, user=Depends(admin), db=Depends(session)):
    user = await locked_user(db, user)
    order = await get_or_404(db, Order, oid)
    require(order.status == 'submitted', 'Администратор может принять только сданную работу. Спор решается через арбитраж.')
    require(len(data.text.strip()) >= 10, 'Укажите причину приёмки: не менее 10 символов')
    require(await db.scalar(select(OrderFile.id).where(OrderFile.order_id == oid, OrderFile.uploaded_by == order.assigned_designer_id)), 'В заказе нет файлов работы')
    await settle(db, order)
    db.add(Message(order_id=oid, sender_id=user.id, text=f'Работа принята администратором. Причина: {data.text.strip()}', attachments=[]))
    await order_event(db, order, f'Администратор принял работу. Причина: {data.text.strip()}')
    await db.commit()
    return dump(order)

@app.post('/api/orders/{oid}/revision')
async def revision(oid: str, data: TextInput, user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    await require_approved(db, user)
    order = await get_or_404(db, Order, oid)
    require(order.customer_id == user.id, 'Нет доступа', 403)
    require(order.status == 'submitted', 'Заказ не ожидает приёмки')
    if order.revision_package == 'premium':
        require(now() <= order.first_submitted_at + timedelta(hours=48), '48 часов для правок истекли')
    else:
        limit = 1 if order.revision_package == 'base' else 2
        require(order.revision_count < limit, 'Пакет правок исчерпан')
    order.revision_count += 1
    order.status = 'revision'
    db.add(Message(order_id=oid, sender_id=user.id, text=f'Правка №{order.revision_count}: {data.text}'))
    await order_event(db, order, 'Заказчик запросил правку. Подробности в заказе.', exclude=user.id)
    await db.commit()
    return dump(order)

@app.post('/api/orders/{oid}/appeal', status_code=201)
async def appeal(oid: str, data: TextInput, user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    await require_approved(db, user)
    order = await get_or_404(db, Order, oid)
    require(user.id in (order.customer_id, order.assigned_designer_id), 'Нет доступа', 403)
    require(order.status in ('in_progress', 'submitted', 'revision'), 'Апелляция недоступна')
    item = Appeal(order_id=oid, user_id=user.id, reason=data.text)
    db.add(item)
    order.status = 'disputed'
    await order_event(db, order, 'Открыта апелляция. Ожидайте решения администратора.')
    await notify_admins(db, f'Новая апелляция по заказу: {order.title}', f'/orders/{oid}')
    await db.commit()
    return dump(item)

@app.post('/api/orders/{oid}/reviews', status_code=201)
async def review(oid: str, data: ReviewInput, user=Depends(current_user), db=Depends(session)):
    user = await locked_user(db, user)
    await require_approved(db, user)
    order = await get_or_404(db, Order, oid)
    require(order.customer_id == user.id and order.status == 'completed', 'Отзыв доступен после завершения вашего заказа')
    require(not await db.scalar(select(Review.id).where(Review.order_id == oid)), 'Отзыв уже оставлен', 409)
    item = Review(order_id=oid, from_user_id=user.id, to_user_id=order.assigned_designer_id, rating=data.rating, text=data.text)
    db.add(item)
    await notify_admins(db, f'Новый отзыв на модерации по заказу: {order.title}')
    await db.commit()
    return dump(item)

ALLOWED = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.pdf': 'application/pdf', '.zip': 'application/zip', '.psd': 'image/vnd.adobe.photoshop', '.mp4': 'video/mp4', '.txt': 'text/plain'}
ALLOWED.update({extension: 'text/plain' for extension in TEXT_SOURCE})

def validate_file(path, suffix):
    with path.open('rb') as stream:
        head = stream.read(32)
    if suffix in ('.png', '.jpg', '.jpeg', '.webp', '.gif'):
        try:
            with Image.open(path) as img:
                require(img.format in {'PNG', 'JPEG', 'WEBP', 'GIF'} and Image.MIME.get(img.format) == ALLOWED[suffix], 'Тип изображения не соответствует расширению')
                img.verify()
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
            raise HTTPException(400, 'Повреждённое изображение')
    elif suffix == '.pdf':
        require(head.startswith(b'%PDF-'), 'Некорректный PDF')
    elif suffix == '.zip':
        require(head.startswith((b'PK\x03\x04', b'PK\x05\x06')), 'Некорректный ZIP')
    elif suffix == '.psd':
        require(head.startswith(b'8BPS'), 'Некорректный PSD')
    elif suffix == '.mp4':
        require(head[4:8] == b'ftyp', 'Некорректный MP4')
    elif suffix in TEXT_SOURCE:
        try:
            content = path.read_text(encoding='utf-8-sig')
            require('\x00' not in content, 'Исходный код должен быть текстовым файлом')
        except UnicodeDecodeError:
            raise HTTPException(400, 'Текстовый файл должен быть в UTF-8')

@app.post('/api/upload', status_code=201)
async def upload(files: list[UploadFile] | None = File(default=None), file: UploadFile | None = File(default=None), order_id: str = '', user=Depends(current_user), db=Depends(session)):
    extensions = None
    if order_id:
        await require_approved(db, user)
        order = await get_or_404(db, Order, order_id)
        require(order.assigned_designer_id == user.id and order.status in ('in_progress', 'revision'), 'Сдача работы недоступна', 403)
        category = await db.get(Category, order.category_id)
        extensions = delivery_formats(category.slug)
    incoming = (files or []) + ([file] if file else [])
    require(1 <= len(incoming) <= 20, 'Загрузите от 1 до 20 файлов')
    paths, result, stored_names = [], [], []
    total = 0
    try:
        for item in incoming:
            suffix = Path(item.filename or '').suffix.lower()
            require(suffix in ALLOWED, 'Этот формат файла не поддерживается')
            require(extensions is None or suffix in extensions, 'Допустимые форматы работы: ' + ', '.join(extensions or []))
            require(suffix in TEXT_SOURCE or item.content_type in (ALLOWED[suffix], 'application/octet-stream', 'application/x-zip-compressed'), 'Тип файла не соответствует расширению')
            name = f'{uuid4()}{suffix}'
            path = UPLOADS / name
            paths.append(path)
            size = 0
            with path.open('wb') as out:
                while chunk := await item.read(1024 * 1024):
                    size += len(chunk)
                    total += len(chunk)
                    require(size <= 50 * 1024 * 1024 and total <= 200 * 1024 * 1024, 'Лимит: 50 МБ на файл, 200 МБ на загрузку', 413)
                    out.write(chunk)
            require(size > 0, 'Файл пуст')
            await asyncio.to_thread(validate_file, path, suffix)
            if file_storage:
                await file_storage.put(name, path, ALLOWED[suffix])
                stored_names.append(name)
            record = Upload(user_id=user.id, file_url=f'/api/files/{name}', original_name=Path(item.filename).name[:200], file_type=ALLOWED[suffix], size=size)
            db.add(record)
            await db.flush()
            result.append(dump(record))
        await db.commit()
        if file_storage:
            for path in paths:
                try:
                    path.unlink(missing_ok=True)
                except OSError:
                    # A committed remote object must not be deleted because temp cleanup failed.
                    pass
        return result
    except Exception:
        await db.rollback()
        for name in stored_names:
            try:
                await file_storage.remove(name)
            except Exception:
                import logging
                logging.getLogger(__name__).warning('Could not clean up an uncommitted upload: %s', name)
        for path in paths:
            path.unlink(missing_ok=True)
        raise
    finally:
        for item in incoming:
            await item.close()

async def accessible_file(name, token, db):
    record = await db.scalar(select(Upload).where(Upload.file_url == f'/api/files/{name}'))
    require(record is not None, 'Файл не найден', 404)
    public = await db.scalar(select(PortfolioItem.id).where(PortfolioItem.file_url == record.file_url)) or await db.scalar(select(User.id).where(User.avatar_url == record.file_url))
    if not public:
        try:
            payload = decode(token, 'file')
            require(payload.get('file') == name, 'Нет доступа', 403)
        except HTTPException as exc:
            if exc.status_code != 401:
                raise
            payload = decode(token)
        user = await db.get(User, payload['sub'])
        require(user and not user.is_banned, 'Нет доступа', 403)
        allowed = user.id == record.user_id or user.role == 'superadmin'
        if not allowed:
            order_ids = (await db.scalars(select(OrderFile.order_id).where(OrderFile.file_url == record.file_url))).all()
            chats = (await db.scalars(select(Message).where(Message.sender_id == record.user_id))).all()
            order_ids = list(order_ids) + [m.order_id for m in chats if record.file_url in m.attachments]
            for oid in order_ids:
                if participant(await db.get(Order, oid), user):
                    allowed = True
                    break
        require(allowed, 'Нет доступа', 403)
    return record, public

@app.post('/api/files/{name}/link')
async def file_link(name: str, user=Depends(current_user), db=Depends(session)):
    ticket = jwt.encode({'sub': user.id, 'type': 'file', 'file': name,
                         'exp': now() + timedelta(minutes=30)}, SECRET, algorithm='HS256')
    record, public = await accessible_file(name, ticket, db)
    return {'url': f'/api/files/{name}?token={ticket}', 'original_name': record.original_name,
            'file_type': record.file_type}

@app.get('/api/files/{name}')
async def download(name: str, request: Request, token: str = '', preview: bool = False, db=Depends(session)):
    record, public = await accessible_file(name, token, db)
    inline = preview and record.file_type.startswith(('image/', 'video/')) or bool(public)
    if file_storage:
        return await file_storage.response(name, record.file_type, record.original_name, inline, request.headers.get('range'))
    return FileResponse(UPLOADS / name, media_type=record.file_type, filename=record.original_name,
                        content_disposition_type='inline' if inline else 'attachment',
                        headers={'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store'})

@app.get('/api/orders/{oid}/messages')
async def messages(oid: str, user=Depends(current_user), db=Depends(session)):
    order = await get_or_404(db, Order, oid)
    require(participant(order, user), 'Нет доступа', 403)
    await db.execute(update(Message).where(Message.order_id == oid, Message.sender_id != user.id).values(is_read=True))
    await db.commit()
    return [await message_data(db, m) for m in (await db.scalars(select(Message).where(Message.order_id == oid).order_by(Message.created_at))).all()]

async def message_data(db, message):
    sender = await db.get(User, message.sender_id)
    return {**dump(message), 'sender_name': sender.username, 'sender_role': sender.role}

sockets = defaultdict(set)

@app.websocket('/api/ws/orders/{oid}')
async def chat(socket: WebSocket, oid: str):
    origin = socket.headers.get('origin')
    # Same-origin LAN access uses the server's actual host (e.g. 192.168.x.x:8002).
    from urllib.parse import urlsplit
    parsed_origin = urlsplit(origin or '')
    same_origin = parsed_origin.scheme in ('http', 'https') and parsed_origin.netloc == socket.headers.get('host')
    if origin and origin not in ALLOWED_ORIGINS and not same_origin:
        await socket.close(code=1008)
        return
    await socket.accept()
    try:
        auth = await asyncio.wait_for(socket.receive_json(), timeout=10)
        payload = decode(auth.get('token', ''))
        async with Session() as db:
            user = await db.get(User, payload['sub'])
            order = await db.get(Order, oid)
            require(user and not user.is_banned and order and participant(order, user), 'Нет доступа', 403)
            await require_approved(db, user)
        sockets[oid].add(socket)
        await socket.send_json({'type': 'ready'})
        recent = []
        while True:
            raw = await socket.receive_json()
            try:
                require(time.time() < payload['exp'], 'Сессия истекла', 401)
                recent = [t for t in recent if t > time.monotonic() - 10]
                require(len(recent) < 15, 'Слишком много сообщений', 429)
                recent.append(time.monotonic())
                data = ChatInput.model_validate(raw)
                async with Session() as db:
                    await acquire_write_lock(db)
                    user = await db.get(User, payload['sub'])
                    order = await db.get(Order, oid)
                    require(user and not user.is_banned and order and participant(order, user), 'Нет доступа', 403)
                    await require_approved(db, user)
                    for url in data.attachments:
                        await owned_upload(db, url, user.id)
                    message = Message(order_id=oid, sender_id=user.id, **data.model_dump())
                    db.add(message)
                    for uid in {order.customer_id, order.assigned_designer_id} - {None, user.id}:
                        await enqueue(db, uid, f'Новое сообщение в заказе «{order.title}» от {user.username}',
                                      f'/orders/{oid}', key=f'chat:{oid}:{int(time.time() // 60)}')
                    await db.commit()
                    event = jsonable_encoder({'type': 'message', 'message': await message_data(db, message)})
                for peer in list(sockets[oid]):
                    try:
                        await peer.send_json(event)
                    except Exception:
                        sockets[oid].discard(peer)
            except (HTTPException, ValidationError) as exc:
                await socket.send_json({'type': 'error', 'detail': exc.detail if isinstance(exc, HTTPException) else 'Проверьте сообщение'})
                if isinstance(exc, HTTPException) and exc.status_code in (401, 403):
                    await socket.close(code=1008)
                    break
    except (WebSocketDisconnect, HTTPException, asyncio.TimeoutError, ValueError, KeyError):
        try:
            await socket.close(code=1008)
        except RuntimeError:
            pass
    finally:
        sockets[oid].discard(socket)
        if not sockets[oid]:
            sockets.pop(oid, None)

@app.get('/api/admin/stats')
async def stats(user=Depends(admin), db=Depends(session)):
    commission = await db.scalar(select(func.coalesce(func.sum(Transaction.amount), 0)).where(Transaction.type == 'commission'))
    expenses = -await db.scalar(select(func.coalesce(func.sum(Transaction.amount), 0)).where(Transaction.type == 'referral_expense'))
    return {'users': await db.scalar(select(func.count()).select_from(User)), 'orders': await db.scalar(select(func.count()).select_from(Order)), 'turnover': await db.scalar(select(func.coalesce(func.sum(Order.final_price), 0)).where(Order.status == 'completed')), 'commission': commission, 'referral_expenses': expenses, 'net_commission': commission - expenses, 'escrow': await db.scalar(select(func.coalesce(func.sum(Order.final_price), 0)).where(Order.status.not_in(['completed', 'refunded'])))}

@app.get('/api/admin/users')
async def admin_users(user=Depends(admin), db=Depends(session)):
    return [dump(u) for u in (await db.scalars(select(User).order_by(User.created_at.desc()))).all()]

@app.get('/api/admin/accounts')
async def admin_accounts(user=Depends(admin), db=Depends(session)):
    rows = (await db.execute(select(User, AccountModeration).join(AccountModeration, AccountModeration.user_id == User.id)
                            .where(AccountModeration.status == 'pending').order_by(AccountModeration.submitted_at))).all()
    result = []
    for target, review in rows:
        profile = await db.get(DesignerProfile, target.id)
        portfolio = (await db.scalars(select(PortfolioItem).where(PortfolioItem.designer_id == target.id))).all()
        result.append({'user': dump(target), 'review': dump(review), 'profile': dump(profile) if profile else None,
                       'portfolio': [dump(item) for item in portfolio]})
    return result

@app.post('/api/admin/accounts/{uid}')
async def moderate_account(uid: str, data: AccountDecision, user=Depends(admin), db=Depends(session)):
    user = await locked_user(db, user)
    target = await get_or_404(db, User, uid)
    review = await get_or_404(db, AccountModeration, uid)
    require(target.role != 'superadmin' and review.status == 'pending', 'Нет заявки на рассмотрении')
    if data.approved:
        await validate_account(db, target)
    review.status = 'approved' if data.approved else 'rejected'
    review.reason, review.reviewed_at, review.reviewed_by = data.reason, now(), user.id
    profile = await db.get(DesignerProfile, uid)
    if profile:
        profile.is_verified, profile.is_moderated = data.approved, True
    await enqueue(db, uid, 'Ваш аккаунт одобрен. Можно начинать работу.' if data.approved else f'Аккаунт возвращён на доработку: {data.reason}')
    await db.commit()
    return dump(review)

@app.get('/api/admin/designers')
async def admin_designers(user=Depends(admin), db=Depends(session)):
    return [dump(p) for p in (await db.scalars(select(DesignerProfile).where(DesignerProfile.is_moderated == False))).all()]

@app.post('/api/admin/designers/{uid}')
async def moderate_designer(uid: str, data: Decision, user=Depends(admin), db=Depends(session)):
    await get_or_404(db, DesignerProfile, uid)
    return await moderate_account(uid, AccountDecision(approved=data.approved,
        reason='' if data.approved else 'Дополните профиль исполнителя'), user, db)

@app.get('/api/admin/reviews')
async def admin_reviews(user=Depends(admin), db=Depends(session)):
    return [dump(r) for r in (await db.scalars(select(Review).order_by(Review.created_at.desc()))).all()]

@app.post('/api/admin/reviews/{rid}')
async def moderate_review(rid: str, data: Decision, user=Depends(admin), db=Depends(session)):
    await locked_user(db, user)
    item = await get_or_404(db, Review, rid)
    item.is_moderated = True
    item.is_approved = data.approved
    await db.flush()
    rating, count = (await db.execute(select(func.avg(Review.rating), func.count()).where(Review.to_user_id == item.to_user_id, Review.is_approved == True))).one()
    designer_user = await db.get(User, item.to_user_id)
    designer_user.rating = round(rating or 0, 2)
    designer_user.reviews_count = count
    if data.approved:
        await enqueue(db, item.to_user_id, f'Опубликован новый отзыв: {item.rating} из 5', f'/designers/{item.to_user_id}')
    await db.commit()
    return dump(item)

@app.get('/api/admin/appeals')
async def admin_appeals(user=Depends(admin), db=Depends(session)):
    return [dump(a) for a in (await db.scalars(select(Appeal).order_by(Appeal.created_at.desc()))).all()]

@app.post('/api/admin/appeals/{aid}/resolve')
async def resolve(aid: str, data: Resolution, user=Depends(admin), db=Depends(session)):
    user = await locked_user(db, user)
    appeal = await get_or_404(db, Appeal, aid)
    order = await get_or_404(db, Order, appeal.order_id)
    require(appeal.status == 'pending' and order.status == 'disputed', 'Апелляция уже рассмотрена')
    await settle(db, order, refund=data.outcome == 'refund')
    appeal.status = 'resolved'
    appeal.resolution = data.resolution
    appeal.resolved_by = user.id
    appeal.resolved_at = now()
    await order_event(db, order, f'Решение по апелляции: {data.resolution}')
    await db.commit()
    return dump(appeal)

@app.post('/api/admin/balance')
async def edit_balance(data: BalanceEdit, user=Depends(admin), db=Depends(session)):
    await locked_user(db, user)
    target = await get_or_404(db, User, data.user_id)
    require(data.amount != 0 and target.balance + data.amount >= 0, 'Баланс не может быть отрицательным, сумма — нулевой')
    target.balance += data.amount
    ledger(db, target.id, data.amount, 'adjustment', data.description)
    await enqueue(db, target.id, f'Изменение баланса: {data.amount:+} ₽\nОснование: {data.description}')
    await db.commit()
    return dump(target)

# One origin serves the production frontend, HTTP API and WebSocket chat.
# Register after API routes so unknown /api paths remain real 404 responses.
DIST = ROOT.parent / 'frontend' / 'dist'
if DIST.is_dir():
    app.mount('/assets', StaticFiles(directory=DIST / 'assets'), name='assets')

    @app.get('/{frontend_path:path}', include_in_schema=False)
    async def frontend(frontend_path: str):
        if frontend_path == 'api' or frontend_path.startswith('api/'):
            raise HTTPException(404, 'Не найдено')
        return FileResponse(DIST / 'index.html', headers={'Cache-Control': 'no-cache'})
