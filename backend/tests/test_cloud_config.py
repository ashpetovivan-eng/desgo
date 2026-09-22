import asyncio
import httpx
import pytest
from backend.cloud_config import validate_cloud_config
from backend.storage import SupabaseStorage


def test_production_rejects_ephemeral_storage(monkeypatch):
    settings = {'APP_ENV':'production', 'JWT_SECRET':'x'*40, 'ADMIN_PASSWORD':'a'*20,
                'DATABASE_URL':'sqlite+aiosqlite:///temporary.db', 'TELEGRAM_BOT_TOKEN':'test',
                'SUPABASE_URL':'https://test.supabase.co', 'SUPABASE_SERVICE_ROLE_KEY':'test',
                'STORAGE_BACKEND':'supabase', 'PUBLIC_APP_URL':'https://test.onrender.com'}
    for key,value in settings.items():
        monkeypatch.setenv(key,value)
    with pytest.raises(RuntimeError, match='PostgreSQL'):
        validate_cloud_config()
    monkeypatch.setenv('DATABASE_URL','postgresql://user:password@example.com/db')
    validate_cloud_config()
    monkeypatch.setenv('STORAGE_BACKEND','local')
    with pytest.raises(RuntimeError, match='STORAGE_BACKEND'):
        validate_cloud_config()


def test_reject_public_bucket():
    transport=httpx.MockTransport(lambda r:httpx.Response(200,json={'public':True}))
    storage=SupabaseStorage('https://test.supabase.co','test',transport=transport)
    with pytest.raises(RuntimeError,match='PRIVATE'):
        asyncio.run(storage.ensure_bucket())


def test_create_private_bucket():
    calls=[]
    def handler(request):
        calls.append(request)
        if len(calls)==1:
            return httpx.Response(400,json={'statusCode':'404','error':'not_found'})
        return httpx.Response(200,json={'public':False})
    storage=SupabaseStorage('https://test.supabase.co','test',transport=httpx.MockTransport(handler))
    asyncio.run(storage.ensure_bucket())
    import json
    assert json.loads(calls[1].content)['public'] is False
    assert calls[1].headers['authorization']=='Bearer test'
