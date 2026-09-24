import asyncio
import io
import os
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from decimal import Decimal
import pytest
from PIL import Image

TEST_ROOT = Path(tempfile.mkdtemp(prefix='desgo-tests-'))
os.environ['DATABASE_URL'] = os.getenv('TEST_DATABASE_URL') or f'sqlite+aiosqlite:///{TEST_ROOT / "test.db"}'
os.environ['UPLOAD_DIR'] = str(TEST_ROOT / 'uploads')
os.environ['JWT_SECRET'] = 'test-only-secret-never-use-in-production-123456789'
os.environ['NOTIFICATIONS_ENABLED'] = '0'
os.environ['REQUIRED_CHANNEL'] = ''  # Channel integration is tested separately with a mocked Telegram API.
from fastapi.testclient import TestClient
from backend.main import app
from backend.db import Session
from backend.models import Order, now
from backend.security import attempts

@pytest.fixture(scope='module')
def client():
    with TestClient(app) as c:
        yield c

@pytest.fixture(autouse=True)
def reset_limiter():
    attempts.clear()

def auth(c, email, register=True):
    data = {'email': email, 'password': 'password123'}
    if register:
        data['username'] = email.split('@')[0]
    r = c.post('/api/auth/register' if register else '/api/auth/login', json=data)
    assert r.status_code in (200, 201), r.text
    data = r.json()
    return {'Authorization': f'Bearer {data["access_token"]}'}, data

def admin(c):
    r = c.post('/api/auth/login', json={'email': 'admin@desgo.ru', 'password': 'admin123'})
    assert r.status_code == 200, r.text
    return {'Authorization': f'Bearer {r.json()["access_token"]}'}

def ok(c, path, headers, data=None, method='post'):
    r = getattr(c, method)(f'/api{path}', headers=headers, **({'json': data} if data is not None else {}))
    assert r.status_code in (200, 201), (path, r.status_code, r.text)
    return r.json()

def setup_deal(c, suffix, package='base', budget=100):
    a = admin(c)
    customer, cu = auth(c, f'customer{suffix}@example.com')
    designer, du = auth(c, f'designer{suffix}@example.com')
    approve_account(c, customer, cu['user']['id'], a)
    approve_account(c, designer, du['user']['id'], a, designer=True)
    ok(c, '/admin/balance', a, {'user_id': cu['user']['id'], 'amount': 10000, 'description': 'Test topup'})
    category = next(x['id'] for x in c.get('/api/categories').json() if x['slug'] == 'other')
    payload = {'title': 'Test design order', 'description': 'Create a beautiful design please.', 'category_id': category, 'budget': budget, 'deadline_hours': 24, 'revision_package': package}
    order = ok(c, '/orders', customer, payload)
    response = ok(c, f'/orders/{order["id"]}/responses', designer, {'text': 'I can do this'})
    ok(c, f'/orders/{order["id"]}/assign/{response["id"]}', customer)
    return a, customer, cu, designer, du, order, payload

def upload(c, headers, image=False):
    if image:
        buffer = io.BytesIO()
        Image.new('RGB', (8, 8), 'blue').save(buffer, 'PNG')
        file = ('design.png', buffer.getvalue(), 'image/png')
    else:
        file = ('design.txt', b'Final design deliverable', 'text/plain')
    r = c.post('/api/upload', headers=headers, files={'file': file})
    assert r.status_code == 201, r.text
    return r.json()[0]['file_url']

def approve_account(c, headers, uid, administrator, designer=False):
    avatar = upload(c, headers, image=True)
    ok(c, '/me', headers, {'username': 'Test ' + uid, 'first_name': 'Test', 'last_name': 'Account', 'avatar_url': avatar}, 'patch')
    if designer:
        ok(c, '/me/designer', headers, {'display_name': 'Designer', 'bio': 'Experienced designer', 'skills': ['Figma']}, 'put')
        ok(c, '/me/notifications', headers, {'topics':['web-design']}, 'put')
        ok(c, '/me/portfolio', headers, {'files': [avatar]})
    ok(c, '/me/moderation', headers)
    ok(c, f'/admin/accounts/{uid}', administrator, {'approved': True})

@pytest.mark.parametrize('role', ['customer', 'designer'])
def test_mandatory_account_moderation(client, role):
    c = client
    administrator = admin(c)
    headers, account = auth(c, f'moderation-{role}@example.com')
    uid = account['user']['id']
    assert ok(c, '/me', headers, method='get')['moderation_status'] == 'draft'
    assert c.get('/api/orders', headers=headers).status_code == 403
    assert c.post('/api/orders', headers=headers, json={}).status_code == 403
    assert c.post('/api/me/moderation', headers=headers).status_code == 400
    avatar = upload(c, headers, image=True)
    profile_data = {'username': 'Applicant-' + role, 'first_name': 'Test', 'last_name': 'Applicant', 'avatar_url': avatar}
    ok(c, '/me', headers, profile_data, 'patch')
    if role == 'designer':
        ok(c, '/me/designer', headers, {'display_name': 'Designer'}, 'put')
        assert c.post('/api/me/moderation', headers=headers).status_code == 400
        ok(c, '/me/designer', headers, {'display_name': 'Designer', 'bio': 'Complete designer bio', 'skills': ['Figma']}, 'put')
        ok(c, '/me/notifications', headers, {'topics':['web-design']}, 'put')
        assert c.post('/api/me/moderation', headers=headers).status_code == 400
        ok(c, '/me/portfolio', headers, {'files': [avatar]})
    ok(c, '/me/moderation', headers)
    assert ok(c, '/me', headers, method='get')['moderation_status'] == 'pending'
    assert c.get('/api/orders', headers=headers).status_code == 403
    assert c.post('/api/me/moderation', headers=headers).status_code == 400
    assert any(item['user']['id'] == uid for item in ok(c, '/admin/accounts', administrator, method='get'))
    assert c.post(f'/api/admin/accounts/{uid}', headers=headers, json={'approved': True}).status_code == 403
    assert c.post(f'/api/admin/accounts/{uid}', headers=administrator, json={'approved': False}).status_code == 422
    ok(c, f'/admin/accounts/{uid}', administrator, {'approved': False, 'reason': 'Уточните имя'})
    me = ok(c, '/me', headers, method='get')
    assert me['moderation_status'] == 'rejected' and me['moderation_reason'] == 'Уточните имя'
    ok(c, '/me', headers, {**profile_data, 'first_name': 'Corrected'}, 'patch')
    assert ok(c, '/me', headers, method='get')['moderation_status'] == 'draft'
    ok(c, '/me/moderation', headers)
    ok(c, f'/admin/accounts/{uid}', administrator, {'approved': True})
    assert ok(c, '/me', headers, method='get')['moderation_status'] == 'approved'
    assert c.get('/api/orders', headers=headers).status_code == 200
    if role == 'designer':
        assert any(item['id'] == uid for item in c.get('/api/designers').json())
    ok(c, '/me', headers, {**profile_data, 'first_name': 'Changed again'}, 'patch')
    assert c.get('/api/orders', headers=headers).status_code == 403
    assert not any(item['id'] == uid for item in c.get('/api/designers').json())
    assert c.post(f'/api/admin/accounts/{uid}', headers=administrator, json={'approved': True}).status_code == 400

