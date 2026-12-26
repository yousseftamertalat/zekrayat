'use strict';

/* The item-4 tail: who may look at what, what the invite form may reveal, and
   what actually gets stored when a photo is uploaded. */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4793;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moments-hard-'));
const PASSWORD = 'Hardening#2026';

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

function call(pathname, { method = 'GET', body, who, ip = '10.20.0.1', headers = {} } = {}) {
  const jar = who ? jars[who] : '';
  return fetch(BASE + pathname, {
    method,
    headers: {
      ...(body && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}),
      ...(jar ? { cookie: jar } : {}),
      'x-forwarded-for': ip,
      ...headers,
    },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
}

async function signup(who, email, ip = '10.20.0.1') {
  const res = await call('/api/auth/signup', { method: 'POST', body: { name: who, email, password: PASSWORD }, ip });
  const setCookie = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  jars[who] = setCookie.map((c) => c.split(';')[0]).join('; ');
  return res;
}

/* A small but real JPEG container: SOI, an Exif APP1 segment, a JFIF APP0, a
   scan and EOI. Enough for the byte-level checks, which is what is under test. */
function jpegWithExif() {
  const exifPayload = Buffer.concat([
    Buffer.from('Exif\0\0', 'binary'),
    Buffer.from('GPS 31.0409N 31.3785E', 'utf8'),
  ]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 0]), exifPayload]);
  app1.writeUInt16BE(exifPayload.length + 2, 2);

  const jfif = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const scan = Buffer.concat([Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0]), Buffer.alloc(32, 0x5a)]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, jfif, scan, Buffer.from([0xff, 0xd9])]);
}

function pngWithText() {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'ascii');
    return Buffer.concat([head, data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('tEXt', Buffer.from('Author\0Youssef', 'utf8')),
    chunk('IDAT', Buffer.from([0x78, 0x9c, 0x62, 0x00, 0x00, 0x00, 0x00, 0xff, 0xff])),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
    stdio: 'ignore',
  });
  await waitForServer();
});

