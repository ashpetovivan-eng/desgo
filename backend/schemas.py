from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

class Schema(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True, validate_default=True)

class Credentials(Schema):
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)

    @field_validator('password')
    @classmethod
    def password_bytes(cls, value):
        if len(value.encode()) > 72:
            raise ValueError('Пароль должен занимать не более 72 байт')
        return value

class Register(Credentials):
    referral_code: str = Field(default='', max_length=32, pattern=r'^[a-zA-Z0-9_-]*$')
    username: str = Field(min_length=2, max_length=60)
    role: Literal['customer', 'designer'] = 'customer'

class Refresh(Schema):
    refresh_token: str

class TelegramLogin(Schema):
    init_data: str = Field(min_length=1, max_length=16384)

class RoleInput(Schema):
    role: Literal['customer', 'designer']

class ProfileEdit(Schema):
    username: str = Field(min_length=2, max_length=60)
    first_name: str = Field(default='', max_length=60)
    last_name: str = Field(default='', max_length=60)
    avatar_url: str = ''

class DesignerEdit(Schema):
    display_name: str = Field(min_length=2, max_length=60)
    bio: str = Field(default='', max_length=3000)
    skills: list[str] = Field(default_factory=lambda: [], max_length=20)
    min_budget: Decimal = Field(default=100, ge=100, le=10000000, decimal_places=2)
    max_budget: Decimal = Field(default=100000, ge=100, le=10000000, decimal_places=2)

    @model_validator(mode='after')
    def valid_range(self):
        if self.max_budget < self.min_budget or any(not s or len(s) > 40 for s in self.skills):
            raise ValueError('Проверьте диапазон бюджета и навыки')
        return self

class OrderCreate(Schema):
    specialization: str = Field(default='', max_length=40)
    title: str = Field(min_length=3, max_length=150)
    description: str = Field(min_length=10, max_length=10000)
    category_id: str
    budget: Decimal = Field(ge=100, le=10000000, decimal_places=2)
    deadline_hours: Literal[12, 24, 48, 72, 168]
    revision_package: Literal['base', 'standard', 'premium']
    brief_data: dict[str, str] = Field(default_factory=lambda: {})

class TextInput(Schema):
    text: str = Field(min_length=1, max_length=5000)

class FilesInput(Schema):
    files: list[str] = Field(min_length=1, max_length=20)
    description: str = Field(default='', max_length=2000)

class ReviewInput(TextInput):
    rating: int = Field(ge=1, le=5)

class Decision(Schema):
    approved: bool

class AccountDecision(Decision):
    reason: str = Field(default='', max_length=2000)

    @model_validator(mode='after')
    def rejection_reason(self):
        if not self.approved and len(self.reason) < 3:
            raise ValueError('Укажите причину отклонения')
        return self

class BalanceEdit(Schema):
    user_id: str
    amount: Decimal = Field(ge=-10000000, le=10000000, decimal_places=2)
    description: str = Field(min_length=3, max_length=500)

class Resolution(Schema):
    outcome: Literal['refund', 'pay_designer']
    resolution: str = Field(min_length=3, max_length=3000)

class ChatInput(Schema):
    text: str = Field(default='', max_length=5000)
    attachments: list[str] = Field(default_factory=lambda: [], max_length=10)

    @model_validator(mode='after')
    def not_empty(self):
        if not self.text and not self.attachments:
            raise ValueError('Введите сообщение')
        return self
