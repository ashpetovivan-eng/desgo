from datetime import datetime, timezone
from uuid import uuid4
from sqlalchemy import String, Text, ForeignKey, Numeric, JSON, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from .db import Base

def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)

class Id:
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))

class Created:
    created_at: Mapped[datetime] = mapped_column(default=now)

class User(Id, Created, Base):
    __tablename__ = 'users'
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str]
    username: Mapped[str]
    first_name: Mapped[str] = mapped_column(default='')
    last_name: Mapped[str] = mapped_column(default='')
    avatar_url: Mapped[str] = mapped_column(default='')
    role: Mapped[str] = mapped_column(default='customer')
    balance: Mapped[float] = mapped_column(Numeric(14, 2), default=0)
    rating: Mapped[float] = mapped_column(default=0)
    reviews_count: Mapped[int] = mapped_column(default=0)
    is_banned: Mapped[bool] = mapped_column(default=False)
    is_verified_email: Mapped[bool] = mapped_column(default=False)

class RoleSelection(Base):
    __tablename__ = 'role_selections'
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'), primary_key=True)

class AccountModeration(Base):
    __tablename__ = 'account_moderation'
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'), primary_key=True)
    status: Mapped[str] = mapped_column(default='draft')
    reason: Mapped[str] = mapped_column(Text, default='')
    submitted_at: Mapped[datetime | None]
    reviewed_at: Mapped[datetime | None]
    reviewed_by: Mapped[str | None] = mapped_column(String(36), ForeignKey('users.id'))

class DesignerProfile(Base):
    __tablename__ = 'designer_profiles'
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'), primary_key=True)
    display_name: Mapped[str]
    bio: Mapped[str] = mapped_column(Text, default='')
    skills: Mapped[list] = mapped_column(JSON, default=lambda: [])
    min_budget: Mapped[float] = mapped_column(Numeric(14, 2), default=100)
    max_budget: Mapped[float] = mapped_column(Numeric(14, 2), default=100000)
    is_verified: Mapped[bool] = mapped_column(default=False)
    is_moderated: Mapped[bool] = mapped_column(default=False)
    portfolio_count: Mapped[int] = mapped_column(default=0)

class PortfolioItem(Id, Created, Base):
    __tablename__ = 'portfolio_items'
    designer_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    file_url: Mapped[str]
    description: Mapped[str] = mapped_column(default='')
    file_type: Mapped[str]

class Category(Id, Base):
    __tablename__ = 'categories'
    name: Mapped[str]
    slug: Mapped[str] = mapped_column(unique=True)
    description: Mapped[str] = mapped_column(default='')
    brief_template: Mapped[dict] = mapped_column(JSON, default=lambda: {})
    is_active: Mapped[bool] = mapped_column(default=True)

class Order(Id, Created, Base):
    __tablename__ = 'orders'
    customer_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    title: Mapped[str]
    description: Mapped[str] = mapped_column(Text)
    category_id: Mapped[str] = mapped_column(String(36), ForeignKey('categories.id'))
    budget: Mapped[float] = mapped_column(Numeric(14, 2))
    deadline_hours: Mapped[int]
    revision_package: Mapped[str]
    revision_multiplier: Mapped[float] = mapped_column(Numeric(3, 2))
    final_price: Mapped[float] = mapped_column(Numeric(14, 2))
    status: Mapped[str] = mapped_column(default='open')
    assigned_designer_id: Mapped[str | None] = mapped_column(String(36), ForeignKey('users.id'))
    brief_data: Mapped[dict] = mapped_column(JSON, default=lambda: {})
    revision_count: Mapped[int] = mapped_column(default=0)
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)
    assigned_at: Mapped[datetime | None]
    first_submitted_at: Mapped[datetime | None]
    completed_at: Mapped[datetime | None]

class OrderResponse(Id, Created, Base):
    __tablename__ = 'order_responses'
    __table_args__ = (UniqueConstraint('order_id', 'designer_id'),)
    order_id: Mapped[str] = mapped_column(String(36), ForeignKey('orders.id'))
    designer_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    message: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(default='pending')

class OrderFile(Id, Created, Base):
    __tablename__ = 'order_files'
    order_id: Mapped[str] = mapped_column(String(36), ForeignKey('orders.id'))
    file_url: Mapped[str]
    file_type: Mapped[str]
    uploaded_by: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    description: Mapped[str] = mapped_column(default='')

