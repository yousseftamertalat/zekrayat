'use strict';

/* Confirming an address is the only gate, and it is a narrow one: an account
   that has not confirmed still signs in, still browses and still makes its own
   albums. What it cannot do is take somebody else's invitation. */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createClient } = require('@libsql/client');

const PORT = 4795;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-verify-'));
const PASSWORD = 'TestPass#2026';

let server;
let db;

function jar() {
  return { cookie: '' };
}
function call(who, pathname, options = {}) {
  return fetch(BASE + pathname, {
    ...options,
    redirect: 'manual',
    headers: { ...(options.headers || {}), cookie: who.cookie },
  });
}
async function json(who, pathname, options = {}) {
  const res = await call(who, pathname, options);
  const body = await res.json().catch(() => null);
  const set = res.headers.get('set-cookie');
  if (set) who.cookie = set.split(';')[0];
  return { res, body };
}
const post = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, EMAIL_VERIFICATION: 'on', MAIL_DRY_RUN: '1' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) break;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  db = createClient({ url: `file:${path.join(dataDir, 'moments.db')}` });
});

after(() => {
  if (server) server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('an unconfirmed account is not walled out of its own app', async () => {
  const owner = jar();
  const guest = jar();

  const a = await json(owner, '/api/auth/signup', post({ name: 'صاحب الألبوم', email: 'owner@example.com', password: PASSWORD }));
  assert.equal(a.res.status, 201);
  const album = await json(owner, '/api/albums', post({ name: 'رحلة', description: '' }));
  assert.equal(album.res.status, 201);
  const link = await json(owner, `/api/albums/${album.body.album.id}/invite-links`, post({}));
  assert.equal(link.res.status, 201);

  const b = await json(guest, '/api/auth/signup', post({ name: 'زميل', email: 'guest@example.com', password: PASSWORD }));
  assert.equal(b.res.status, 201);

  // everything except accepting an invitation still works
  const me = await json(guest, '/api/me');
  assert.equal(me.res.status, 200);
  assert.equal(me.body.verification_required, true);
  assert.equal(me.body.email_verified, false);
  const own = await json(guest, '/api/albums', post({ name: 'ألبومي', description: '' }));
  assert.equal(own.res.status, 201, 'an unconfirmed account can still create its own album');
  const list = await json(guest, '/api/albums');
  assert.equal(list.res.status, 200);

  // the gate itself
  const blocked = await json(guest, `/api/join/${link.body.link.token}`, { method: 'POST' });
  assert.equal(blocked.res.status, 403);
  assert.equal(blocked.body.code, 'EMAIL_UNVERIFIED');

  // the link was not burned by the refusal
  const stillLive = await json(guest, `/api/join/${link.body.link.token}`);
  assert.equal(stillLive.body.valid, true);

  // ask for the letter, take the token, confirm
  const sent = await json(guest, '/api/auth/verify/send', { method: 'POST' });
  assert.equal(sent.res.status, 200);
  const rows = await db.execute({ sql: 'SELECT token FROM email_verifications WHERE user_id = ? AND used_at IS NULL', args: [b.body.user.id] });
  assert.equal(rows.rows.length, 1);
  const token = rows.rows[0].token;

  const land = await call(guest, `/api/auth/verify/${token}`);
  assert.equal(land.status, 302);
  assert.match(land.headers.get('location'), /verify=ok/);

  const after = await json(guest, '/api/me');
  assert.equal(after.body.email_verified, true);

  // and now the same link works
  const joined = await json(guest, `/api/join/${link.body.link.token}`, { method: 'POST' });
  assert.equal(joined.res.status, 200);
  const albumNow = await json(guest, `/api/albums/${joined.body.album_id}`);
  assert.equal(albumNow.res.status, 200);
});

test('the link still confirms when the mail path opened it before the person did', async () => {
  const who = jar();
  const made = await json(who, '/api/auth/signup', post({ name: 'تاني', email: 'second@example.com', password: PASSWORD }));
  assert.equal(made.res.status, 201);
  await json(who, '/api/auth/verify/send', { method: 'POST' });
  const rows = await db.execute({ sql: 'SELECT token FROM email_verifications WHERE user_id = ? AND used_at IS NULL', args: [made.body.user.id] });
  const token = rows.rows[0].token;

  // Gmail and the relay fetch the letter's link while rendering or scanning it.
  const scanner = await call(jar(), `/api/auth/verify/${token}`);
  assert.match(scanner.headers.get('location'), /verify=ok/);

  // The person taps the same link a moment later: still a confirmation, not a
  // dead link, and it must not send them off to ask for another one.
  const human = await call(who, `/api/auth/verify/${token}`);
  assert.match(human.headers.get('location'), /verify=ok/);
  const me = await json(who, '/api/me');
  assert.equal(me.body.email_verified, true);

  const nonsense = await call(who, '/api/auth/verify/not-a-real-token');
  assert.match(nonsense.headers.get('location'), /verify=expired/);
});

test('a confirmation link stops working when its own day is over', async () => {
  const who = jar();
  const made = await json(who, '/api/auth/signup', post({ name: 'متأخر', email: 'late@example.com', password: PASSWORD }));
  assert.equal(made.res.status, 201);
  await json(who, '/api/auth/verify/send', { method: 'POST' });
  const rows = await db.execute({ sql: 'SELECT token FROM email_verifications WHERE user_id = ?', args: [made.body.user.id] });
  const token = rows.rows[0].token;
  await db.execute({
    sql: 'UPDATE email_verifications SET expires_at = ? WHERE token = ?',
    args: [new Date(Date.now() - 60 * 1000).toISOString(), token],
  });

  const late = await call(who, `/api/auth/verify/${token}`);
  assert.match(late.headers.get('location'), /verify=expired/);
  const me = await json(who, '/api/me');
  assert.equal(me.body.email_verified, false);
});

test("one account's link never confirms another account", async () => {
  const one = jar();
  const two = jar();
  const a = await json(one, '/api/auth/signup', post({ name: 'أحمد', email: 'first-link@example.com', password: PASSWORD }));
  const b = await json(two, '/api/auth/signup', post({ name: 'بسنت', email: 'second-link@example.com', password: PASSWORD }));
  assert.equal(a.res.status, 201);
  assert.equal(b.res.status, 201);
  await json(one, '/api/auth/verify/send', { method: 'POST' });
  const rows = await db.execute({ sql: 'SELECT token FROM email_verifications WHERE user_id = ?', args: [a.body.user.id] });
  const token = rows.rows[0].token;

  // Hitting it, with or without the other account's cookie, confirms only the
  // account that asked for the letter.
  await call(two, `/api/auth/verify/${token}`);
  const mine = await json(one, '/api/me');
  const theirs = await json(two, '/api/me');
  assert.equal(mine.body.email_verified, true);
  assert.equal(theirs.body.email_verified, false);
});

test('a password shorter than twelve characters is refused', async () => {
  const who = jar();
  const res = await json(who, '/api/auth/signup', post({ name: 'قصير', email: 'short@example.com', password: 'Short#20261' }));
  assert.equal(res.res.status, 400);
  assert.equal(res.body.code, 'PASSWORD_WEAK');
});