def test_full_deal_and_review(client):
    c = client
    a, customer, cu, designer, du, order, _ = setup_deal(c, 'full', 'standard', 100)
    oid = order['id']
    assert Decimal(str(order['final_price'])) == Decimal('120')
    assert Decimal(str(ok(c, '/me', customer, method='get')['balance'])) == Decimal('9880')
    assert Decimal(str(ok(c, '/me', customer, method='get')['frozen_balance'])) == Decimal('120')
    assert Decimal(str(ok(c, '/me', designer, method='get')['frozen_balance'])) == 0
    file = upload(c, designer)
    assert c.get(file).status_code == 401
    ok(c, f'/orders/{oid}/submit', designer, {'files': [file]})
    assert c.get(file, params={'token': cu['access_token']}).status_code == 200
    for _ in range(2):
        ok(c, f'/orders/{oid}/revision', customer, {'text': 'Please revise colors'})
        ok(c, f'/orders/{oid}/submit', designer, {'files': [file]})
    assert c.post(f'/api/orders/{oid}/revision', headers=customer, json={'text': 'Extra revision'}).status_code == 400
    ok(c, f'/orders/{oid}/accept', customer)
    assert c.post(f'/api/orders/{oid}/accept', headers=customer).status_code == 400
    assert Decimal(str(ok(c, '/me', designer, method='get')['balance'])) == Decimal('102')
    assert Decimal(str(ok(c, '/me', customer, method='get')['frozen_balance'])) == 0
    tx = ok(c, '/me/transactions', designer, method='get')
    assert len([t for t in tx if t['type'] == 'payout']) == 1
    review = ok(c, f'/orders/{oid}/reviews', customer, {'rating': 5, 'text': 'Excellent work'})
    profile = ok(c, f'/designers/{du["user"]["id"]}', customer, method='get')
    assert profile['rating'] == 0
    ok(c, f'/admin/reviews/{review["id"]}', a, {'approved': True})
    profile = ok(c, f'/designers/{du["user"]["id"]}', customer, method='get')
    assert profile['rating'] == 5 and profile['reviews_count'] == 1
    ok(c, f'/admin/reviews/{review["id"]}', a, {'approved': False})
    assert ok(c, f'/designers/{du["user"]["id"]}', customer, method='get')['rating'] == 0

def test_refund_and_admin_permissions(client):
    c = client
    a, customer, cu, designer, du, order, _ = setup_deal(c, 'refund')
    appeal = ok(c, f'/orders/{order["id"]}/appeal', customer, {'text': 'Designer did not deliver'})
    assert c.post(f'/api/orders/{order["id"]}/accept', headers=customer).status_code == 400
    assert c.get('/api/admin/stats', headers=customer).status_code == 403
    assert c.post('/api/admin/balance', headers=designer, json={'user_id':du['user']['id'],'amount':100,'description':'Forged'}).status_code == 403
    ok(c, f'/admin/appeals/{appeal["id"]}/resolve', a, {'outcome': 'refund', 'resolution': 'Refund the customer'})
    assert Decimal(str(ok(c, '/me', customer, method='get')['balance'])) == Decimal('10000')
    assert Decimal(str(ok(c, '/me', customer, method='get')['frozen_balance'])) == 0
    assert c.post(f'/api/admin/appeals/{appeal["id"]}/resolve', headers=a, json={'outcome':'refund','resolution':'Duplicate refund'}).status_code == 400
    assert c.post('/api/admin/balance', headers=a, json={'user_id': cu['user']['id'], 'amount':-10001,'description':'Too much'}).status_code == 400

def test_websocket_and_private_access(client):
    c = client
    a, customer, cu, designer, du, order, _ = setup_deal(c, 'chat')
    outsider, ou = auth(c, 'outsider@example.com')
    oid = order['id']
    assert c.get(f'/api/orders/{oid}', headers=outsider).status_code == 403
    assert c.get(f'/api/orders/{oid}/messages', headers=outsider).status_code == 403
    file = upload(c, designer)
    with c.websocket_connect(f'/api/ws/orders/{oid}', headers={'origin': 'http://testserver'}) as ws:
        ws.send_json({'token': du['access_token']})
        assert ws.receive_json()['type'] == 'ready'
        ws.send_json({'text': 'Hello customer', 'attachments':[file]})
        assert ws.receive_json()['message']['text'] == 'Hello customer'
    history = ok(c, f'/orders/{oid}/messages', customer, method='get')
    assert len(history) == 1 and history[0]['is_read']
    assert c.get(file,params={'token':cu['access_token']}).status_code == 200
    assert c.get(file,params={'token':ou['access_token']}).status_code == 403
    assert c.post(f'/api/orders/{oid}/submit',headers=designer,json={'files':[upload(c, outsider)]}).status_code == 400

def test_refresh_rotation_and_rate_limit(client):
    c = client
    headers, data = auth(c, 'refresh@example.com')
    new = c.post('/api/auth/refresh', json={'refresh_token': data['refresh_token']})
    assert new.status_code == 200
    assert c.post('/api/auth/refresh',json={'refresh_token':data['refresh_token']}).status_code == 401
    assert c.get('/api/me',headers={'Authorization':f'Bearer {data["refresh_token"]}'}).status_code == 401
    ok(c,'/auth/logout',headers,{'refresh_token':new.json()['refresh_token']})
    assert c.post('/api/auth/refresh',json={'refresh_token':new.json()['refresh_token']}).status_code == 401
    attempts.clear()
    for _ in range(10):
        assert c.post('/api/auth/login',json={'email':'nobody@example.com','password':'wrongpass'}).status_code == 401
    assert c.post('/api/auth/login',json={'email':'nobody@example.com','password':'wrongpass'}).status_code == 429