class Review(Id, Created, Base):
    __tablename__ = 'reviews'
    __table_args__ = (UniqueConstraint('order_id'),)
    order_id: Mapped[str] = mapped_column(String(36), ForeignKey('orders.id'))
    from_user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    to_user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    rating: Mapped[int]
    text: Mapped[str] = mapped_column(Text)
    is_moderated: Mapped[bool] = mapped_column(default=False)
    is_approved: Mapped[bool] = mapped_column(default=False)

class Transaction(Id, Created, Base):
    __tablename__ = 'transactions'
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    amount: Mapped[float] = mapped_column(Numeric(14, 2))
    type: Mapped[str]
    description: Mapped[str]
    related_order_id: Mapped[str | None] = mapped_column(String(36), ForeignKey('orders.id'))

class Appeal(Id, Created, Base):
    __tablename__ = 'appeals'
    order_id: Mapped[str] = mapped_column(String(36), ForeignKey('orders.id'), unique=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(default='pending')
    resolution: Mapped[str] = mapped_column(default='')
    resolved_by: Mapped[str | None] = mapped_column(String(36), ForeignKey('users.id'))
    resolved_at: Mapped[datetime | None]

class Message(Id, Created, Base):
    __tablename__ = 'messages'
    order_id: Mapped[str] = mapped_column(String(36), ForeignKey('orders.id'))
    sender_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    text: Mapped[str] = mapped_column(Text)
    attachments: Mapped[list] = mapped_column(JSON, default=lambda: [])
    is_read: Mapped[bool] = mapped_column(default=False)

class Upload(Id, Created, Base):
    __tablename__ = 'uploads'
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    file_url: Mapped[str] = mapped_column(unique=True)
    original_name: Mapped[str]
    file_type: Mapped[str]
    size: Mapped[int]

class RefreshToken(Base):
    __tablename__ = 'refresh_tokens'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    expires_at: Mapped[datetime]

class TelegramIdentity(Base):
    __tablename__ = 'telegram_identities'
    telegram_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'), unique=True)

class Nickname(Base):
    __tablename__ = 'nicknames'
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'), primary_key=True)
    normalized: Mapped[str] = mapped_column(String(240), unique=True)

class NotificationSettings(Base):
    __tablename__ = 'notification_settings'
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'), primary_key=True)
    topics: Mapped[list] = mapped_column(JSON, default=lambda: [])
    enabled: Mapped[bool] = mapped_column(default=False)
    new_orders: Mapped[bool] = mapped_column(default=True)
    events: Mapped[bool] = mapped_column(default=True)
    campaigns: Mapped[bool] = mapped_column(default=False)
    blocked: Mapped[bool] = mapped_column(default=False)

class ChannelMembership(Base):
    __tablename__ = 'channel_memberships'
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'), primary_key=True)
    channel: Mapped[str]
    subscribed: Mapped[bool] = mapped_column(default=False)
    checked_at: Mapped[datetime] = mapped_column(default=now)

class ReferralCode(Base):
    __tablename__ = 'referral_codes'
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'), primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True)

class Referral(Created, Base):
    __tablename__ = 'referrals'
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'), primary_key=True)
    inviter_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'), index=True)
    activated_at: Mapped[datetime | None]

class ReferralReward(Id, Created, Base):
    __tablename__ = 'referral_rewards'
    order_id: Mapped[str] = mapped_column(String(36), ForeignKey('orders.id'), unique=True)
    inviter_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'), index=True)
    customer_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    commission: Mapped[float] = mapped_column(Numeric(14, 2))
    percent: Mapped[int]
    amount: Mapped[float] = mapped_column(Numeric(14, 2))

class Broadcast(Id, Created, Base):
    __tablename__ = 'broadcasts'
    created_by: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    text: Mapped[str] = mapped_column(Text)
    audience: Mapped[str] = mapped_column(default='all')
    topic: Mapped[str] = mapped_column(default='')
    status: Mapped[str] = mapped_column(default='draft')

class Notification(Id, Created, Base):
    __tablename__ = 'notifications'
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey('users.id'))
    event_key: Mapped[str] = mapped_column(String(200), unique=True)
    kind: Mapped[str]
    text: Mapped[str] = mapped_column(Text)
    path: Mapped[str] = mapped_column(default='/profile')
    broadcast_id: Mapped[str | None] = mapped_column(String(36), ForeignKey('broadcasts.id'))
    status: Mapped[str] = mapped_column(default='pending', index=True)
    attempts: Mapped[int] = mapped_column(default=0)
    available_at: Mapped[datetime] = mapped_column(default=now)
    last_error: Mapped[str] = mapped_column(default='')
    sent_at: Mapped[datetime | None]
