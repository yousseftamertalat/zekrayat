'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4794;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-blur-'));

let server;
const jars = {};
let albumId = 0;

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
    body: JSON.stringify({ name: who, email, password: 'Blur-Aa9x-2026!' }),
  });
  assert.equal(res.status, 201, `signup for ${who}`);
  jars[who] = res.headers.get('set-cookie').split(';')[0];
}

async function blur(who, on) {
  return asJson(who, `/api/albums/${albumId}/cover-blur`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ blur: on }),
  });
}

async function albumFor(who) {
  const listed = await asJson(who, '/api/albums');
  return listed.body.albums.find((a) => a.id === albumId);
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

test('a new album shows its cover', async () => {
  await signup('owner', 'owner@example.com');
  const album = await asJson('owner', '/api/albums', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Family' }),
  });
  assert.equal(album.res.status, 201);
  albumId = album.body.album.id;
  assert.equal(album.body.album.cover_blur, 0);
});

test('the owner hides the cover, and the album remembers it', async () => {
  const on = await blur('owner', true);
  assert.equal(on.res.status, 200);
  assert.equal(on.body.cover_blur, 1);

  // read back from a fresh request: it is stored, not just returned
  assert.equal((await albumFor('owner')).cover_blur, 1);

  const off = await blur('owner', false);
  assert.equal(off.body.cover_blur, 0);
  assert.equal((await albumFor('owner')).cover_blur, 0);
});

test('nobody but the owner can hide the cover', async () => {
  await signup('member', 'member@example.com');
  await signup('stranger', 'stranger@example.com');

  const link = await asJson('owner', `/api/albums/${albumId}/invite-links`, { method: 'POST' });
  const joined = await asJson('member', `/api/join/${link.body.link.token}`, { method: 'POST' });
  assert.equal(joined.res.status, 200);

  const asMember = await blur('member', true);
  assert.equal(asMember.res.status, 403);
  assert.equal(asMember.body.code, 'NOT_OWNER');

  const asStranger = await blur('stranger', true);
  assert.notEqual(asStranger.res.status, 200);
  assert.equal((await albumFor('owner')).cover_blur, 0);
});

test('a member sees the setting on the album they are in', async () => {
  await blur('owner', true);
  assert.equal((await albumFor('member')).cover_blur, 1);
  await blur('owner', false);
});

test('one album hiding its cover does not hide another', async () => {
  const other = await asJson('owner', '/api/albums', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Trips' }),
  });
  const otherId = other.body.album.id;

  await blur('owner', true);
  const listed = await asJson('owner', '/api/albums');
  const byId = Object.fromEntries(listed.body.albums.map((a) => [a.id, a.cover_blur]));
  assert.equal(byId[albumId], 1);
  assert.equal(byId[otherId], 0);

  await blur('owner', false);
});
