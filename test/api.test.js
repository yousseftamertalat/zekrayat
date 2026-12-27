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

  // an invitation is a link now, not an address
  const madeLink = await json(`/api/albums/${albumId}/invite-links`, { method: 'POST' });
  assert.equal(madeLink.res.status, 201);
  const inviteToken = madeLink.body.link.token;
  assert.equal(madeLink.body.remaining, 4);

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

  // an invited person is NOT dropped in: they get a pending invitation instead
  const friendSignup = await json('/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Mariam', email: 'friend@example.com', password: 'another-pass-1' }),
  });
  const friendCookie = friendSignup.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const asFriend = () => fetch(`${BASE}/api/albums`, { headers: { cookie: friendCookie } }).then((r) => r.json());
  const friendInvites = () => fetch(`${BASE}/api/invites`, { headers: { cookie: friendCookie } }).then((r) => r.json());

  assert.equal((await asFriend()).albums.length, 0, 'signing up does not join anything on its own');
  assert.equal((await friendInvites()).invites.length, 0, 'an address alone is not an invitation');

  // the link is what gets them in, once
  const preview = await fetch(`${BASE}/api/join/${inviteToken}`).then((r) => r.json());
  assert.equal(preview.album_name, 'دفعة 2026');
  const accept = await fetch(`${BASE}/api/join/${inviteToken}`, { method: 'POST', headers: { cookie: friendCookie } });
  assert.equal(accept.status, 200);
  const afterAccept = await asFriend();
  assert.equal(afterAccept.albums.length, 1);
  assert.equal(afterAccept.albums[0].name, 'دفعة 2026');

  // the same person pressing the same link again is the same join, not a dead
  // link: the mail app often opens it before they do
  const secondTry = await fetch(`${BASE}/api/join/${inviteToken}`, { method: 'POST', headers: { cookie: friendCookie } });
  assert.equal(secondTry.status, 200, 'the person who used the link can open it again');
  assert.equal((await secondTry.json()).already, true);

  // declining leaves them out, and a declined invite never becomes a membership
  const second = await json('/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Omar', email: 'omar@example.com', password: 'another-pass-2' }),
  });
  const omarCookie = second.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const omarAlbumsBefore = await fetch(`${BASE}/api/albums`, { headers: { cookie: omarCookie } }).then((r) => r.json());
  assert.equal(omarAlbumsBefore.albums.length, 0);

  // a link that is revoked before it is opened gets nobody in
  const omarLink = await json(`/api/albums/${albumId}/invite-links`, { method: 'POST' });
  await json(`/api/albums/${albumId}/invite-links/${omarLink.body.link.token}`, { method: 'DELETE' });
  const omarTry = await fetch(`${BASE}/api/join/${omarLink.body.link.token}`, { method: 'POST', headers: { cookie: omarCookie } });
  assert.equal(omarTry.status, 410);
  const omarAlbumsAfter = await fetch(`${BASE}/api/albums`, { headers: { cookie: omarCookie } }).then((r) => r.json());
  assert.equal(omarAlbumsAfter.albums.length, 0, 'a dead link leaves no membership');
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