def test_upload_validation_and_portfolio_limit(client):
    c=client
    headers,data=auth(c,'portfolio@example.com')
    ok(c,'/me/designer',headers,{'display_name':'Portfolio Designer'},'put')
    assert c.post('/api/upload',headers=headers,files={'file':('evil.svg',b'<script>alert(1)</script>','image/svg+xml')}).status_code == 400
    assert c.post('/api/upload',headers=headers,files={'file':('fake.png',b'not png','image/png')}).status_code == 400
    assert c.post('/api/upload',headers=headers,files={'file':('large.txt',b'x'*(50*1024*1024+1),'text/plain')}).status_code == 413
    url=upload(c,headers,True)
    ok(c,'/me/portfolio',headers,{'files':[url]*20})
    assert c.get(url).status_code == 200
    assert c.post('/api/me/portfolio',headers=headers,json={'files':[url]}).status_code == 400
    item=ok(c,f'/designers/{data["user"]["id"]}',headers,method='get')['portfolio'][0]
    ok(c,f'/me/portfolio/{item["id"]}',headers,method='delete')
    ok(c,'/me/portfolio',headers,{'files':[url]})

def test_budget_validation_and_concurrent_escrow(client):
    c=client
    a=admin(c)
    customer,cu=auth(c,'concurrent@example.com')
    approve_account(c, customer, cu['user']['id'], a)
    ok(c,'/admin/balance',a,{'user_id':cu['user']['id'],'amount':100,'description':'Concurrency test'})
    category=c.get('/api/categories').json()[0]['id']
    payload={'title':'Concurrent design','description':'Please design a banner','category_id':category,'budget':100,'deadline_hours':12,'revision_package':'base'}
    assert c.post('/api/orders',headers=customer,json={**payload,'budget':99}).status_code == 422
    assert c.post('/api/orders',headers=customer,json={**payload,'final_price':1}).status_code == 422
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(lambda _: c.post('/api/orders',headers=customer,json=payload).status_code,range(2)))
    assert sorted(results)==[201,400]
    assert Decimal(str(ok(c,'/me',customer,method='get')['balance']))==0

def test_premium_window_and_concurrent_accept(client):
    c=client
    a,customer,cu,designer,du,order,_=setup_deal(c,'premium','premium')
    oid=order['id'];file=upload(c,designer)
    ok(c,f'/orders/{oid}/submit',designer,{'files':[file]})
    for _ in range(3):
        ok(c,f'/orders/{oid}/revision',customer,{'text':'Another revision'})
        ok(c,f'/orders/{oid}/submit',designer,{'files':[file]})
    async def expire():
        async with Session() as db:
            o=await db.get(Order,oid)
            o.first_submitted_at=now()-timedelta(hours=49)
            await db.commit()
    asyncio.run(expire())
    assert c.post(f'/api/orders/{oid}/revision',headers=customer,json={'text':'Too late'}).status_code == 400
    with ThreadPoolExecutor(max_workers=2) as pool:
        codes=list(pool.map(lambda _: c.post(f'/api/orders/{oid}/accept',headers=customer).status_code,range(2)))
    assert sorted(codes)==[200,400]
    assert Decimal(str(ok(c,'/me',designer,method='get')['balance']))==Decimal('127.5')

def test_cors_and_no_slash_redirect(client):
    r=client.options('/api/auth/login',headers={'Origin':'http://localhost:5173','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type'})
    assert r.status_code==200 and r.headers['access-control-allow-origin']=='http://localhost:5173'
    assert client.get('/api/health/',follow_redirects=False).status_code==404

def test_designer_registration_and_role_injection(client):
    payload={'email':'role@example.com','password':'password123','username':'New designer','role':'superadmin'}
    assert client.post('/api/auth/register',json=payload).status_code==422
    result=client.post('/api/auth/register',json={**payload,'role':'designer'})
    assert result.status_code==201
    data=result.json()
    assert data['user']['role']=='designer'
    profile=client.get(f'/api/designers/{data["user"]["id"]}').json()['profile']
    assert profile['is_verified'] is False and profile['display_name']=='New designer'

def telegram_data(token, uid=987654321, timestamp=None, start_param=None):
    import hashlib
    import hmac
    import json
    import time
    from urllib.parse import urlencode
    fields={'auth_date': str(int(time.time()) if timestamp is None else timestamp),
            'query_id': 'test-query',
            'user': json.dumps({'id':uid,'first_name':'Telegram User','last_name':'Test'})}
    if start_param is not None:
        fields['start_param'] = start_param
    check='\n'.join(f'{k}={v}' for k,v in sorted(fields.items()))
    secret=hmac.new(b'WebAppData',token.encode(),hashlib.sha256).digest()
    fields['hash']=hmac.new(secret,check.encode(),hashlib.sha256).hexdigest()
    return urlencode(fields)

def test_telegram_login_identity_and_bad_signatures(client, monkeypatch):
    import time
    token='123456:TEST_TOKEN_NOT_A_REAL_BOT'
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN',token)
    signed=telegram_data(token)
    first=client.post('/api/auth/telegram',json={'init_data':signed})
    assert first.status_code==200,first.text
    user=first.json()['user']
    assert user['username']=='Telegram User' and user['role']=='customer'
    again=client.post('/api/auth/telegram',json={'init_data':signed})
    assert again.json()['user']['id']==user['id']
    forged=client.post('/api/auth/telegram',json={'init_data':signed.replace('987654321','987654322')})
    assert forged.status_code==401
    wrong=client.post('/api/auth/telegram',json={'init_data':telegram_data('wrong-token')})
    assert wrong.status_code==401
    old=client.post('/api/auth/telegram',json={'init_data':telegram_data(token,timestamp=int(time.time())-3601)})
    assert old.status_code==401
    future=client.post('/api/auth/telegram',json={'init_data':telegram_data(token,timestamp=int(time.time())+120)})
    assert future.status_code==401
    duplicate=client.post('/api/auth/telegram',json={'init_data':signed+'&auth_date=1'})
    assert duplicate.status_code==401
    monkeypatch.delenv('TELEGRAM_BOT_TOKEN')
    assert client.post('/api/auth/telegram',json={'init_data':signed}).status_code==503

