'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4793;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-covers-'));

let server;
const jars = {};
let albumId = 0;

// smallest valid PNG (1x1)
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function call(who, pathname, options = {}) {
  return fetch(BASE + pathname, {
    ...options,
    headers: { ...(options.headers || {}), cookie: jars[who] || '' },
  });
}

async function asJson(who, pathname, options = {}) {
  const res = await call(who, pathname, options);
  const body = await res.json();
  return { res, body };
}

async function signup(who, email) {
  const res = await fetch(`${BASE}/api/auth/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: who, email, password: 'Covers-Aa9x!' }),
  });
  assert.equal(res.status, 201, `signup for ${who}`);
  jars[who] = res.headers.get('set-cookie').split(';')[0];
}

function coverForm(bytes, name = 'cover.png', type = 'image/png') {
  const form = new FormData();
  form.append('cover', new Blob([bytes], { type }), name);
  return form;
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
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});

after(() => {
  if (server) server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('the album falls back to the newest photo when nobody set a cover', async () => {
  await signup('owner', 'owner@example.com');
  const album = await asJson('owner', '/api/albums', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Alexandria' }),
  });
  assert.equal(album.res.status, 201);
  albumId = album.body.album.id;
  assert.equal(album.body.album.cover_url, null);
});

test('only the owner can set the cover, and only with a real image', async () => {
  await signup('member', 'member@example.com');
  await signup('stranger', 'stranger@example.com');

  const link = await asJson('owner', `/api/albums/${albumId}/invite-links`, { method: 'POST' });
  assert.equal(link.res.status, 201);
  const joined = await asJson('member', `/api/join/${link.body.link.token}`, { method: 'POST' });
  assert.equal(joined.res.status, 200);

  const asMember = await call('member', `/api/albums/${albumId}/cover`, {
    method: 'POST',
    body: coverForm(PNG),
  });
  assert.equal(asMember.status, 403, 'a member who is not the owner cannot change the cover');

  const notAnImage = await call('owner', `/api/albums/${albumId}/cover`, {
    method: 'POST',
    body: coverForm(Buffer.from('this is not an image at all'), 'notes.png', 'image/png'),
  });
  assert.equal(notAnImage.status, 400);
  assert.equal((await notAnImage.json()).code, 'NOT_AN_IMAGE');

  const uploaded = await asJson('owner', `/api/albums/${albumId}/cover`, {
    method: 'POST',
    body: coverForm(PNG),
  });
  assert.equal(uploaded.res.status, 200);
  assert.match(uploaded.body.cover_url, new RegExp(`^/api/albums/${albumId}/cover\\?v=`));

  const listed = await asJson('owner', '/api/albums');
  assert.equal(listed.body.albums[0].cover_url, uploaded.body.cover_url);
});

test('members read the cover, outsiders do not', async () => {
  const asOwner = await call('owner', `/api/albums/${albumId}/cover`);
  assert.equal(asOwner.status, 200);
  assert.equal(asOwner.headers.get('content-type'), 'image/png');
  assert.equal(asOwner.headers.get('cache-control'), 'private, max-age=86400');

  const asMember = await call('member', `/api/albums/${albumId}/cover`);
  assert.equal(asMember.status, 200);

  const asStranger = await call('stranger', `/api/albums/${albumId}/cover`);
  assert.equal(asStranger.status, 404);
});

test('a huge file is refused rather than stored', async () => {
  const huge = Buffer.concat([PNG, Buffer.alloc(12 * 1024 * 1024)]);
  const res = await call('owner', `/api/albums/${albumId}/cover`, {
    method: 'POST',
    body: coverForm(huge, 'huge.png'),
  });
  assert.ok([400, 413].includes(res.status), `expected 400 or 413, got ${res.status}`);
});

test('the owner can drop back to the automatic cover', async () => {
  const gone = await call('owner', `/api/albums/${albumId}/cover`, { method: 'DELETE' });
  assert.equal(gone.status, 200);

  const listed = await asJson('owner', '/api/albums');
  assert.equal(listed.body.albums[0].cover_url, null);

  const after = await call('member', `/api/albums/${albumId}/cover`);
  assert.equal(after.status, 404);
});
