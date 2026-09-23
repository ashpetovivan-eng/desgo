"""Private Supabase Storage, with API-side ownership checks retained in main.py."""
import asyncio
import logging
import os
from pathlib import Path
from urllib.parse import quote, urlsplit
import httpx
from fastapi import HTTPException
from fastapi.responses import StreamingResponse

logger = logging.getLogger(__name__)


class SupabaseStorage:
    def __init__(self, url, key, bucket='desgo-files', transport=None):
        parsed = urlsplit(url)
        if parsed.scheme != 'https' or not parsed.netloc or parsed.username or parsed.path not in ('', '/'):
            raise RuntimeError('SUPABASE_URL must be an HTTPS project origin')
        self.base = url.rstrip('/') + '/storage/v1'
        self.bucket = quote(bucket, safe='')
        self.headers = {'apikey': key, 'Authorization': f'Bearer {key}'}
        self.transport = transport

    def client(self):
        return httpx.AsyncClient(headers=self.headers, timeout=120, transport=self.transport)

    async def request(self, method, path, **kwargs):
        try:
            async with self.client() as client:
                response = await client.request(method, self.base + path, **kwargs)
            if response.is_error:
                raise HTTPException(503, 'Хранилище файлов недоступно. Повторите позже.')
            return response
        except httpx.RequestError:
            raise HTTPException(503, 'Нет связи с хранилищем файлов. Повторите позже.')

    async def ensure_bucket(self):
        async with self.client() as client:
            response = await client.get(f'{self.base}/bucket/{self.bucket}')
            # Supabase Storage may encode NotFound as HTTP 400 and JSON statusCode 404.
            not_found = response.status_code == 404
            if response.status_code == 400:
                try:
                    not_found = str(response.json().get('statusCode')) == '404'
                except ValueError:
                    pass
            if not_found:
                response = await client.post(f'{self.base}/bucket', json={
                    'id': self.bucket, 'name': self.bucket, 'public': False,
                    'file_size_limit': 50 * 1024 * 1024})
                if response.is_error:
                    raise RuntimeError('Cannot create private Supabase bucket; check server key and storage quota')
                response = await client.get(f'{self.base}/bucket/{self.bucket}')
            if response.is_error:
                raise RuntimeError('Cannot access Supabase bucket; check SUPABASE_URL and server key')
            if response.json().get('public') is not False:
                raise RuntimeError('Supabase bucket must be PRIVATE; public storage would expose order files')

    async def put(self, name: str, path: Path, mime: str):
        async def chunks():
            with path.open('rb') as source:
                while data := await asyncio.to_thread(source.read, 1024 * 1024):
                    yield data
        await self.request('POST', f'/object/{self.bucket}/{quote(name, safe="")}',
                           content=chunks(), headers={'Content-Type': mime,
                           'Content-Length': str(path.stat().st_size), 'x-upsert': 'false'})

    async def remove(self, name):
        await self.request('DELETE', f'/object/{self.bucket}', json={'prefixes': [name]})

    async def response(self, name, mime, original_name, public, byte_range=None):
        client = self.client()
        try:
            request = client.build_request('GET', f'{self.base}/object/{self.bucket}/{quote(name, safe="")}', headers={'Range': byte_range} if byte_range else {})
            response = await client.send(request, stream=True)
        except httpx.RequestError:
            await client.aclose()
            raise HTTPException(503, 'Нет связи с хранилищем файлов')
        if response.is_error:
            await response.aclose()
            await client.aclose()
            raise HTTPException(503, 'Файл временно недоступен в хранилище')

        async def body():
            try:
                async for chunk in response.aiter_bytes(1024 * 1024):
                    yield chunk
            finally:
                await response.aclose()
                await client.aclose()

        disposition = 'inline' if public and mime.startswith(('image/', 'video/')) else 'attachment'
        range_headers = {key: response.headers[key] for key in ('content-range', 'accept-ranges', 'content-length') if key in response.headers}
        return StreamingResponse(body(), status_code=response.status_code, media_type=mime, headers={**range_headers,
            'Content-Disposition': f"{disposition}; filename*=UTF-8''{quote(original_name, safe='')}",
            'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store'})


def configured_storage():
    backend = os.getenv('STORAGE_BACKEND', 'local')
    if backend == 'local':
        return None
    if backend != 'supabase':
        raise RuntimeError('STORAGE_BACKEND must be local or supabase')
    url, key = os.getenv('SUPABASE_URL'), os.getenv('SUPABASE_SERVICE_ROLE_KEY')
    if not url or not key:
        raise RuntimeError('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required')
    return SupabaseStorage(url, key, os.getenv('SUPABASE_STORAGE_BUCKET', 'desgo-files'))