after(() => {
  if (server) server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('one person cannot touch another person\'s album', async () => {
  assert.equal((await signup('Alice', 'alice@example.com', '10.21.0.1')).status, 201);
  assert.equal((await signup('Bob', 'bob@example.com', '10.21.0.2')).status, 201);

  const created = await call('/api/albums', { method: 'POST', body: { name: 'Alice album' }, who: 'Alice' });
  assert.equal(created.status, 201);
  const albumId = (await created.json()).album.id;

  // Bob knows the id. It buys him nothing, and it does not even confirm it exists.
  const read = await call(`/api/albums/${albumId}`, { who: 'Bob' });
  assert.equal(read.status, 404);
  assert.equal((await read.json()).code, 'ALBUM_NOT_FOUND');

  const upload = new FormData();
  upload.append('photos', new Blob([jpegWithExif()], { type: 'image/jpeg' }), 'x.jpg');
  assert.equal((await call(`/api/albums/${albumId}/photos`, { method: 'POST', body: upload, who: 'Bob' })).status, 404);

  assert.equal((await call(`/api/albums/${albumId}`, { method: 'DELETE', who: 'Bob' })).status, 404);

  // and Alice still has it
  assert.equal((await call(`/api/albums/${albumId}`, { who: 'Alice' })).status, 200);
});

test('an address alone never gets anyone in, and a link says nothing about accounts', async () => {
  const created = await call('/api/albums', { method: 'POST', body: { name: 'Second album' }, who: 'Alice' });
  const albumId = (await created.json()).album.id;

  // There is no endpoint that takes an address any more: the link is the whole
  // mechanism, so pre-registering somebody's address buys an attacker nothing.
  const byAddress = await call(`/api/albums/${albumId}/invite`, { method: 'POST', body: { email: 'bob@example.com' }, who: 'Alice' });
  assert.equal(byAddress.status, 404, 'the address-based invite endpoint is gone');

  const made = await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Alice' });
  assert.equal(made.status, 201);
  const { link } = await made.json();
  const preview = await (await call(`/api/join/${link.token}`)).json();
  assert.equal(preview.valid, true);
  assert.equal(preview.album_name, 'Second album');
  assert.equal(preview.owner_name, 'Alice');
  assert.equal('email' in preview, false, 'a link must not tell you who has an account');
});

test('member emails belong to the owner, not to every member', async () => {
  const created = await call('/api/albums', { method: 'POST', body: { name: 'Shared album' }, who: 'Alice' });
  const albumId = (await created.json()).album.id;
  const made = await call(`/api/albums/${albumId}/invite-links`, { method: 'POST', who: 'Alice' });
  const { link } = await made.json();

  // Bob joins with the link
  assert.equal((await call(`/api/join/${link.token}`, { method: 'POST', who: 'Bob' })).status, 200);

  const asOwner = await (await call(`/api/albums/${albumId}`, { who: 'Alice' })).json();
  assert.ok(asOwner.members.every((m) => typeof m.email === 'string'));

  const asMember = await (await call(`/api/albums/${albumId}`, { who: 'Bob' })).json();
  assert.ok(asMember.members.every((m) => m.email === undefined), 'a member must not receive everyone\'s address');
});

test('an avatar is only for the person and the people they share an album with', async () => {
  const png = pngWithText();
  const form = new FormData();
  form.append('avatar', new Blob([png], { type: 'image/png' }), 'me.png');
  const set = await call('/api/me/avatar', { method: 'POST', body: form, who: 'Alice' });
  assert.equal(set.status, 200);

  // Carol shares nothing with Alice.
  assert.equal((await signup('Carol', 'carol@example.com', '10.21.0.3')).status, 201);
  assert.equal((await call('/api/users/1/avatar', { who: 'Carol' })).status, 404);
  assert.equal((await call('/api/users/1/avatar', { who: 'Alice' })).status, 200);
  // Bob shares an album with Alice, so he may see it.
  assert.equal((await call('/api/users/1/avatar', { who: 'Bob' })).status, 200);
});

test('a file that is not an image is refused, whatever it claims to be', async () => {
  const created = await call('/api/albums', { method: 'POST', body: { name: 'Uploads' }, who: 'Alice' });
  const albumId = (await created.json()).album.id;

  const form = new FormData();
  form.append('photos', new Blob([Buffer.from('<?php echo "hi"; ?>')], { type: 'image/jpeg' }), 'evil.jpg');
  const res = await call(`/api/albums/${albumId}/photos`, { method: 'POST', body: form, who: 'Alice' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'NOT_AN_IMAGE');
});

test('uploaded photos keep the picture and lose the metadata', async () => {
  const created = await call('/api/albums', { method: 'POST', body: { name: 'Real photos' }, who: 'Alice' });
  const albumId = (await created.json()).album.id;

  const jpeg = jpegWithExif();
  assert.ok(jpeg.includes(Buffer.from('Exif')), 'the test file should start with Exif in it');

  const form = new FormData();
  form.append('photos', new Blob([jpeg], { type: 'image/jpeg' }), 'beach.jpg');
  const res = await call(`/api/albums/${albumId}/photos`, { method: 'POST', body: form, who: 'Alice' });
  assert.equal(res.status, 201);
  const photo = (await res.json()).photos[0];

  const stored = Buffer.from(await (await call(`/photos/${photo.id}`, { who: 'Alice' })).arrayBuffer());
  assert.equal(stored.includes(Buffer.from('Exif')), false, 'Exif must not survive the upload');
  assert.equal(stored.includes(Buffer.from('31.0409N')), false, 'the location must not survive the upload');
  assert.equal(stored[0], 0xff);
  assert.equal(stored[1], 0xd8, 'it should still be a JPEG');

  const pngForm = new FormData();
  pngForm.append('photos', new Blob([pngWithText()], { type: 'image/png' }), 'shot.png');
  const pngRes = await call(`/api/albums/${albumId}/photos`, { method: 'POST', body: pngForm, who: 'Alice' });
  assert.equal(pngRes.status, 201);
  const pngPhoto = (await pngRes.json()).photos[0];
  const pngStored = Buffer.from(await (await call(`/photos/${pngPhoto.id}`, { who: 'Alice' })).arrayBuffer());
  assert.equal(pngStored.includes(Buffer.from('tEXt')), false, 'PNG text chunks must not survive');
  assert.equal(pngStored.includes(Buffer.from('Youssef')), false);
});

test('a bad body is a 400 and an oversized one is a 413, not a 500', async () => {
  const broken = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.21.0.9' },
    body: '{"email": ',
  });
  assert.equal(broken.status, 400);

  const huge = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.21.0.9' },
    body: JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(300 * 1024) }),
  });
  assert.equal(huge.status, 413);
});

test('api answers are not cacheable', async () => {
  const res = await call('/api/me', { who: 'Alice' });
  assert.match(String(res.headers.get('cache-control')), /private/);
  assert.match(String(res.headers.get('cache-control')), /no-store/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.match(String(res.headers.get('content-security-policy')), /default-src 'self'/);
});
