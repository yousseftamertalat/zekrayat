'use strict';

/* The premium frame is a flag on the account row. It has to reach the client
   on every route a person's photo travels: their own account, the member rows
   of an album, and the name under a photo they uploaded. */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4797;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-premium-'));
const PASSWORD = 'Premium#2026';
const jars = {};
// smallest valid PNG (1x1)
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
let server;

async function waitForServer() {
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
}

function call(pathname, { method = 'GET', body, who, ip = '10.40.0.1' } = {}) {
  return fetch(BASE + pathname, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(who && jars[who] ? { cookie: jars[who] } : {}),
      'x-forwarded-for': ip,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function signup(who, email, ip) {
  const res = await call('/api/auth/signup', { method: 'POST', body: { name: who, email, password: PASSWORD }, ip });
  const setCookie = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  jars[who] = setCookie.map((c) => c.split(';')[0]).join('; ');
  return res;
}

before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
    stdio: 'ignore',
  });
  await waitForServer();
  await signup('Owner', 'owner@example.com', '10.40.0.1');
  await signup('Friend', 'friend@example.com', '10.40.0.2');
});

after(() => {
  if (server) server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('the flag reaches the account, the member rows and the uploader line', async () => {
  const album = await (await call('/api/albums', { method: 'POST', body: { name: 'Trip' }, who: 'Owner' })).json();
  const albumId = album.album.id;

  // nobody is premium until the row says so
  const plainMe = await (await call('/api/me', { who: 'Owner' })).json();
  assert.equal(plainMe.user.premium, false);

  const { createClient } = require('@libsql/client');
  const client = createClient({ url: 'file:' + path.join(dataDir, 'moments.db') });
  await client.execute({ sql: 'UPDATE users SET premium = 1 WHERE email = ?', args: ['owner@example.com'] });
  client.close();

  const me = await (await call('/api/me', { who: 'Owner' })).json();
  assert.equal(me.user.premium, true, 'the account carries it');

  // a link so the friend becomes a member, then the owner's rows carry the flag
  const link = await (await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', body: {}, who: 'Owner' })).json();
  const joined = await call(`/api/join/${link.link.token}`, { method: 'POST', body: {}, who: 'Friend' });
  assert.equal(joined.status, 200);

  const view = await (await call(`/api/albums/${albumId}`, { who: 'Owner' })).json();
  const owner = view.members.find((m) => m.name === 'Owner');
  const friend = view.members.find((m) => m.name === 'Friend');
  assert.equal(owner.premium, true);
  assert.equal(friend.premium, false, 'the flag does not leak to anyone else');

  // and the line under a photo the owner uploaded
  const form = new FormData();
  form.append('photos', new Blob([PNG], { type: 'image/png' }), 'one.png');
  const up = await fetch(`${BASE}/api/albums/${albumId}/photos`, { method: 'POST', headers: { cookie: jars.Owner }, body: form });
  assert.equal(up.status, 201);
  const after = await (await call(`/api/albums/${albumId}`, { who: 'Owner' })).json();
  assert.equal(after.photos[0].uploader_premium, true);
});