def test_telegram_owner_admin_access(client, monkeypatch):
    token = '123456:TEST_OWNER_TOKEN_NOT_REAL'
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN', token)
    monkeypatch.setenv('TELEGRAM_OWNER_ID', '')
    signed = telegram_data(token, uid=6368182350)
    first = client.post('/api/auth/telegram', json={'init_data': signed})
    assert first.status_code == 200
    assert first.json()['user']['role'] == 'customer'
    monkeypatch.delenv('TELEGRAM_OWNER_ID')
    promoted = client.post('/api/auth/telegram', json={'init_data': signed})
    assert promoted.status_code == 200
    assert promoted.json()['user']['id'] == first.json()['user']['id']
    assert promoted.json()['user']['role'] == 'superadmin'
    headers = {'Authorization': 'Bearer ' + promoted.json()['access_token']}
    assert client.get('/api/admin/accounts', headers=headers).status_code == 200
    assert client.get('/api/me', headers=headers).json()['moderation_status'] == 'approved'
    outsider = client.post('/api/auth/telegram', json={'init_data': telegram_data(token, uid=6368182351)})
    assert outsider.json()['user']['role'] == 'customer'
    assert client.get('/api/admin/accounts', headers={'Authorization': 'Bearer ' + outsider.json()['access_token']}).status_code == 403
    forged = telegram_data(token, uid=6368182351).replace('6368182351', '6368182350')
    assert client.post('/api/auth/telegram', json={'init_data': forged}).status_code == 401

def test_role_selection_saved_in_database(client, monkeypatch):
    token = '123:ROLE_TEST'
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN', token)
    for uid, role in [(123450001, 'customer'), (123450002, 'designer')]:
        data = {'init_data': telegram_data(token, uid=uid)}
        first = client.post('/api/auth/telegram', json=data).json()
        assert first['user']['role_selected'] is False
        headers = {'Authorization': 'Bearer ' + first['access_token']}
        ok(client, '/me/role', headers, {'role': role})
        again = client.post('/api/auth/telegram', json=data).json()
        assert again['user']['role_selected'] is True
        assert again['user']['role'] == role
        ok(client, '/me/role', headers, {'role': 'designer' if role == 'customer' else 'customer'})
        assert ok(client, '/me', headers, method='get')['role'] == role

def test_admin_chat_media_and_scoped_download(client):
    c = client
    admin_headers, customer, cu, designer, du, order, _ = setup_deal(c, 'adminmedia')
    image = upload(c, admin_headers, image=True)
    oid = order['id']
    with c.websocket_connect(f'/api/ws/orders/{oid}') as customer_ws, c.websocket_connect(f'/api/ws/orders/{oid}') as admin_ws:
        customer_ws.send_json({'token': customer['Authorization'].split()[1]})
        assert customer_ws.receive_json()['type'] == 'ready'
        admin_ws.send_json({'token': admin_headers['Authorization'].split()[1]})
        assert admin_ws.receive_json()['type'] == 'ready'
        admin_ws.send_json({'text': 'Сообщение администратора', 'attachments': [image]})
        received = customer_ws.receive_json()['message']
        assert received['sender_role'] == 'superadmin'
        assert received['text'] == 'Сообщение администратора'
    history = ok(c, f'/orders/{oid}/messages', customer, method='get')
    assert history[-1]['sender_role'] == 'superadmin'
    link = ok(c, image[4:] + '/link', customer)
    assert link['file_type'] == 'image/png'
    original = c.get(link['url'])
    assert original.status_code == 200 and original.content.startswith(b'\x89PNG')
    assert 'attachment' in original.headers['content-disposition']
    preview = c.get(link['url'] + '&preview=true')
    assert 'inline' in preview.headers['content-disposition'] and preview.content == original.content
    assert c.get(link['url'] + '&preview=true', headers={'Range': 'bytes=0-7'}).status_code == 206
    assert c.get(image).status_code == 401
    other = upload(c, admin_headers)
    ticket = link['url'].split('?token=')[1]
    assert c.get(other + '?token=' + ticket).status_code == 403
    assert c.get('/api/me', headers={'Authorization': 'Bearer ' + ticket}).status_code == 401

@pytest.mark.parametrize('slug,filename,mime,content', [
    ('youtube', 'preview.png', 'image/png', None),
    ('coding', 'main.py', 'text/x-python', b'print("hello")\n'),
    ('coding', 'index.js', 'application/javascript', b'console.log("hello");'),
    ('video-editing', 'clip.mp4', 'video/mp4', b'\x00\x00\x00\x18ftypisom' + b'\x00' * 20),
])
def test_delivery_category_formats(client, slug, filename, mime, content):
    c = client
    a, customer, cu, designer, du, _, payload = setup_deal(c, 'formats' + filename.replace('.', ''))
    category = next(x for x in c.get('/api/categories').json() if x['slug'] == slug)
    order = ok(c, '/orders', customer, {**payload, 'category_id': category['id']})
    response = ok(c, f'/orders/{order["id"]}/responses', designer, {'text': 'Ready'})
    ok(c, f'/orders/{order["id"]}/assign/{response["id"]}', customer)
    oid = order['id']
    wrong_name, wrong_data, wrong_type = ('wrong.pdf', b'%PDF-1.7 example', 'application/pdf')
    assert c.post('/api/upload', params={'order_id': oid}, headers=designer,
                  files={'file': (wrong_name, wrong_data, wrong_type)}).status_code == 400
    wrong = c.post('/api/upload', headers=designer, files={'file': (wrong_name, wrong_data, wrong_type)}).json()[0]['file_url']
    assert c.post(f'/api/orders/{oid}/submit', headers=designer, json={'files': [wrong]}).status_code == 400
    if content is None:
        buffer = io.BytesIO()
        Image.new('RGB', (8, 8), 'blue').save(buffer, 'PNG')
        content = buffer.getvalue()
    uploaded = c.post('/api/upload', params={'order_id': oid}, headers=designer, files={'file': (filename, content, mime)})
    assert uploaded.status_code == 201, uploaded.text
    url = uploaded.json()[0]['file_url']
    ok(c, f'/orders/{oid}/submit', designer, {'files': [url]})
    assert Path(url).suffix in ok(c, f'/orders/{oid}', customer, method='get')['allowed_extensions']
    link = ok(c, url[4:] + '/link', customer)
    downloaded = c.get(link['url'] + '&preview=true')
    assert downloaded.content == content
    if slug == 'coding':
        assert 'attachment' in downloaded.headers['content-disposition']
        assert downloaded.headers['content-type'].startswith('text/plain')

