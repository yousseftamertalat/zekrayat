'use strict';

/* Security behaviour that must hold: the login limiter cannot be used to lock
   somebody out, the pause grows, the counters outlive the process, one client
   cannot spray accounts or signups, and an old password hash still works. */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4791;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-sec-'));
const PASSWORD = 'TestPass#2026';

let server;

function startServer() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
    stdio: 'ignore',
  });
  return waitForServer();
}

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

function post(pathname, body, ip = '10.0.0.1') {
  return fetch(BASE + pathname, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}

async function signup(email, ip = '10.0.0.1') {
  const res = await post('/api/auth/signup', { name: 'Test Person', email, password: PASSWORD }, ip);
  return res;
}

before(async () => {
  await startServer();
});

after(() => {
  if (server) server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('repeated wrong passwords cannot lock the real owner out', async () => {
  const email = 'owner@example.com';
  assert.equal((await signup(email, '10.1.0.1')).status, 201);

  let pausedAt = 0;
  let firstRetryAfter = 0;
  const seen = [];
  for (let i = 1; i <= 8; i += 1) {
    const res = await post('/api/auth/login', { email, password: `wrong-${i}-wrong` }, '10.1.0.2');
    assert.ok(res.status === 401 || res.status === 429, `attempt ${i} returned ${res.status}`);
    if (res.status === 429) {
      const body = await res.json();
      if (!pausedAt) pausedAt = i;
      firstRetryAfter = firstRetryAfter || body.retry_after;
      seen.push(body.retry_after);
    }
  }
  assert.ok(pausedAt >= 6, `the pause should start after the free attempts, started at ${pausedAt}`);
  assert.ok(seen.length >= 2, 'later attempts should still be paused');
  assert.ok(seen[seen.length - 1] >= seen[0], 'the pause should not shrink');

  // The point of the whole design: the right password still gets in.
  const ok = await post('/api/auth/login', { email, password: PASSWORD }, '10.1.0.3');
  assert.equal(ok.status, 200, 'a correct password must never be refused');
  const body = await ok.json();
  assert.equal(body.user.email, email);
});

test('a fresh account is not paused and wrong attempts do not affect others', async () => {
  const email = 'fresh@example.com';
  assert.equal((await signup(email, '10.2.0.1')).status, 201);
  const res = await post('/api/auth/login', { email, password: PASSWORD }, '10.2.0.2');
  assert.equal(res.status, 200);
});

test('one client cannot spray a list of accounts', async () => {
  const ip = '10.3.0.9';
  let blocked = false;
  for (let i = 0; i < 70; i += 1) {
    const res = await post('/api/auth/login', { email: `spray-${i}@example.com`, password: 'nope-nope-nope' }, ip);
    if (res.status === 429) {
      blocked = true;
      const body = await res.json();
      assert.ok(body.retry_after > 0);
      break;
    }
  }
  assert.ok(blocked, 'the client bucket should stop the spray');
});

test('signup is limited per client', async () => {
  const ip = '10.4.0.7';
  const statuses = [];
  for (let i = 0; i < 14; i += 1) {
    statuses.push((await signup(`bulk-${i}@example.com`, ip)).status);
  }
  assert.ok(statuses.slice(0, 12).every((s) => s === 201), `the allowance should be created: ${statuses}`);
  assert.ok(statuses.slice(12).every((s) => s === 429), `the rest should be refused: ${statuses}`);
});

test('counters survive a restart', async () => {
  const email = 'persist@example.com';
  assert.equal((await signup(email, '10.5.0.1')).status, 201);
  for (let i = 0; i < 7; i += 1) {
    await post('/api/auth/login', { email, password: `wrong-${i}-wrong` }, '10.5.0.2');
  }
  const beforeRestart = await post('/api/auth/login', { email, password: 'still-wrong-here' }, '10.5.0.2');
  assert.equal(beforeRestart.status, 429);

  server.kill();
  await new Promise((r) => setTimeout(r, 400));
  await startServer();

  const afterRestart = await post('/api/auth/login', { email, password: 'still-wrong-here' }, '10.5.0.2');
  assert.equal(afterRestart.status, 429, 'the pause should still be there after a restart');

  // and the owner still gets in with the right password
  const ok = await post('/api/auth/login', { email, password: PASSWORD }, '10.5.0.3');
  assert.equal(ok.status, 200);
});

test('a hash written by the old scheme still logs in', async () => {
  const { createClient } = require('@libsql/client');
  const client = createClient({ url: `file:${path.join(dataDir, 'moments.db')}` });
  const salt = crypto.randomBytes(16).toString('hex');
  const legacy = `scrypt:${salt}:${crypto.scryptSync(PASSWORD, salt, 64).toString('hex')}`;
  await client.execute({
    sql: 'INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
    args: ['Legacy Person', 'legacy@example.com', legacy, new Date().toISOString()],
  });
  client.close();

  const res = await post('/api/auth/login', { email: 'legacy@example.com', password: PASSWORD }, '10.6.0.1');
  assert.equal(res.status, 200, 'old hashes must keep working');
});
