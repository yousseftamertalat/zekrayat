'use strict';

/* The mark on an account is a tier: none, gold or diamond. Diamond is his
   alone - no endpoint writes it. Gold is his to hand out and take back, and
   the authority for that lives on the server, not in a hidden button. */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4797;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-tier-'));
const PASSWORD = 'Premium#2026';
const jars = {};
// smallest valid PNG (1x1)
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
let server;
let albumId;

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

function call(pathname, { method = 'GET', body, who, ip = '10.41.0.1' } = {}) {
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

async function setTier(email, tier) {
  const { createClient } = require('@libsql/client');
  const client = createClient({ url: 'file:' + path.join(dataDir, 'moments.db') });
  await client.execute({ sql: 'UPDATE users SET tier = ? WHERE email = ?', args: [tier, email] });
  client.close();
}

before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
    stdio: 'ignore',
  });
  await waitForServer();
  await signup('Owner', 'owner@example.com', '10.41.0.1');
  await signup('Friend', 'friend@example.com', '10.41.0.2');
  await signup('Other', 'other@example.com', '10.41.0.3');

  const album = await (await call('/api/albums', { method: 'POST', body: { name: 'Trip' }, who: 'Owner' })).json();
  albumId = album.album.id;
  const link = await (await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', body: {}, who: 'Owner' })).json();
  const joined = await call(`/api/join/${link.link.token}`, { method: 'POST', body: {}, who: 'Friend' });
  assert.equal(joined.status, 200);

  // his account carries the top tier; the only code that ever writes it is the
  // migration, which this stands in for
  await setTier('owner@example.com', 'diamond');
});

after(() => {
  if (server) server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const memberOf = async (who, name) => {
  const view = await (await call(`/api/albums/${albumId}`, { who })).json();
  return view.members.find((m) => m.name === name);
};

test('a new account starts with no mark', async () => {
  const me = await (await call('/api/me', { who: 'Other' })).json();
  assert.equal(me.user.tier, 'none');
});

test('the tier reaches the account, the member rows and the uploader line', async () => {
  const me = await (await call('/api/me', { who: 'Owner' })).json();
  assert.equal(me.user.tier, 'diamond', 'the account carries it');

  const owner = await memberOf('Owner', 'Owner');
  const friend = await memberOf('Owner', 'Friend');
  assert.equal(owner.tier, 'diamond');
  assert.equal(friend.tier, 'none', 'the tier does not leak to anyone else');

  const form = new FormData();
  form.append('photos', new Blob([PNG], { type: 'image/png' }), 'one.png');
  const up = await fetch(`${BASE}/api/albums/${albumId}/photos`, { method: 'POST', headers: { cookie: jars.Owner }, body: form });
  assert.equal(up.status, 201);
  const after = await (await call(`/api/albums/${albumId}`, { who: 'Owner' })).json();
  assert.equal(after.photos[0].uploader_tier, 'diamond');
});

test('he can give gold and take it back, and it persists', async () => {
  const friend = await memberOf('Owner', 'Friend');
  const given = await call(`/api/members/${friend.id}/tier`, { method: 'POST', body: { tier: 'gold' }, who: 'Owner' });
  assert.equal(given.status, 200);
  assert.equal((await given.json()).member.tier, 'gold');

  // the member sees it on their own account, not just in his view
  const asFriend = await (await call('/api/me', { who: 'Friend' })).json();
  assert.equal(asFriend.user.tier, 'gold');

  const taken = await call(`/api/members/${friend.id}/tier`, { method: 'POST', body: { tier: 'none' }, who: 'Owner' });
  assert.equal(taken.status, 200);
  const gone = await (await call('/api/me', { who: 'Friend' })).json();
  assert.equal(gone.user.tier, 'none');
});

test('nobody else can grant, even by calling the endpoint directly', async () => {
  const friend = await memberOf('Owner', 'Friend');
  const other = await memberOf('Owner', 'Other').catch(() => null);
  const target = other || friend;

  // an ordinary member, and a member who has been given gold: both refused
  const plain = await call(`/api/members/${target.id}/tier`, { method: 'POST', body: { tier: 'gold' }, who: 'Friend' });
  assert.equal(plain.status, 403);
  assert.equal((await plain.json()).code, 'NOT_YOURS_TO_GIVE');

  const friendRow = await memberOf('Owner', 'Friend');
  await call(`/api/members/${friendRow.id}/tier`, { method: 'POST', body: { tier: 'gold' }, who: 'Owner' });
  const goldCaller = await call(`/api/members/${target.id}/tier`, { method: 'POST', body: { tier: 'gold' }, who: 'Friend' });
  assert.equal(goldCaller.status, 403, 'gold is not a licence to grant gold');
  await call(`/api/members/${friendRow.id}/tier`, { method: 'POST', body: { tier: 'none' }, who: 'Owner' });
});

test('diamond cannot be granted, requested or taken by anyone', async () => {
  const friend = await memberOf('Owner', 'Friend');
  const asDiamond = await call(`/api/members/${friend.id}/tier`, { method: 'POST', body: { tier: 'diamond' }, who: 'Owner' });
  assert.equal(asDiamond.status, 400, 'not even he can hand out diamond');
  assert.equal((await asDiamond.json()).code, 'TIER_NOT_GRANTABLE');

  const me = await (await call('/api/me', { who: 'Owner' })).json();
  const onSelf = await call(`/api/members/${me.user.id}/tier`, { method: 'POST', body: { tier: 'none' }, who: 'Owner' });
  assert.equal(onSelf.status, 403);
  assert.equal((await onSelf.json()).code, 'CANNOT_CHANGE_SELF');

  const still = await (await call('/api/me', { who: 'Owner' })).json();
  assert.equal(still.user.tier, 'diamond');
});

test('gold only reaches people he shares an album with', async () => {
  const me = await (await call('/api/me', { who: 'Other' })).json();
  const res = await call(`/api/members/${me.user.id}/tier`, { method: 'POST', body: { tier: 'gold' }, who: 'Owner' });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'NOT_A_MEMBER');
});

test('a caller cannot write a tier that does not exist', async () => {
  const friend = await memberOf('Owner', 'Friend');
  const res = await call(`/api/members/${friend.id}/tier`, { method: 'POST', body: { tier: 'platinum' }, who: 'Owner' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'TIER_NOT_GRANTABLE');
});
