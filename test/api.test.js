'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4789;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-test-'));

let server;
let cookie = '';

// smallest valid PNG (1x1)
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function api(pathname, options = {}) {
  return fetch(BASE + pathname, {
    ...options,
    headers: { ...(options.headers || {}), cookie },
  });
}

async function json(pathname, options = {}) {
  const res = await api(pathname, options);
  const body = await res.json();
  return { res, body };
}

before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
    stdio: 'ignore',
  });

  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // server not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});

after(() => {
  if (server) server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('signup rejects a weak password', async () => {
  const { res } = await json('/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Youssef', email: 'y@example.com', password: 'short' }),
  });
  assert.equal(res.status, 400);
});

test('signup, album, invite, upload, gallery', async () => {
  const signup = await json('/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Youssef', email: 'y@example.com', password: 'hunter2hunter2' }),
  });
  assert.equal(signup.res.status, 201);
  cookie = signup.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  assert.ok(cookie.includes('moments_sid'));

  const created = await json('/api/albums', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'دفعة 2026', description: 'صور الترم' }),
  });
  assert.equal(created.res.status, 201);
  const albumId = created.body.album.id;

  // invite someone who has no account yet
  const invited = await json(`/api/albums/${albumId}/invite`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'friend@example.com' }),
  });
  assert.equal(invited.body.status, 'invited');

  // upload a photo
  const form = new FormData();
  form.append('photos', new Blob([PNG], { type: 'image/png' }), 'test.png');
  form.append('caption', 'أول صورة');
  const upload = await json(`/api/albums/${albumId}/photos`, { method: 'POST', body: form });
  assert.equal(upload.res.status, 201);
  assert.equal(upload.body.photos.length, 1);

  // gallery shows who added what
  const album = await json(`/api/albums/${albumId}`);
  assert.equal(album.body.photos.length, 1);
  assert.equal(album.body.photos[0].uploader_name, 'Youssef');
  assert.equal(album.body.photos[0].caption, 'أول صورة');
  assert.equal(album.body.members.length, 1);

  // the image itself is served
  const image = await api(album.body.photos[0].url);
  assert.equal(image.status, 200);

  // the invited email gets the album automatically when it signs up
  const friendCookie = (await json('/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Mariam', email: 'friend@example.com', password: 'another-pass-1' }),
  })).res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const asFriend = await fetch(`${BASE}/api/albums`, { headers: { cookie: friendCookie } });
  const friendAlbums = await asFriend.json();
  assert.equal(friendAlbums.albums.length, 1);
  assert.equal(friendAlbums.albums[0].name, 'دفعة 2026');
});

test('logged-out requests are rejected', async () => {
  const res = await fetch(`${BASE}/api/albums`);
  assert.equal(res.status, 401);
});

test('login with the wrong password fails', async () => {
  const { res } = await json('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'y@example.com', password: 'wrong-password' }),
  });
  assert.equal(res.status, 401);
});
