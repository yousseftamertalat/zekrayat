'use strict';

/* Invitations are links now: a member mints one, hands it over, and the token
   is the whole authority. These are the four ways a link must stop working,
   plus the quota and the door that stays shut to non-members. */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4795;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-invite-'));
const PASSWORD = 'Invites#2026';

let server;
const jars = {};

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

function call(pathname, { method = 'GET', body, who, ip = '10.30.0.1' } = {}) {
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

async function newAlbum(who, name) {
  const res = await call('/api/albums', { method: 'POST', body: { name }, who });
  return (await res.json()).album.id;
}

before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
    stdio: 'ignore',
  });
  await waitForServer();
  await signup('Owner', 'owner@example.com', '10.31.0.1');
  await signup('Friend', 'friend@example.com', '10.31.0.2');
  await signup('Second', 'second@example.com', '10.31.0.3');
  await signup('Boosted', 'boosted@example.com', '10.31.0.4');
});

after(() => {
  if (server) server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('the cap holds for a normal account and lifts for a flagged one', async () => {
  // a normal account: five live links, the sixth refused with a clear code
  const capped = await newAlbum('Second', 'Capped');
  for (let i = 0; i < 5; i += 1) {
    const made = await call(`/api/albums/${capped}/invite-links`, { method: 'POST', who: 'Second' });
    assert.equal(made.status, 201);
  }
  const over = await call(`/api/albums/${capped}/invite-links`, { method: 'POST', who: 'Second' });
  assert.equal(over.status, 429);
  const refused = await over.json();
  assert.equal(refused.code, 'INVITE_QUOTA');
  assert.equal(refused.remaining, 0);

  const before = await (await call(`/api/albums/${capped}/invite-links`, { who: 'Second' })).json();
  assert.equal(before.quota, 5);
  assert.equal(before.remaining, 0);
  assert.equal(before.unlimited, false);

  // the flag lives on the account row, so granting it is a data change
  const { createClient } = require('@libsql/client');
  const client = createClient({ url: 'file:' + path.join(dataDir, 'moments.db') });
  await client.execute({ sql: 'UPDATE users SET unlimited_invites = 1 WHERE email = ?', args: ['boosted@example.com'] });
  client.close();

  const albumId = await newAlbum('Boosted', 'Unlimited');
  for (let i = 0; i < 8; i += 1) {
    const made = await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Boosted' });
    assert.equal(made.status, 201, 'a flagged account is never refused');
    const body = await made.json();
    assert.equal(body.unlimited, true);
    assert.equal(body.quota, null, 'no number the server does not enforce');
    assert.equal(body.remaining, null);
  }

  const after = await (await call(`/api/albums/${albumId}/invite-links`, { who: 'Boosted' })).json();
  assert.equal(after.unlimited, true);
  assert.equal(after.quota, null);
  assert.equal(after.remaining, null);
  assert.equal(after.links.length, 8, 'every link it made is still listed');

  // and the cap still holds for the account that was not flagged
  const stillCapped = await call(`/api/albums/${capped}/invite-links`, { method: 'POST', who: 'Second' });
  assert.equal(stillCapped.status, 429);
});

test('a link lets one person in, and the album appears for them', async () => {
  const albumId = await newAlbum('Owner', 'Trip');
  const made = await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Owner' });
  assert.equal(made.status, 201);
  const { link, remaining, quota } = await made.json();
  assert.match(link.url, /\/join\/[A-Za-z0-9_-]{20,}$/);
  assert.equal(quota, 5);
  assert.equal(remaining, 4);

  // the token alone shows what is behind it, even before signing in
  const preview = await call(`/api/join/${link.token}`);
  assert.equal(preview.status, 200);
  const shown = await preview.json();
  assert.equal(shown.valid, true);
  assert.equal(shown.album_name, 'Trip');
  assert.equal(shown.owner_name, 'Owner');

  const joined = await call(`/api/join/${link.token}`, { method: 'POST', who: 'Friend' });
  assert.equal(joined.status, 200);
  assert.equal((await joined.json()).album_id, albumId);

  const albums = await (await call('/api/albums', { who: 'Friend' })).json();
  assert.ok(albums.albums.some((a) => a.id === albumId), 'the album should be in their list');
});

test('the same link cannot be used twice', async () => {
  const albumId = await newAlbum('Owner', 'Twice');
  const { link } = await (await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Owner' })).json();

  assert.equal((await call(`/api/join/${link.token}`, { method: 'POST', who: 'Friend' })).status, 200);
  const again = await call(`/api/join/${link.token}`, { method: 'POST', who: 'Second' });
  assert.equal(again.status, 410);
  assert.equal((await again.json()).code, 'INVITE_USED');

  const preview = await call(`/api/join/${link.token}`);
  assert.equal(preview.status, 410);
});

test('the person who used a link can open it again', async () => {
  const albumId = await newAlbum('Owner', 'Again');
  const { link } = await (await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Owner' })).json();

  assert.equal((await call(`/api/join/${link.token}`, { method: 'POST', who: 'Friend' })).status, 200);

  // The mail app opens the link, then the person does: both land on the album,
  // and neither reads as a dead invitation to the person who used it.
  const preview = await call(`/api/join/${link.token}`, { who: 'Friend' });
  assert.equal(preview.status, 200);
  const seen = await preview.json();
  assert.equal(seen.valid, true);
  assert.equal(seen.joined, true);

  const again = await call(`/api/join/${link.token}`, { method: 'POST', who: 'Friend' });
  assert.equal(again.status, 200);
  assert.equal((await again.json()).already, true);

  // Someone else holding the same link still gets the used-up answer.
  assert.equal((await call(`/api/join/${link.token}`, { method: 'POST', who: 'Second' })).status, 410);
});

test('a revoked link is dead immediately', async () => {
  const albumId = await newAlbum('Owner', 'Revoked');
  const { link } = await (await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Owner' })).json();

  const revoke = await call(`/api/albums/${albumId}/invite-links/${link.token}`, { method: 'DELETE', who: 'Owner' });
  assert.equal(revoke.status, 200);

  const attempt = await call(`/api/join/${link.token}`, { method: 'POST', who: 'Second' });
  assert.equal(attempt.status, 410);
  assert.equal((await attempt.json()).code, 'INVITE_REVOKED');
});

test('an expired link is dead even though it was never used', async () => {
  const albumId = await newAlbum('Owner', 'Expired');
  const token = crypto.randomBytes(24).toString('base64url');
  const { createClient } = require('@libsql/client');
  const client = createClient({ url: `file:${path.join(dataDir, 'moments.db')}` });
  await client.execute({
    sql: 'INSERT INTO invite_links (token, album_id, created_by, created_at, expires_at) VALUES (?, ?, 1, ?, ?)',
    args: [token, albumId, new Date(Date.now() - 9 * 24 * 3600 * 1000).toISOString(), new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString()],
  });
  client.close();

  const attempt = await call(`/api/join/${token}`, { method: 'POST', who: 'Second' });
  assert.equal(attempt.status, 410);
  assert.equal((await attempt.json()).code, 'INVITE_EXPIRED');
});

test('a member holds five live links and no more', async () => {
  const albumId = await newAlbum('Owner', 'Quota');
  const statuses = [];
  for (let i = 0; i < 6; i += 1) {
    statuses.push((await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Owner' })).status);
  }
  assert.deepEqual(statuses.slice(0, 5), [201, 201, 201, 201, 201]);
  assert.equal(statuses[5], 429);

  // revoking one frees a slot again
  const list = await (await call(`/api/albums/${albumId}/invite-links`, { who: 'Owner' })).json();
  assert.equal(list.remaining, 0);
  assert.equal(list.links.length, 5);
  await call(`/api/albums/${albumId}/invite-links/${list.links[0].token}`, { method: 'DELETE', who: 'Owner' });
  assert.equal((await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Owner' })).status, 201);
});

test('someone outside the album cannot mint a link into it', async () => {
  const albumId = await newAlbum('Owner', 'Private');
  const res = await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Second' });
  assert.equal(res.status, 404);
});

test('the owner can revoke a link someone else minted', async () => {
  const albumId = await newAlbum('Owner', 'Shared');
  const ownerLink = await (await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Owner' })).json();
  // Friend joins, then mints their own link
  await call(`/api/join/${ownerLink.link.token}`, { method: 'POST', who: 'Friend' });
  const memberLink = await (await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Friend' })).json();

  const res = await call(`/api/albums/${albumId}/invite-links/${memberLink.link.token}`, { method: 'DELETE', who: 'Owner' });
  assert.equal(res.status, 200);
  assert.equal((await call(`/api/join/${memberLink.link.token}`, { method: 'POST', who: 'Second' })).status, 410);
});