def test_production_spa_and_api_not_found(client):
    from backend.main import DIST
    if not (DIST / 'index.html').exists():
        pytest.skip('Frontend build is checked in its own CI job')
    assert client.get('/orders/example').status_code==200
    assert 'text/html' in client.get('/').headers['content-type']
    assert client.get('/api/no-such-endpoint').status_code==404

def test_cloud_upload_survives_local_cleanup_and_keeps_permissions(client, monkeypatch):
    import httpx
    import backend.main as main
    from backend.storage import SupabaseStorage
    objects = {}
    def handler(request):
        path = request.url.path
        if request.method == 'POST':
            objects[path.split('/')[-1]] = request.content
            return httpx.Response(200, json={'Key': path})
        if request.method == 'DELETE':
            import json
            for name in json.loads(request.content)['prefixes']:
                objects.pop(name, None)
            return httpx.Response(200, json=[])
        if request.method == 'GET':
            name = path.split('/')[-1]
            return httpx.Response(200, content=objects[name]) if name in objects else httpx.Response(404)
        return httpx.Response(400)
    monkeypatch.setattr(main, 'file_storage', SupabaseStorage('https://test.supabase.co', 'test-key', transport=httpx.MockTransport(handler)))
    owner, owner_data = auth(client, 'cloudfiles@example.com')
    outsider, outsider_data = auth(client, 'cloudoutsider@example.com')
    url = upload(client, owner)
    name = url.rsplit('/', 1)[1]
    assert name in objects and not (main.UPLOADS / name).exists()
    assert client.get(url).status_code == 401
    assert client.get(url, params={'token': outsider_data['access_token']}).status_code == 403
    response = client.get(url, params={'token': owner_data['access_token']})
    assert response.status_code == 200 and response.content == b'Final design deliverable'
    assert 'attachment' in response.headers['content-disposition']
    before = set(objects)
    failed = client.post('/api/upload', headers=owner, files=[
        ('files', ('first.txt', b'Valid file', 'text/plain')),
        ('files', ('broken.png', b'Not an image', 'image/png'))])
    assert failed.status_code == 400 and set(objects) == before

def test_notification_matching_consent_and_broadcasts(client, monkeypatch):
    from sqlalchemy import select
    from backend.models import Notification
    c = client
    token = '123:NOTIFICATION_TEST'
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN', token)
    administrator = admin(c)
    people = []
    for uid, topic, campaigns in [(81000001, 'python', True), (81000002, 'frontend', False)]:
        account = c.post('/api/auth/telegram', json={'init_data': telegram_data(token, uid)}).json()
        headers = {'Authorization': 'Bearer ' + account['access_token']}
        approve_account(c, headers, account['user']['id'], administrator, designer=True)
        pref = {'topics': [topic], 'enabled': True, 'new_orders': True, 'events': True, 'campaigns': campaigns}
        ok(c, '/me/notifications', headers, pref, 'put')
        ok(c, '/me/moderation', headers)
        ok(c, f'/admin/accounts/{account["user"]["id"]}', administrator, {'approved': True})
        people.append((headers, account, pref))
    buyer, account = auth(c, 'notificationbuyer@example.com')
    approve_account(c, buyer, account['user']['id'], administrator)
    assert c.put('/api/me/notifications', headers=buyer, json={'enabled': True}).status_code == 400
    ok(c, '/admin/balance', administrator, {'user_id': account['user']['id'], 'amount': 1000, 'description': 'Test budget'})
    category = next(x for x in c.get('/api/categories').json() if x['slug'] == 'coding')
    order = ok(c, '/orders', buyer, {'title': 'Python service', 'description': 'Build a Python service', 'category_id': category['id'], 'specialization': 'python', 'budget': 100, 'deadline_hours': 24, 'revision_package': 'base'})
    async def matching():
        async with Session() as db:
            return [(n.user_id, n.kind) for n in (await db.scalars(select(Notification).where(Notification.path == f'/orders/{order["id"]}'))).all()]
    assert asyncio.run(matching()) == [(people[0][1]['user']['id'], 'order')]
    # Without a narrower specialization, notify all approved subscribers of the category.
    general = ok(c, '/orders', buyer, {'title':'General coding task','description':'A coding task without a narrower topic','category_id':category['id'],'budget':100,'deadline_hours':24,'revision_package':'base'})
    async def category_recipients():
        async with Session() as db:
            return set((await db.scalars(select(Notification.user_id).where(Notification.path == f'/orders/{general["id"]}', Notification.kind == 'order'))).all())
    assert asyncio.run(category_recipients()) == {person[1]['user']['id'] for person in people}
    assert c.put('/api/me/notifications', headers=people[0][0], json={'topics': ['unknown']}).status_code == 422
    assert c.post('/api/admin/broadcasts', headers=buyer, json={'text': 'Unauthorized'}).status_code == 403
    draft = ok(c, '/admin/broadcasts', administrator, {'text': 'Platform news', 'audience': 'designer', 'topic': 'python'})
    assert draft['recipients'] == 1 and draft['status'] == 'draft'
    ok(c, f'/admin/broadcasts/{draft["id"]}/send', administrator)
    ok(c, f'/admin/broadcasts/{draft["id"]}/send', administrator)
    rows = ok(c, '/admin/broadcasts', administrator, method='get')
    row = next(r for r in rows if r['id'] == draft['id'])
    assert row['counts'] == {'pending': 1}
    ok(c, f'/admin/broadcasts/{draft["id"]}/cancel', administrator)
    row = next(r for r in ok(c, '/admin/broadcasts', administrator, method='get') if r['id'] == draft['id'])
    assert row['counts'] == {'skipped': 1}
    # Important event is queued in the same committed transaction as the balance change.
    uid = people[0][1]['user']['id']
    ok(c, '/admin/balance', administrator, {'user_id': uid, 'amount': 12, 'description': 'Notification balance test'})
    async def event_exists():
        async with Session() as db:
            return bool(await db.scalar(select(Notification.id).where(Notification.user_id == uid, Notification.kind == 'event')))
    assert asyncio.run(event_exists())
    ok(c, '/me/notifications', people[0][0], {**people[0][2], 'enabled': False}, 'put')
    assert c.post('/api/me/notifications/test', headers=people[0][0]).status_code == 400

