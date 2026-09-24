import { expect, type APIRequestContext } from '@playwright/test';

export async function submitAccount(request: APIRequestContext, session: any, designer = false) {
  const base = 'http://127.0.0.1:8000/api';
  const headers = { Authorization: `Bearer ${session.access_token}` };
  const upload = await request.post(`${base}/upload`, { headers, multipart: { file: {
    name: 'avatar.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGNkYPjPgA0wYRUdtBIAy0MBD1YkjLoAAAAASUVORK5CYII=', 'base64'),
  } } });
  expect(upload.ok()).toBeTruthy();
  const avatar = (await upload.json())[0].file_url;
  expect((await request.patch(`${base}/me`, { headers, data: { username: session.user.username,
    first_name: 'Test', last_name: 'Account', avatar_url: avatar } })).ok()).toBeTruthy();
  if (designer) {
    expect((await request.post(`${base}/me/portfolio`, { headers, data: { files: [avatar] } })).ok()).toBeTruthy();
    expect((await request.put(`${base}/me/notifications`, { headers, data: {topics:['web-design']} })).ok()).toBeTruthy();
  }
  expect((await request.post(`${base}/me/moderation`, { headers })).ok()).toBeTruthy();
}
