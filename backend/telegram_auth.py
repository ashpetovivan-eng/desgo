"""Validate Telegram Mini App initData on the server; never trust initDataUnsafe."""
import hashlib
import hmac
import json
import os
import time
from urllib.parse import parse_qsl
from fastapi import HTTPException


def validate_init_data(raw: str):
    token = os.getenv('TELEGRAM_BOT_TOKEN', '').strip()
    if not token:
        raise HTTPException(503, 'Вход через Telegram пока не настроен на сервере')
    try:
        pairs = parse_qsl(raw, keep_blank_values=True, strict_parsing=True)
        fields = dict(pairs)
        if len(fields) != len(pairs):
            raise ValueError('Duplicate fields')
        received_hash = fields.pop('hash')
        check = '\n'.join(f'{key}={value}' for key, value in sorted(fields.items()))
        secret = hmac.new(b'WebAppData', token.encode(), hashlib.sha256).digest()
        expected = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, received_hash):
            raise ValueError('Invalid signature')
        age = time.time() - int(fields['auth_date'])
        if age < -30 or age > 3600:
            raise ValueError('Expired initData')
        user = json.loads(fields['user'])
        if not isinstance(user, dict) or type(user.get('id')) is not int or not 0 < user['id'] < 2**53:
            raise ValueError('Invalid user')
        if not isinstance(user.get('first_name'), str):
            raise ValueError('Invalid name')
        # The launch parameter is trusted only after verifying the full initData signature.
        user['_start_param'] = fields.get('start_param', '')
        return user
    except (ValueError, KeyError, TypeError):
        raise HTTPException(401, 'Не удалось подтвердить вход. Закройте Mini App и откройте его снова из бота.')