@pytest.mark.parametrize('code', [200, 429, 403, 500, 400])
def test_notification_worker_delivery_and_errors(client, monkeypatch, code):
    import httpx
    from sqlalchemy import select, update
    from backend.models import Notification, NotificationSettings
    from backend.notifications import deliver_one, enqueue
    token = '123:WORKER_TEST'
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN', token)
    account = client.post('/api/auth/telegram', json={'init_data': telegram_data(token, 82000000 + code)}).json()
    uid = account['user']['id']
    headers = {'Authorization': 'Bearer ' + account['access_token']}
    ok(client, '/me/notifications', headers, {'enabled': True, 'events': True}, 'put')
    calls = []
    def handler(request):
        import json
        calls.append(json.loads(request.content))
        return httpx.Response(code, json={'ok': code == 200, 'error_code': code, 'parameters': {'retry_after': 7}})
    async def run():
        async with Session() as db:
            await db.execute(update(Notification).where(Notification.status.in_(['pending', 'sending'])).values(status='skipped'))
            await enqueue(db, uid, 'Delivery test', '/profile', key=f'worker:{code}')
            await db.commit()
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as transport:
            result = await deliver_one(transport, token, 'https://desgo.example')
        async with Session() as db:
            item = await db.scalar(select(Notification).where(Notification.user_id == uid))
            pref = await db.get(NotificationSettings, uid)
            assert item.attempts == 1
            assert item.status == ('sent' if code == 200 else 'pending' if code in (429, 500) else 'failed')
            assert pref.blocked == (code == 403)
            if code == 429:
                assert result == 7 and item.available_at > now()
    asyncio.run(run())
    assert len(calls) == 1
    assert calls[0]['chat_id'] == str(82000000 + code)
    assert calls[0]['reply_markup']['inline_keyboard'][0][0]['web_app']['url'] == 'https://desgo.example/profile'

def test_notification_unsubscribe_before_delivery_and_rollback(client, monkeypatch):
    import httpx
    from sqlalchemy import select, update
    from backend.models import Notification, NotificationSettings
    from backend.notifications import deliver_one, enqueue
    token = '123:CONSENT_TEST'
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN', token)
    account = client.post('/api/auth/telegram', json={'init_data': telegram_data(token, 83000001)}).json()
    uid = account['user']['id']
    headers = {'Authorization': 'Bearer ' + account['access_token']}
    ok(client, '/me/notifications', headers, {'enabled': True}, 'put')
    def unexpected_request(request):
        raise AssertionError('Unsubscribed user must not receive a message')
    async def run():
        async with Session() as db:
            await db.execute(update(Notification).where(Notification.status.in_(['pending', 'sending'])).values(status='skipped'))
            await db.commit()
            await enqueue(db, uid, 'Rolled back event', key='rollback')
            await db.rollback()
            assert not await db.scalar(select(Notification.id).where(Notification.event_key == f'{uid}:rollback'))
            await enqueue(db, uid, 'Event queued before unsubscribe', key='consent')
            await db.commit()
            pref = await db.get(NotificationSettings, uid)
            pref.enabled = False
            await db.commit()
        async with httpx.AsyncClient(transport=httpx.MockTransport(unexpected_request)) as transport:
            await deliver_one(transport, token, 'https://desgo.example')
        async with Session() as db:
            item = await db.scalar(select(Notification).where(Notification.event_key == f'{uid}:consent'))
            assert item.status == 'skipped' and item.attempts == 0
    asyncio.run(run())

def test_referral_first_registration_signed_launch_and_no_rebinding(client, monkeypatch):
    from backend.models import Referral
    inviter, inv = auth(client, 'inviter-link@example.com')
    info = ok(client, '/me/referrals', inviter, method='get')
    code = info['link'].split('ref_')[1]
    token = '123:REFERRAL_TEST'
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN', token)
    result = client.post('/api/auth/telegram', json={'init_data': telegram_data(token, 84000001, start_param='ref_' + code)})
    assert result.status_code == 200, result.text
    uid = result.json()['user']['id']
    other, other_account = auth(client, 'inviter-other@example.com')
    other_code = ok(client, '/me/referrals', other, method='get')['link'].split('ref_')[1]
    assert client.post('/api/auth/telegram', json={'init_data': telegram_data(token, 84000001, start_param='ref_' + other_code)}).status_code == 200
    # Altering the launch parameter after signing must fail authentication.
    tampered = telegram_data(token, 84000002, start_param='ref_' + code).replace(code, other_code)
    assert client.post('/api/auth/telegram', json={'init_data': tampered}).status_code == 401
    async def verify():
        async with Session() as db:
            ref = await db.get(Referral, uid)
            assert ref.inviter_id == inv['user']['id'] and ref.activated_at is None
    asyncio.run(verify())
    assert ok(client, '/me/referrals', inviter, method='get')['invited'] == 1
    assert ok(client, '/me/referrals', other, method='get')['invited'] == 0

def test_referral_payout_real_accept_and_idempotency(client):
    from backend.models import Referral
    inviter, inv = auth(client, 'inviter-money@example.com')
    a, customer, cu, designer, du, order, payload = setup_deal(client, 'referral-money', budget=1000)
    async def attach():
        async with Session() as db:
            db.add(Referral(user_id=cu['user']['id'], inviter_id=inv['user']['id']))
            await db.commit()
    asyncio.run(attach())
    before_platform = Decimal(str(ok(client, '/me', a, method='get')['balance']))
    ok(client, f'/orders/{order["id"]}/submit', designer, {'files': [upload(client, designer)]})
    with ThreadPoolExecutor(max_workers=2) as pool:
        codes = list(pool.map(lambda _: client.post(f'/api/orders/{order["id"]}/accept', headers=customer).status_code, range(2)))
    assert sorted(codes) == [200, 400]
    info = ok(client, '/me/referrals', inviter, method='get')
    assert info['active'] == 1 and info['percent'] == 5 and Decimal(str(info['earned'])) == Decimal('7.50')
    assert len(info['history']) == 1
    assert Decimal(str(ok(client, '/me', inviter, method='get')['balance'])) == Decimal('7.50')
    assert Decimal(str(ok(client, '/me', designer, method='get')['balance'])) == Decimal('850')
    assert Decimal(str(ok(client, '/me', a, method='get')['balance'])) - before_platform == Decimal('142.50')
    second = ok(client, '/orders', customer, payload)
    response = ok(client, f'/orders/{second["id"]}/responses', designer, {'text':'Repeat purchase'})
    ok(client, f'/orders/{second["id"]}/assign/{response["id"]}', customer)
    ok(client, f'/orders/{second["id"]}/submit', designer, {'files':[upload(client, designer)]})
    ok(client, f'/orders/{second["id"]}/accept', customer)
    info = ok(client, '/me/referrals', inviter, method='get')
    assert info['active'] == 1 and Decimal(str(info['earned'])) == Decimal('15') and len(info['history']) == 2

