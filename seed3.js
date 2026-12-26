// Seed an owner account with an album that has an uploaded cover, then print the invite token.
const fs = require('fs');

const BASE = 'http://127.0.0.1:3299';
let cookie = '';

async function call(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { ...(opts.headers || {}), ...(cookie ? { cookie } : {}) },
  });
  const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = text.slice(0, 120); }
  return { status: res.status, body };
}

(async () => {
  const email = `seed3-${Date.now()}@example.com`;
  const su = await call('/api/auth/signup', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Youssef Tamer', email, password: 'Seed-Aa9x!' }),
  });
  const al = await call('/api/albums', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'رحلة الإسكندرية', description: 'صورنا في المصيف' }),
  });
  const id = al.body.album.id;
  for (const p of ['public/icons/icon-192.png', 'public/icons/icon-512.png', 'public/icons/maskable-512.png']) {
    const fd = new FormData();
    const buf = fs.readFileSync(p);
    fd.append('photos', new Blob([buf], { type: 'image/png' }), 'photo.png');
    await call(`/api/albums/${id}/photos`, { method: 'POST', body: fd });
  }
  const cf = new FormData();
  cf.append('cover', new Blob([fs.readFileSync('public/img/char/rest.webp')], { type: 'image/webp' }), 'cover.webp');
  const cov = await call(`/api/albums/${id}/cover`, { method: 'POST', body: cf });
  const link = await call(`/api/albums/${id}/invite-links`, { method: 'POST' });
  const link2 = await call(`/api/albums/${id}/invite-links`, { method: 'POST' });
  console.log(JSON.stringify({
    signup: su.status, album: id, cover: cov.status, coverUrl: cov.body && cov.body.cover_url,
    token: link.body && link.body.link && link.body.link.token,
    token2: link2.body && link2.body.link && link2.body.link.token,
    photos: 'sent',
  }));
})();
