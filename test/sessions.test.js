'use strict';

/* Changing a password signs every other device out and leaves the person who
   typed it signed in. The list of open sessions is theirs alone, and revoking
   one is immediate. */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4796;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-sessions-'));
const PASSWORD = 'TestPass#2026';
const NEW_PASSWORD = 'AnotherPass#2027';

let server;

const UA = {
  phone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
  laptop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0 Safari/537.36',
};

function jar(agent) {
  return { cookie: '', ua: agent };
}
function call(who, pathname, options = {}) {
  return fetch(BASE + pathname, {
    ...options,
    headers: { ...(options.headers || {}), cookie: who.cookie, 'user-agent': who.ua },
  });
}
async function json(who, pathname, options = {}) {
  const res = await call(who, pathname, options);
  const body = await res.json().catch(() => null);
  const set = res.headers.get('set-cookie');
  if (set) who.cookie = set.split(';')[0];
  return { res, body };
}
const post = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
    stdio: 'ignore',
  });
  for (let i = 0; i < 120; i += 1) {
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

test('a password change signs out every other device and keeps this one', async () => {
  const phone = jar(UA.phone);
  const laptop = jar(UA.laptop);

  const made = await json(phone, '/api/auth/signup', post({ name: 'يوسف', email: 'youssef@example.com', password: PASSWORD }));
  assert.equal(made.res.status, 201);
  const second = await json(laptop, '/api/auth/login', post({ email: 'youssef@example.com', password: PASSWORD }));
  assert.equal(second.res.status, 200);

  const listed = await json(phone, '/api/sessions');
  assert.equal(listed.res.status, 200);
  assert.equal(listed.body.sessions.length, 2);
  assert.equal(listed.body.sessions.filter((s) => s.current).length, 1);
  const devices = listed.body.sessions.map((s) => s.device);
  assert.ok(devices.includes('iPhone · Safari'), `saw ${devices.join(', ')}`);
  assert.ok(devices.includes('Mac · Chrome'), `saw ${devices.join(', ')}`);

  // the wrong current password changes nothing
  const wrong = await json(phone, '/api/auth/password', post({ current: 'not-it-at-all', next: NEW_PASSWORD }));
  assert.equal(wrong.res.status, 403);
  assert.equal(wrong.body.code, 'BAD_PASSWORD');
  const stillWorks = await json(laptop, '/api/me');
  assert.ok(stillWorks.body.user, 'a refused change leaves the other device signed in');

  // too short is refused before anything is touched
  const short = await json(phone, '/api/auth/password', post({ current: PASSWORD, next: 'Short#2027x' }));
  assert.equal(short.res.status, 400);
  assert.equal(short.body.code, 'PASSWORD_WEAK');

  const changed = await json(phone, '/api/auth/password', post({ current: PASSWORD, next: NEW_PASSWORD }));
  assert.equal(changed.res.status, 200);

  const kicked = await json(laptop, '/api/me');
  assert.equal(kicked.body.user, null, 'the other device is out');
  const kept = await json(phone, '/api/me');
  assert.ok(kept.body.user, 'the device that changed it stays in');

  const oldPassword = await json(jar(UA.laptop), '/api/auth/login', post({ email: 'youssef@example.com', password: PASSWORD }));
  assert.equal(oldPassword.res.status, 401);
  const newPassword = await json(jar(UA.laptop), '/api/auth/login', post({ email: 'youssef@example.com', password: NEW_PASSWORD }));
  assert.equal(newPassword.res.status, 200);
});

test('one session can be revoked, and all the others at once', async () => {
  const phone = jar(UA.phone);
  const laptop = jar(UA.laptop);
  const other = jar(UA.laptop);

  await json(phone, '/api/auth/signup', post({ name: 'سارة', email: 'sara@example.com', password: PASSWORD }));
  await json(laptop, '/api/auth/login', post({ email: 'sara@example.com', password: PASSWORD }));
  await json(other, '/api/auth/login', post({ email: 'sara@example.com', password: PASSWORD }));

  const listed = await json(phone, '/api/sessions');
  assert.equal(listed.body.sessions.length, 3);
  const target = listed.body.sessions.find((s) => !s.current);
  const gone = await json(phone, `/api/sessions/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
  assert.equal(gone.res.status, 200);
  assert.equal(gone.body.revoked, 1);
  assert.equal((await json(phone, '/api/sessions')).body.sessions.length, 2);

  // someone else's session id is not theirs to revoke
  const stranger = jar(UA.laptop);
  await json(stranger, '/api/auth/signup', post({ name: 'غريب', email: 'stranger@example.com', password: PASSWORD }));
  const steal = await json(stranger, `/api/sessions/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
  assert.equal(steal.body.revoked, 0);

  const all = await json(phone, '/api/sessions', { method: 'DELETE' });
  assert.equal(all.res.status, 200);
  assert.ok(all.body.revoked >= 1);
  const left = await json(phone, '/api/sessions');
  assert.equal(left.body.sessions.length, 1);
  assert.equal(left.body.sessions[0].current, true);
});