@pytest.mark.parametrize('active_before,expected', [(0,5),(3,5),(4,10),(13,10),(14,15),(28,15),(29,20),(35,20)])
def test_referral_thresholds_and_double_reward(client, active_before, expected):
    from sqlalchemy import select
    from backend.models import User, Referral, ReferralReward, Order, Category
    from backend.growth import reward_referral
    async def run():
        async with Session() as db:
            owner = User(email=f'tier-owner-{active_before}@example.com', username='Owner', password_hash='unused', balance=0)
            buyer = User(email=f'tier-buyer-{active_before}@example.com', username='Buyer', password_hash='unused')
            db.add_all([owner, buyer]); await db.flush()
            for i in range(active_before):
                previous = User(email=f'tier-{active_before}-{i}@example.com', username='Prior buyer', password_hash='unused')
                db.add(previous); await db.flush()
                db.add(Referral(user_id=previous.id, inviter_id=owner.id, activated_at=now()))
            db.add(Referral(user_id=buyer.id, inviter_id=owner.id))
            category = await db.scalar(select(Category).limit(1))
            order = Order(customer_id=buyer.id, category_id=category.id,
                          title='Threshold', description='Threshold test', budget=1000, deadline_hours=24,
                          revision_package='base', revision_multiplier=1, final_price=1000)
            db.add(order); await db.flush()
            platform = await db.scalar(select(User).where(User.email == 'admin@desgo.ru'))
            before = Decimal(platform.balance)
            await reward_referral(db, order, Decimal('150'), platform)
            await db.flush()
            await reward_referral(db, order, Decimal('150'), platform)
            reward = await db.scalar(select(ReferralReward).where(ReferralReward.order_id == order.id))
            amount = Decimal('150') * expected / 100
            assert reward.percent == expected and reward.amount == amount
            assert owner.balance == amount and before - platform.balance == amount
            await db.rollback()
    asyncio.run(run())

@pytest.mark.parametrize('member_status,is_member,expected', [('member',False,True),('administrator',False,True),('creator',False,True),('restricted',True,True),('restricted',False,False),('left',False,False),('kicked',False,False)])
def test_channel_membership_verified_on_server(client, monkeypatch, member_status, is_member, expected):
    import httpx
    import backend.growth as growth
    token = '123:CHANNEL_TEST'
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN', token)
    monkeypatch.setenv('REQUIRED_CHANNEL', '@steelz_design')
    index = ['member','administrator','creator','restricted','left','kicked'].index(member_status)
    telegram_id = 85000000 + index * 2 + int(is_member)
    account = client.post('/api/auth/telegram', json={'init_data': telegram_data(token, telegram_id)}).json()
    headers = {'Authorization': 'Bearer ' + account['access_token']}
    calls = []
    def handler(request):
        import json
        body = json.loads(request.content); calls.append(body)
        assert body == {'chat_id': '@steelz_design', 'user_id': telegram_id}
        return httpx.Response(200, json={'ok': True, 'result': {'status': member_status, 'is_member': is_member}})
    original = httpx.AsyncClient
    monkeypatch.setattr(growth.httpx, 'AsyncClient', lambda **kwargs: original(transport=httpx.MockTransport(handler), **kwargs))
    status = ok(client, '/me/channel/check', headers)
    assert status['required'] and status['subscribed'] == expected
    assert ok(client, '/me/channel', headers, method='get')['subscribed'] == expected
    assert len(calls) == 1  # Cached checks do not call Telegram repeatedly.

def test_channel_failure_blocks_new_work_but_preserves_existing_deal(client, monkeypatch):
    import httpx
    import backend.growth as growth
    a, customer, cu, designer, du, order, payload = setup_deal(client, 'subscription')
    monkeypatch.setenv('REQUIRED_CHANNEL', '@steelz_design')
    assert client.post('/api/orders', headers=customer, json=payload).status_code == 403
    assert client.post(f'/api/orders/{order["id"]}/responses', headers=designer, json={'text':'Another response'}).status_code == 403
    assert client.get(f'/api/orders/{order["id"]}', headers=customer).status_code == 200
    ok(client, f'/orders/{order["id"]}/submit', designer, {'files': [upload(client, designer)]})
    ok(client, f'/orders/{order["id"]}/accept', customer)
    token = '123:CHANNEL_FAILURE'
    monkeypatch.setenv('TELEGRAM_BOT_TOKEN', token)
    account = client.post('/api/auth/telegram', json={'init_data': telegram_data(token, 86000001)}).json()
    headers = {'Authorization': 'Bearer ' + account['access_token']}
    original = httpx.AsyncClient
    monkeypatch.setattr(growth.httpx, 'AsyncClient', lambda **kwargs: original(transport=httpx.MockTransport(lambda request: httpx.Response(400, json={'ok':False})), **kwargs))
    failed = client.post('/api/me/channel/check', headers=headers)
    assert failed.status_code == 503 and token not in failed.text
    assert ok(client, '/me/channel/check', a)['subscribed']  # Admin is exempt.

@pytest.mark.parametrize('reason', ['refund', 'self_dealing', 'banned'])
def test_referral_no_bonus_for_ineligible_transactions(client, reason):
    from sqlalchemy import select
    from backend.main import settle
    from backend.models import User, Referral, ReferralReward, Order, Category
    async def run():
        async with Session() as db:
            inviter = User(email=f'excluded-inviter-{reason}@example.com', username='Inviter', password_hash='unused', balance=0, is_banned=reason == 'banned')
            buyer = User(email=f'excluded-buyer-{reason}@example.com', username='Buyer', password_hash='unused', balance=0)
            executor = User(email=f'excluded-executor-{reason}@example.com', username='Executor', password_hash='unused', balance=0)
            db.add_all([inviter, buyer, executor]); await db.flush()
            referral = Referral(user_id=buyer.id, inviter_id=inviter.id)
            db.add(referral)
            category = await db.scalar(select(Category).limit(1))
            order = Order(customer_id=buyer.id, assigned_designer_id=inviter.id if reason == 'self_dealing' else executor.id,
                          category_id=category.id, title='Excluded', description='Excluded referral', budget=100,
                          deadline_hours=24, revision_package='base', revision_multiplier=1, final_price=100)
            db.add(order); await db.flush()
            await settle(db, order, refund=reason == 'refund')
            await db.flush()
            assert not await db.scalar(select(ReferralReward.id).where(ReferralReward.order_id == order.id))
            assert referral.activated_at is None
            assert inviter.balance == (Decimal('85') if reason == 'self_dealing' else 0)
            await db.rollback()
    asyncio.run(run())

def test_admin_all_orders_and_manual_acceptance(client):
    a, customer, cu, designer, du, order, _ = setup_deal(client, 'admin-accept', budget=1000)
    oid = order['id']
    path = f'/api/orders/{oid}/admin-accept'
    reason = {'text':'Customer is absent; files match the agreed specification.'}
    assert client.post(path, headers=customer, json=reason).status_code == 403
    assert client.post(path, headers=designer, json=reason).status_code == 403
    assert client.post(path, headers=a, json=reason).status_code == 400
    assert client.get('/api/orders?all_orders=true', headers=customer).status_code == 403
    assert oid not in {x['id'] for x in ok(client, '/orders', a, method='get')}
    rows = ok(client, '/orders?all_orders=true&status=in_progress&q=Test%20design', a, method='get')
    assert oid in {x['id'] for x in rows}
    first = ok(client, '/orders?all_orders=true&limit=1', a, method='get')
    second = ok(client, '/orders?all_orders=true&limit=1&offset=1', a, method='get')
    assert len(first) == len(second) == 1 and first[0]['id'] != second[0]['id']
    ok(client, f'/orders/{oid}/submit', designer, {'files':[upload(client, designer)]})
    assert client.post(path, headers=a, json={'text':'short'}).status_code == 400
    with ThreadPoolExecutor(max_workers=2) as pool:
        codes = list(pool.map(lambda _: client.post(path, headers=a, json=reason).status_code, range(2)))
    assert sorted(codes) == [200,400]
    assert ok(client, f'/orders/{oid}', a, method='get')['status'] == 'completed'
    assert Decimal(str(ok(client, '/me', designer, method='get')['balance'])) == Decimal('850')
    from sqlalchemy import select
    from backend.models import Message, Transaction
    async def audit():
        async with Session() as db:
            messages = (await db.scalars(select(Message).where(Message.order_id == oid))).all()
            assert len(messages) == 1 and reason['text'] in messages[0].text
            assert messages[0].sender_id != cu['user']['id']
            payouts = (await db.scalars(select(Transaction).where(Transaction.related_order_id == oid, Transaction.type == 'payout'))).all()
            assert len(payouts) == 1
    asyncio.run(audit())

@pytest.mark.parametrize('state', ['open','in_progress','revision','disputed','completed','refunded'])
def test_admin_accept_rejects_other_states(client, state):
    from backend.models import Order
    a, customer, cu, designer, du, order, _ = setup_deal(client, 'admin-state-' + state)
    async def change():
        async with Session() as db:
            row = await db.get(Order, order['id']); row.status = state
            await db.commit()
    asyncio.run(change())
    response = client.post(f'/api/orders/{order["id"]}/admin-accept', headers=a, json={'text':'Administrator reviewed the specification'})
    assert response.status_code == 400
    assert Decimal(str(ok(client, '/me', designer, method='get')['balance'])) == 0

def test_unique_nicknames_register_edit_and_concurrent_claim(client):
    first, account = auth(client, 'unique-nickname@example.com')
    for index, name in enumerate(['UNIQUE-NICKNAME', '  unique-nickname  ', 'ｕｎｉｑｕｅ-ｎｉｃｋｎａｍｅ']):
        response = client.post('/api/auth/register', json={'email':f'nick-collision-{index}@example.com','password':'password123','username':name})
        assert response.status_code == 409
    second, other = auth(client, 'nickname-other@example.com')
    response = client.patch('/api/me', headers=second, json={'username':'UNIQUE-NICKNAME'})
    assert response.status_code == 409
    assert ok(client, '/me', second, method='get')['username'] == 'nickname-other'
    def register(index):
        return client.post('/api/auth/register', json={'email':f'race-nickname-{index}@example.com','password':'password123','username':'Only one nickname'}).status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(register, range(2))) == [201,409]

def test_legacy_nicknames_migration_is_unique_and_idempotent(client):
    from sqlalchemy import select
    from backend.models import User, Nickname
    from backend.nicknames import migrate, key
    async def run():
        async with Session() as db:
            old = User(email='old-nick@example.com',username='Legacy Name',password_hash='unused',created_at=now()-timedelta(days=2))
            newer = User(email='newer-nick@example.com',username=' legacy  NAME ',password_hash='unused')
            db.add_all([old,newer]); await db.flush()
            await migrate(db)
            assert old.username == 'Legacy Name' and key(old.username) != key(newer.username)
            renamed = newer.username
            await migrate(db)
            assert newer.username == renamed
            rows = (await db.scalars(select(Nickname))).all()
            assert len({row.normalized for row in rows}) == len(rows)
            await db.rollback()
    asyncio.run(run())

def test_specializations_are_single_source_and_changes_require_moderation(client):
    administrator = admin(client)
    headers, account = auth(client, 'single-specializations@example.com')
    uid = account['user']['id']
    approve_account(client, headers, uid, administrator, designer=True)
    before = ok(client, '/me/notifications', headers, method='get')
    assert before['topics'] == ['web-design']
    edited = ok(client, '/me/designer', headers, {'display_name':'Another display name','bio':'Professional developer','skills':['Arbitrary free text']}, 'put')
    assert edited['display_name'] == ok(client, '/me', headers, method='get')['username']
    from backend.specializations import TOPIC_MAP
    assert edited['skills'] == [TOPIC_MAP['web-design']['name']]
    ok(client, '/me/notifications', headers, {'topics':['python','frontend']}, 'put')
    profile = client.get(f'/api/designers/{uid}').json()
    assert profile['profile']['skills'] == profile['specializations'] == [TOPIC_MAP[t]['name'] for t in ['python','frontend']]
    assert ok(client, '/me', headers, method='get')['moderation_status'] == 'draft'
    ok(client, '/me/moderation', headers)
    ok(client, f'/admin/accounts/{uid}', administrator, {'approved':True})
    ok(client, '/me/notifications', headers, {'topics':['python','frontend'],'events':False}, 'put')
    assert ok(client, '/me', headers, method='get')['moderation_status'] == 'approved'
    ok(client, '/me/notifications', headers, {'topics':[]}, 'put')
    assert client.post('/api/me/moderation', headers=headers).status_code == 400
