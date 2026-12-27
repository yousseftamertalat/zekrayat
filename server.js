'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');

const { all, get, run, init } = require('./db');
const images = require('./images');
const mailer = require('./mailer');
const {
  hashPassword,
  verifyPassword,
  needsRehash,
  passwordProblem,
  createSession,
  getUserBySession,
  destroySession,
  listSessions,
  revokeSession,
  revokeOtherSessions,
  SESSION_DAYS,
} = require('./auth');
const throttle = require('./throttle');

const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE = 'moments_sid';
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 12);
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const MAX_FILES_PER_REQUEST = 10;
const ALBUM_MAX_PHOTOS = Number(process.env.ALBUM_MAX_PHOTOS || 500);
const ALBUM_MAX_BYTES = Number(process.env.ALBUM_MAX_BYTES || 1500 * 1024 * 1024);
const USER_MAX_PHOTOS = Number(process.env.USER_MAX_PHOTOS || 2000);
const USER_MAX_BYTES = Number(process.env.USER_MAX_BYTES || 4000 * 1024 * 1024);
const INVITE_LINK_DAYS = Number(process.env.INVITE_LINK_DAYS || 7);
const INVITE_LINKS_PER_MEMBER = Number(process.env.INVITE_LINKS_PER_MEMBER || 5);
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const app = express();
app.disable('x-powered-by');
// The host is one proxy in front of us, so the client address arrives in
// x-forwarded-for and req.ip can be trusted to be the person, not the proxy.
app.set('trust proxy', 1);

// The schema is created once per process, on the first request, so the same
// app works both as a long-running server and as a serverless function.
let ready = null;
function ensureReady() {
  if (!ready) ready = init();
  return ready;
}
app.use(express.json({ limit: '256kb' }));

/* ------------------------------------------------------------------ headers */

// A strict policy, written out once so every response carries it. Nothing is
// loaded from anywhere but this origin: no inline scripts (theme-boot.js is a
// file), no third-party fonts, no framing, no form posts anywhere else.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader(
    'Permissions-Policy',
    'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), interest-cohort=()',
  );
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'private, no-store');
  next();
});

const now = () => new Date().toISOString();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ------------------------------------------------------------------ sessions */

function parseCookies(header = '') {
  const jar = {};
  for (const part of String(header).split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (!key) continue;
    try {
      jar[key] = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      jar[key] = part.slice(eq + 1).trim();
    }
  }
  return jar;
}

const isSecure = (req) => req.secure || process.env.COOKIE_SECURE === 'true';

function setSessionCookie(req, res, token) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_DAYS * 24 * 60 * 60}`,
  ];
  if (isSecure(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecure(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

app.use(wrap(async (req, res, next) => {
  await ensureReady();
  next();
}));

app.use(wrap(async (req, res, next) => {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  req.sessionToken = token || null;
  const found = token ? await getUserBySession(token) : null;
  req.user = found ? found.user : null;
  // Sliding lifetime: a session that is close to expiring is pushed back out
  // and the browser is told the new expiry.
  if (found && found.renew) setSessionCookie(req, res, token);
  next();
}));

/* ------------------------------------------------------- email verification */

// Confirming an address is the one thing that stands between an account and
// somebody else's invitation. It never stands between an account and its own
// app: signup, sign in, creating albums and uploading all work unverified.
// The switch needs a real sender behind it, so it cannot be half on.
const EMAIL_VERIFICATION = process.env.EMAIL_VERIFICATION === 'on';
const verificationOn = () => EMAIL_VERIFICATION && mailer.ready;

async function isVerified(userId) {
  const row = await get('SELECT used_at FROM email_verifications WHERE user_id = ? AND used_at IS NOT NULL LIMIT 1', [userId]);
  return Boolean(row);
}

const requireVerified = wrap(async (req, res, next) => {
  if (!verificationOn()) return next();
  if (await isVerified(req.user.id)) return next();
  return res.status(403).json({
    error: 'أكد إيميلك الأول، وبعد كده تقدر تقبل العزومة.',
    code: 'EMAIL_UNVERIFIED',
    field: 'email',
  });
});

// One account cannot fill the album (or the database) by uploading in a loop.
// Counted per person per hour, in the same shared table as the login counters.
const uploadGuard = (kind, max) => wrap(async (req, res, next) => {
  if (!req.user) return next();
  const count = await throttle.record(`up:${kind}:${req.user.id}`, 60 * 60 * 1000);
  if (count > max) return rateLimited(res, 60 * 60);
  next();
});

function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'لازم تسجل دخول الأول.', code: 'AUTH_REQUIRED' });
  next();
}

/* --------------------------------------------------------------- rate limits */

// One counter per account and one per client, both in the database so they hold
// across instances. A correct password is never refused: the pause only ever
// slows down wrong ones.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// A syntactically valid hash of nothing in particular: verifying against it
// costs the same as verifying a real account, so a missing address and a wrong
// password take the same time.
const DUMMY_HASH = `scrypt2:${'0'.repeat(32)}:${'0'.repeat(128)}`;

function rateLimited(res, seconds) {
  res.setHeader('Retry-After', String(Math.max(1, Math.ceil(seconds))));
  return res.status(429).json({
    error: `محاولات كتير غلط. استنى ${Math.ceil(seconds / 60) || 1} دقيقة وجرب تاني.`,
    code: 'RATE_LIMIT',
    retry_after: Math.max(1, Math.ceil(seconds)),
  });
}

/* --------------------------------------------------------------------- auth */

app.post('/api/auth/signup', wrap(async (req, res) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 60);
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');

  // One client cannot fill the database with accounts.
  if (!(await throttle.signupAllowed(throttle.clientIp(req)))) {
    return rateLimited(res, 60 * 60);
  }

  if (name.length < 2) return res.status(400).json({ error: 'اكتب اسمك (حرفين على الأقل).', code: 'NAME_SHORT', field: 'name' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return res.status(400).json({ error: 'الإيميل مش مكتوب صح.', code: 'EMAIL_INVALID', field: 'email' });
  const weak = passwordProblem(password);
  if (weak) return res.status(400).json({ error: weak, code: 'PASSWORD_WEAK', field: 'password' });
  if (await get('SELECT id FROM users WHERE email = ?', [email])) {
    return res.status(409).json({ error: 'الإيميل ده متسجل قبل كده، جرب تسجل دخول.', code: 'EMAIL_TAKEN', field: 'email' });
  }

  const created = await run(
    'INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
    [name, email, await hashPassword(password), now()],
  );
  const userId = Number(created.lastInsertRowid);

  // Invitations stay pending: the invited person accepts or declines them in the app.
  const waiting = await get("SELECT COUNT(*) AS n FROM invites WHERE email = ? AND status = 'pending'", [email]);

  setSessionCookie(req, res, await createSession(userId, req.get('user-agent')));
  res.status(201).json({
    user: { id: userId, name, email, avatar_url: null, tier: 'none' },
    pendingInvites: Number(waiting.n),
  });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  const ip = throttle.clientIp(req);
  const accountKey = `acct:${email}`;
  const ipKey = `ip:${ip}`;

  const paused = Math.max(await throttle.lockRemaining(accountKey), await throttle.lockRemaining(ipKey));

  const user = await get('SELECT id, name, email, password_hash, avatar_updated_at, tier FROM users WHERE email = ?', [email]);
  // Always run a verify, so an address that does not exist costs the same time
  // as one that does and nobody can map the accounts from the clock.
  const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);

  if (ok && user) {
    await Promise.all([throttle.reset(accountKey), throttle.reset(ipKey)]);
    // A pause never refuses the right password; it only slows it down.
    if (paused) await sleep(500);
    if (needsRehash(user.password_hash)) {
      await run('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(password), Number(user.id)]);
    }
    setSessionCookie(req, res, await createSession(Number(user.id), req.get('user-agent')));
    return res.json({
      user: {
        id: Number(user.id),
        name: user.name,
        email: user.email,
        avatar_url: user.avatar_updated_at ? `/api/users/${Number(user.id)}/avatar?v=${encodeURIComponent(user.avatar_updated_at)}` : null,
        tier: user.tier || 'none',
      },
    });
  }

  const accountFails = await throttle.record(accountKey, throttle.DAY_MS);
  const ipFails = await throttle.record(ipKey, throttle.IP_WINDOW_MS);
  if (accountFails > throttle.ACCOUNT_FREE) {
    await throttle.setLock(accountKey, throttle.backoffSeconds(accountFails));
  }
  if (ipFails > throttle.IP_FREE) {
    await throttle.setLock(ipKey, throttle.IP_LOCK_S);
  }

  if (paused) {
    await sleep(300);
    return rateLimited(res, paused);
  }
  return res.status(401).json({ error: 'الإيميل أو الباسورد غلط.', code: 'BAD_CREDENTIALS' });
}));

app.post('/api/auth/logout', wrap(async (req, res) => {
  await destroySession(req.sessionToken);
  clearSessionCookie(req, res);
  res.json({ ok: true });
}));

app.get('/api/me', wrap(async (req, res) => {
  const verified = req.user ? await isVerified(req.user.id) : false;
  res.json({
    user: req.user || null,
    email_verified: verified,
    verification_required: verificationOn(),
    limits: { maxUploadMb: MAX_UPLOAD_MB },
  });
}));

/* ------------------------------------------------- confirming an address */

app.post('/api/auth/verify/send', requireUser, wrap(async (req, res) => {
  if (!verificationOn()) return res.status(400).json({ error: 'تأكيد الإيميل مش مفعّل.', code: 'VERIFY_OFF' });
  if (await isVerified(req.user.id)) return res.json({ ok: true, already: true });

  // Five letters an hour to one account. Anyone can ask for their own, nobody
  // can use the endpoint to post mail at somebody else.
  const sends = await throttle.record(`verify:${req.user.id}`, 60 * 60 * 1000);
  if (sends > 5) return rateLimited(res, 60 * 60);

  const token = crypto.randomBytes(24).toString('base64url');
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  // Only expired links are cleared. Asking for a new letter must never kill the
  // link that is already sitting in his inbox: people press the button twice,
  // then click the first email, and a one-live-link rule makes that link dead.
  await run('DELETE FROM email_verifications WHERE user_id = ? AND used_at IS NULL AND expires_at < ?', [req.user.id, now()]);
  await run(
    'INSERT INTO email_verifications (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    [token, req.user.id, req.user.email, now(), expires],
  );

  const link = `${req.protocol}://${req.get('host')}/api/auth/verify/${token}`;
  try {
    const out = await mailer.sendVerification({ to: req.user.email, name: req.user.name, link });
    res.json({ ok: true, sent: Boolean(out.sent) });
  } catch (error) {
    console.error('verification mail failed:', error.message);
    res.status(502).json({ error: 'مش قادر أبعت الإيميل دلوقتي، جرب بعد شوية.', code: 'MAIL_FAILED' });
  }
}));

app.get('/api/auth/verify/:token', wrap(async (req, res) => {
  const token = String(req.params.token);
  const row = await get('SELECT token, user_id, expires_at FROM email_verifications WHERE token = ?', [token]);
  const alive = Boolean(row) && new Date(row.expires_at).getTime() > Date.now();

  // The letter's own path touches the link before the person does: the phone's
  // mail app and the sending relay both fetch it while rendering or scanning.
  // That fetch is a confirmation like any other, so the person who taps second
  // must still land on the confirmed page. Confirming is therefore repeatable
  // inside the token's own 24 hours and never after it. The row is bound to the
  // account that asked for the letter, so a repeat can only ever confirm that
  // same address, and an unknown or expired token still says nothing about
  // whose it was.
  if (alive) {
    await run('UPDATE email_verifications SET used_at = COALESCE(used_at, ?) WHERE token = ?', [now(), token]);
  }
  res.redirect(302, alive ? '/?verify=ok' : '/?verify=expired');
}));

/* ------------------------------------------- password and open sessions */

app.post('/api/auth/password', requireUser, wrap(async (req, res) => {
  const current = String(req.body?.current ?? '');
  const next = String(req.body?.next ?? '');
  const weak = passwordProblem(next);
  if (weak) return res.status(400).json({ error: weak, code: 'PASSWORD_WEAK', field: 'next' });

  const row = await get('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  const ok = await verifyPassword(current, row ? row.password_hash : DUMMY_HASH);
  if (!ok) {
    const fails = await throttle.record(`pw:${req.user.id}`, throttle.DAY_MS);
    if (fails > 3) await throttle.setLock(`pw:${req.user.id}`, throttle.backoffSeconds(fails));
    return res.status(403).json({ error: 'الباسورد الحالي مش صح.', code: 'BAD_PASSWORD', field: 'current' });
  }

  await run('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(next), req.user.id]);
  // Every other device is signed out the moment the password changes. This one
  // keeps working, because the person who just typed the new password is here.
  await revokeOtherSessions(req.user.id, req.sessionToken);
  await throttle.reset(`pw:${req.user.id}`);
  res.json({ ok: true });
}));

app.get('/api/sessions', requireUser, wrap(async (req, res) => {
  res.json({ sessions: await listSessions(req.user.id, req.sessionToken) });
}));

app.delete('/api/sessions', requireUser, wrap(async (req, res) => {
  const result = await revokeOtherSessions(req.user.id, req.sessionToken);
  res.json({ ok: true, revoked: Number(result.rowsAffected || 0) });
}));

app.delete('/api/sessions/:sid', requireUser, wrap(async (req, res) => {
  const result = await revokeSession(req.user.id, String(req.params.sid));
  res.json({ ok: true, revoked: Number(result.rowsAffected || 0) });
}));

/* ------------------------------------------------------------------- albums */

const albumFields = `
  a.id, a.name, a.description, a.created_at, a.owner_id, a.cover_blur,
  (SELECT COUNT(*) FROM album_members m2 WHERE m2.album_id = a.id) AS member_count,
  (SELECT COUNT(*) FROM photos p WHERE p.album_id = a.id) AS photo_count,
  (SELECT p.id FROM photos p WHERE p.album_id = a.id ORDER BY p.created_at DESC, p.id DESC LIMIT 1) AS cover_id,
  (SELECT c.updated_at FROM album_covers c WHERE c.album_id = a.id) AS cover_stamp,
  (SELECT u.name FROM users u WHERE u.id = a.owner_id) AS owner_name
`;

function shapeAlbum(row) {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description,
    created_at: row.created_at,
    owner_id: Number(row.owner_id),
    member_count: Number(row.member_count),
    photo_count: Number(row.photo_count),
    owner_name: row.owner_name,
    // 1 while the album hides its cover: blurred everywhere it is shown
    cover_blur: Number(row.cover_blur) ? 1 : 0,
    cover_url: row.cover_stamp
      ? `/api/albums/${Number(row.id)}/cover?v=${encodeURIComponent(row.cover_stamp)}`
      : row.cover_id
        ? `/photos/${Number(row.cover_id)}`
        : null,
  };
}

async function membership(albumId, userId) {
  return get('SELECT * FROM album_members WHERE album_id = ? AND user_id = ?', [albumId, userId]);
}

async function loadAlbum(req, res) {
  const row = await get(`SELECT ${albumFields} FROM albums a WHERE a.id = ?`, [Number(req.params.id)]);
  if (!row) {
    res.status(404).json({ error: 'الألبوم مش موجود.', code: 'ALBUM_NOT_FOUND' });
    return null;
  }
  // Same answer whether the album does not exist or simply is not theirs: an
  // id must not be a way to ask "does this album exist".
  if (!(await membership(Number(row.id), req.user.id))) {
    res.status(404).json({ error: 'الألبوم مش موجود.', code: 'ALBUM_NOT_FOUND' });
    return null;
  }
  return shapeAlbum(row);
}

app.get('/api/albums', requireUser, wrap(async (req, res) => {
  const rows = await all(
    `SELECT ${albumFields}
     FROM albums a
     JOIN album_members m ON m.album_id = a.id AND m.user_id = ?
     ORDER BY a.created_at DESC`,
    [req.user.id],
  );
  res.json({ albums: rows.map(shapeAlbum) });
}));

app.post('/api/albums', requireUser, wrap(async (req, res) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 80);
  const description = String(req.body?.description ?? '').trim().slice(0, 300) || null;
  if (name.length < 2) return res.status(400).json({ error: 'اكتب اسم للألبوم.', code: 'ALBUM_NAME_SHORT', field: 'name' });

  const created = await run(
    'INSERT INTO albums (name, description, owner_id, created_at) VALUES (?, ?, ?, ?)',
    [name, description, req.user.id, now()],
  );
  const albumId = Number(created.lastInsertRowid);
  await run(
    'INSERT INTO album_members (album_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)',
    [albumId, req.user.id, 'owner', now()],
  );

  const row = await get(`SELECT ${albumFields} FROM albums a WHERE a.id = ?`, [albumId]);
  res.status(201).json({ album: shapeAlbum(row) });
}));

app.get('/api/albums/:id', requireUser, wrap(async (req, res) => {
  const album = await loadAlbum(req, res);
  if (!album) return;

  const members = await all(
    `SELECT u.id, u.name, u.email, u.avatar_updated_at, u.tier, m.role, m.joined_at
     FROM album_members m JOIN users u ON u.id = m.user_id
     WHERE m.album_id = ?
     ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, m.joined_at`,
    [album.id],
  );

  const photos = await all(
    `SELECT p.id, p.original_name, p.mime_type, p.size, p.caption, p.created_at,
            u.id AS uploader_id, u.name AS uploader_name, u.avatar_updated_at AS uploader_avatar_at,
            u.tier AS uploader_tier
     FROM photos p JOIN users u ON u.id = p.user_id
     WHERE p.album_id = ?
     ORDER BY p.created_at DESC, p.id DESC`,
    [album.id],
  );

  const invites = await all(
    "SELECT email, created_at FROM invites WHERE album_id = ? AND status = 'pending' ORDER BY created_at",
    [album.id],
  );

  res.json({
    album,
    members: members.map((m) => ({
      id: Number(m.id),
      name: m.name,
      // An address belongs to its owner and to whoever runs the album.
      email: album.owner_id === req.user.id ? m.email : undefined,
      role: m.role,
      joined_at: m.joined_at,
      avatar_url: m.avatar_updated_at ? `/api/users/${Number(m.id)}/avatar?v=${encodeURIComponent(m.avatar_updated_at)}` : null,
      tier: m.tier || 'none',
    })),
    invites,
    photos: photos.map((p) => ({
      id: Number(p.id),
      url: `/photos/${Number(p.id)}`,
      caption: p.caption,
      created_at: p.created_at,
      size: Number(p.size),
      mime_type: p.mime_type,
      uploader_id: Number(p.uploader_id),
      uploader_name: p.uploader_name,
      uploader_avatar_url: p.uploader_avatar_at ? `/api/users/${Number(p.uploader_id)}/avatar?v=${encodeURIComponent(p.uploader_avatar_at)}` : null,
      uploader_tier: p.uploader_tier || 'none',
    })),
  });
}));

/* ------------------------------------------------------------- invite links */

const liveLinkWhere = 'album_id = ? AND created_by = ? AND used_by IS NULL AND revoked_at IS NULL AND expires_at > ?';

function linkUrl(req, token) {
  return `${req.protocol}://${req.get('host')}/join/${token}`;
}

function shapeLink(req, row) {
  return { token: row.token, url: linkUrl(req, row.token), expires_at: row.expires_at };
}

app.get('/api/albums/:id/invite-links', requireUser, wrap(async (req, res) => {
  const album = await loadAlbum(req, res);
  if (!album) return;

  const rows = await all(
    `SELECT token, expires_at FROM invite_links WHERE ${liveLinkWhere} ORDER BY created_at DESC`,
    [album.id, req.user.id, now()],
  );
  const unlimited = Boolean(req.user.unlimited_invites);
  res.json({
    links: rows.map((row) => shapeLink(req, row)),
    // An uncapped account gets no number at all: a quota the server does not
    // enforce would be a number that lies.
    quota: unlimited ? null : INVITE_LINKS_PER_MEMBER,
    remaining: unlimited ? null : Math.max(0, INVITE_LINKS_PER_MEMBER - rows.length),
    unlimited,
    expires_in_days: INVITE_LINK_DAYS,
  });
}));

app.post('/api/albums/:id/invite-links', requireUser, wrap(async (req, res) => {
  const album = await loadAlbum(req, res);
  if (!album) return;

  const unlimited = Boolean(req.user.unlimited_invites);
  const live = await get(`SELECT COUNT(*) AS n FROM invite_links WHERE ${liveLinkWhere}`, [album.id, req.user.id, now()]);
  const used = Number(live.n);
  if (!unlimited && used >= INVITE_LINKS_PER_MEMBER) {
    return res.status(429).json({
      error: `معاك ${INVITE_LINKS_PER_MEMBER} لينكات شغالة خلاص. الغي واحد أو استنى واحد يتستخدم.`,
      code: 'INVITE_QUOTA',
      remaining: 0,
    });
  }

  const token = crypto.randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + INVITE_LINK_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await run(
    'INSERT INTO invite_links (token, album_id, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    [token, album.id, req.user.id, now(), expiresAt],
  );

  res.status(201).json({
    link: shapeLink(req, { token, expires_at: expiresAt }),
    quota: unlimited ? null : INVITE_LINKS_PER_MEMBER,
    remaining: unlimited ? null : Math.max(0, INVITE_LINKS_PER_MEMBER - used - 1),
    unlimited,
    expires_in_days: INVITE_LINK_DAYS,
  });
}));

app.delete('/api/albums/:id/invite-links/:token', requireUser, wrap(async (req, res) => {
  const album = await loadAlbum(req, res);
  if (!album) return;

  const row = await get('SELECT token, created_by, used_by FROM invite_links WHERE token = ? AND album_id = ?', [
    String(req.params.token),
    album.id,
  ]);
  // The person who minted it, or whoever runs the album.
  if (!row || (Number(row.created_by) !== req.user.id && album.owner_id !== req.user.id)) {
    return res.status(404).json({ error: 'اللينك مش موجود.', code: 'INVITE_NOT_FOUND' });
  }
  if (row.used_by) return res.status(409).json({ error: 'اللينك ده اتستخدم خلاص.', code: 'INVITE_USED' });

  await run('UPDATE invite_links SET revoked_at = ? WHERE token = ? AND revoked_at IS NULL', [now(), row.token]);
  res.json({ ok: true });
}));

/* Opening a link: the album it leads to, so the person can see what they are
   joining before they commit. No account needed to look, since the token is
   the only thing that gets you this far. */
app.get('/api/join/:token', wrap(async (req, res) => {
  const row = await get(
    `SELECT l.token, l.album_id, l.expires_at, l.used_by, l.revoked_at,
            a.name AS album_name, u.name AS owner_name,
            (SELECT COUNT(*) FROM photos p WHERE p.album_id = l.album_id) AS photo_count,
            (SELECT COUNT(*) FROM album_members m WHERE m.album_id = l.album_id) AS member_count,
            (SELECT c.updated_at FROM album_covers c WHERE c.album_id = l.album_id) AS cover_stamp
     FROM invite_links l
     JOIN albums a ON a.id = l.album_id
     JOIN users u ON u.id = a.owner_id
     WHERE l.token = ?`,
    [String(req.params.token)],
  );

  // A link the person already used is still their link: opening it again, or
  // having the mail app open it for them, must not read as a dead invitation.
  // Anyone else holding it sees the same used-up answer as before.
  const mine = Boolean(row && row.used_by && req.user && Number(row.used_by) === Number(req.user.id));

  if (!row) return res.status(404).json({ valid: false, code: 'INVITE_NOT_FOUND' });
  if (row.revoked_at) return res.status(410).json({ valid: false, code: 'INVITE_REVOKED' });
  if (row.used_by && !mine) return res.status(410).json({ valid: false, code: 'INVITE_USED' });
  if (!row.used_by && new Date(row.expires_at).getTime() < Date.now()) return res.status(410).json({ valid: false, code: 'INVITE_EXPIRED' });

  res.json({
    valid: true,
    joined: mine,
    album_id: Number(row.album_id),
    album_name: row.album_name,
    owner_name: row.owner_name,
    photo_count: Number(row.photo_count),
    member_count: Number(row.member_count),
    cover_url: row.cover_stamp || Number(row.photo_count) > 0 ? `/api/join/${encodeURIComponent(String(row.token))}/cover` : null,
    expires_at: row.expires_at,
  });
}));

// The card that sells the album to someone holding a link. Same secret as the
// preview itself: the unguessable token, and nothing else.
app.get('/api/join/:token/cover', wrap(async (req, res) => {
  const row = await get('SELECT album_id, expires_at, used_by, revoked_at FROM invite_links WHERE token = ?', [
    String(req.params.token),
  ]);
  const mine = Boolean(row && row.used_by && req.user && Number(row.used_by) === Number(req.user.id));
  const dead = !row || row.revoked_at || (row.used_by && !mine) || (!row.used_by && new Date(row.expires_at).getTime() < Date.now());
  if (dead) {
    return res.status(404).json({ error: 'مفيش صورة.', code: 'PHOTO_NOT_FOUND' });
  }
  const cover = await get('SELECT mime_type, data FROM album_covers WHERE album_id = ?', [Number(row.album_id)]);
  const shot =
    cover ||
    (await get('SELECT mime_type, data FROM photos WHERE album_id = ? ORDER BY created_at DESC, id DESC LIMIT 1', [
      Number(row.album_id),
    ]));
  if (!shot) return res.status(404).json({ error: 'مفيش صورة.', code: 'PHOTO_NOT_FOUND' });
  res.setHeader('Content-Type', shot.mime_type || 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.send(Buffer.from(shot.data));
}));

app.post('/api/join/:token', requireUser, requireVerified, wrap(async (req, res) => {
  const token = String(req.params.token);
  const row = await get('SELECT token, album_id, expires_at, used_by, revoked_at FROM invite_links WHERE token = ?', [token]);
  if (!row) return res.status(404).json({ error: 'اللينك مش موجود.', code: 'INVITE_NOT_FOUND' });
  if (row.revoked_at) return res.status(410).json({ error: 'اللينك ده اتلغى.', code: 'INVITE_REVOKED' });

  // Their own link, already used by them: the same join, said again. Pressing
  // the button twice, or opening the link from the mail app and then from the
  // page, must not turn into "this link was used up" for the person who used it.
  if (row.used_by && Number(row.used_by) === req.user.id) {
    await run(
      'INSERT INTO album_members (album_id, user_id, role, joined_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
      [Number(row.album_id), req.user.id, 'member', now()],
    );
    return res.json({ ok: true, already: true, album_id: Number(row.album_id) });
  }
  if (row.used_by) return res.status(410).json({ error: 'اللينك ده اتستخدم خلاص.', code: 'INVITE_USED' });
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return res.status(410).json({ error: 'اللينك ده انتهت صلاحيته.', code: 'INVITE_EXPIRED' });
  }

  // One claim, one winner: the update only lands while the link is still unused,
  // so two people racing the same link cannot both get in.
  const claim = await run(
    'UPDATE invite_links SET used_by = ?, used_at = ? WHERE token = ? AND used_by IS NULL AND revoked_at IS NULL AND expires_at > ?',
    [req.user.id, now(), token, now()],
  );
  if (Number(claim.rowsAffected) !== 1) {
    return res.status(410).json({ error: 'اللينك ده اتستخدم خلاص.', code: 'INVITE_USED' });
  }

  await run(
    'INSERT INTO album_members (album_id, user_id, role, joined_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
    [Number(row.album_id), req.user.id, 'member', now()],
  );

  res.json({ ok: true, album_id: Number(row.album_id) });
}));

/* -------------------------------------------------------------- invitations */

const inviteFields = `
  i.album_id, i.created_at, i.email,
  a.name AS album_name,
  a.cover_blur,
  u.name AS owner_name,
  (SELECT COUNT(*) FROM photos p WHERE p.album_id = i.album_id) AS photo_count,
  (SELECT p.id FROM photos p WHERE p.album_id = i.album_id ORDER BY p.created_at DESC, p.id DESC LIMIT 1) AS cover_id
`;

app.get('/api/invites', requireUser, wrap(async (req, res) => {
  const rows = await all(
    `SELECT ${inviteFields}
     FROM invites i
     JOIN albums a ON a.id = i.album_id
     JOIN users u ON u.id = i.invited_by
     WHERE i.email = ? AND i.status = 'pending'
     ORDER BY i.created_at DESC`,
    [req.user.email],
  );

  res.json({
    invites: rows.map((row) => ({
      album_id: Number(row.album_id),
      album_name: row.album_name,
      owner_name: row.owner_name,
      photo_count: Number(row.photo_count),
      created_at: row.created_at,
      cover_blur: Number(row.cover_blur) ? 1 : 0,
      cover_url: row.cover_stamp ? `/api/invites/${Number(row.album_id)}/cover` : row.cover_id ? `/api/invites/${Number(row.album_id)}/cover` : null,
    })),
  });
}));

// A preview of the album an invitation is for: the invited person is not a
// member yet, so /photos/:id would rightly refuse them.
app.get('/api/invites/:albumId/cover', requireUser, wrap(async (req, res) => {
  const albumId = Number(req.params.albumId);
  const invite = await get("SELECT * FROM invites WHERE album_id = ? AND email = ? AND status = 'pending'", [albumId, req.user.email]);
  if (!invite) return res.status(403).json({ error: 'مش عضو في الألبوم ده.', code: 'NOT_MEMBER' });

  const cover = await get('SELECT mime_type, data FROM album_covers WHERE album_id = ?', [albumId]);
  if (cover) {
    res.setHeader('Content-Type', cover.mime_type || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.send(Buffer.from(cover.data));
  }

  const photo = await get(
    'SELECT id, mime_type, data FROM photos WHERE album_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
    [albumId],
  );
  if (!photo) return res.status(404).json({ error: 'الصورة مش موجودة.', code: 'PHOTO_NOT_FOUND' });

  res.setHeader('Content-Type', photo.mime_type || 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.send(Buffer.from(photo.data));
}));

app.post('/api/invites/:albumId/accept', requireUser, requireVerified, wrap(async (req, res) => {
  const albumId = Number(req.params.albumId);
  const invite = await get(
    "SELECT * FROM invites WHERE album_id = ? AND email = ? AND status = 'pending'",
    [albumId, req.user.email],
  );
  if (!invite) return res.status(404).json({ error: 'العزومة مش موجودة.', code: 'INVITE_NOT_FOUND' });

  await run(
    'INSERT INTO album_members (album_id, user_id, role, joined_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
    [albumId, req.user.id, 'member', now()],
  );
  await run("UPDATE invites SET status = 'accepted', responded_at = ? WHERE album_id = ? AND email = ?", [now(), albumId, req.user.email]);

  res.json({ ok: true, album_id: albumId });
}));

app.post('/api/invites/:albumId/decline', requireUser, wrap(async (req, res) => {
  const albumId = Number(req.params.albumId);
  const invite = await get(
    "SELECT * FROM invites WHERE album_id = ? AND email = ? AND status = 'pending'",
    [albumId, req.user.email],
  );
  if (!invite) return res.status(404).json({ error: 'العزومة مش موجودة.', code: 'INVITE_NOT_FOUND' });

  await run("UPDATE invites SET status = 'declined', responded_at = ? WHERE album_id = ? AND email = ?", [now(), albumId, req.user.email]);
  await run('DELETE FROM album_members WHERE album_id = ? AND user_id = ?', [albumId, req.user.id]);

  res.json({ ok: true });
}));

/* ------------------------------------------------------------------ avatar */

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Math.min(MAX_UPLOAD_BYTES, 6 * 1024 * 1024), files: 1 },
  fileFilter: (req, file, cb) => cb(null, ALLOWED_TYPES.has(file.mimetype)),
});

app.post('/api/me/avatar', requireUser, uploadGuard('avatar', 10), avatarUpload.single('avatar'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'اختار صورة.', code: 'NO_PHOTOS' });
  const clean = images.clean(req.file.buffer);
  if (!clean) return res.status(400).json({ error: 'الملف ده مش صورة (JPG أو PNG أو WebP أو GIF).', code: 'NOT_AN_IMAGE' });
  const stamp = now();
  await run('UPDATE users SET avatar_mime = ?, avatar_data = ?, avatar_updated_at = ? WHERE id = ?', [
    clean.mime,
    clean.data,
    stamp,
    req.user.id,
  ]);
  res.json({ ok: true, avatar_url: `/api/users/${req.user.id}/avatar?v=${encodeURIComponent(stamp)}` });
}));

app.delete('/api/me/avatar', requireUser, wrap(async (req, res) => {
  await run('UPDATE users SET avatar_mime = NULL, avatar_data = NULL, avatar_updated_at = NULL WHERE id = ?', [req.user.id]);
  res.json({ ok: true });
}));

async function sharesAlbum(a, b) {
  if (a === b) return true;
  const row = await get(
    `SELECT 1 AS ok FROM album_members mine
     JOIN album_members theirs ON theirs.album_id = mine.album_id
     WHERE mine.user_id = ? AND theirs.user_id = ? LIMIT 1`,
    [a, b],
  );
  return Boolean(row);
}

/* ------------------------------------------------------------------- tiers */

// The mark on an account: none, gold, diamond.
//
// Diamond is his alone. No endpoint anywhere writes it: the only code that
// sets it is the migration that moved his row off the old flag, so it cannot be
// granted, bought, requested or taken. Gold is his to hand out and take back.
//
// The authority lives here, not in the client: the caller's own row is read
// from the database on every call and the request is refused unless that row
// says diamond. Hiding the control is a courtesy to everyone else, not the
// lock. A second account calling this directly gets a 403.
const GRANTABLE_TIERS = ['gold', 'none'];

app.post('/api/members/:id/tier', requireUser, wrap(async (req, res) => {
  const target = Number(req.params.id);
  const tier = String(req.body?.tier ?? '');

  if (!GRANTABLE_TIERS.includes(tier)) {
    return res.status(400).json({ error: 'الرتبة دي مش بتتوزع.', code: 'TIER_NOT_GRANTABLE' });
  }
  if (!Number.isInteger(target) || target <= 0) {
    return res.status(400).json({ error: 'حساب مش معروف.', code: 'BAD_USER' });
  }

  // read fresh, never from the session copy: the session was made at sign-in
  const me = await get('SELECT id, tier FROM users WHERE id = ?', [req.user.id]);
  if (!me || me.tier !== 'diamond') {
    return res.status(403).json({ error: 'الحاجة دي مش من حقك.', code: 'NOT_YOURS_TO_GIVE' });
  }
  if (Number(me.id) === target) {
    return res.status(403).json({ error: 'رتبتك مش بتتغير من هنا.', code: 'CANNOT_CHANGE_SELF' });
  }

  const row = await get('SELECT id, tier FROM users WHERE id = ?', [target]);
  if (!row) return res.status(404).json({ error: 'مفيش حساب بالرقم ده.', code: 'USER_NOT_FOUND' });
  if ((row.tier || 'none') === 'diamond') {
    // nobody's diamond is his to touch, including another one
    return res.status(403).json({ error: 'الرتبة دي مش بتتغير.', code: 'TIER_LOCKED' });
  }

  // only people he actually shares an album with: an id alone is not a reason
  const shares = await get(
    `SELECT 1 AS ok FROM album_members a
     JOIN album_members b ON b.album_id = a.album_id
     WHERE a.user_id = ? AND b.user_id = ? LIMIT 1`,
    [Number(me.id), target],
  );
  if (!shares) {
    return res.status(403).json({ error: 'الحساب ده مش معاك في ألبوم.', code: 'NOT_A_MEMBER' });
  }

  await run('UPDATE users SET tier = ? WHERE id = ?', [tier, target]);
  res.json({ ok: true, member: { id: target, tier } });
}));

app.get('/api/users/:id/avatar', requireUser, wrap(async (req, res) => {
  const id = Number(req.params.id);
  // A face belongs to the people who share an album with that person, and to
  // nobody else. Sequential ids stop being a directory.
  if (!(await sharesAlbum(req.user.id, id))) {
    return res.status(404).json({ error: 'مفيش صورة.', code: 'PHOTO_NOT_FOUND' });
  }
  const row = await get('SELECT avatar_mime, avatar_data FROM users WHERE id = ?', [id]);
  if (!row || !row.avatar_data) return res.status(404).json({ error: 'مفيش صورة.', code: 'PHOTO_NOT_FOUND' });
  res.setHeader('Content-Type', row.avatar_mime || 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(Buffer.from(row.avatar_data));
}));

/* ------------------------------------------------------------- album cover */

const coverUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Math.min(MAX_UPLOAD_BYTES, 8 * 1024 * 1024), files: 1 },
  fileFilter: (req, file, cb) => cb(null, ALLOWED_TYPES.has(file.mimetype)),
});

app.post('/api/albums/:id/cover', requireUser, uploadGuard('cover', 20), coverUpload.single('cover'), wrap(async (req, res) => {
  const album = await loadAlbum(req, res);
  if (!album) return;
  if (Number(album.owner_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'الغلاف بيتغير من صاحب الألبوم بس.', code: 'NOT_OWNER' });
  }
  if (!req.file) return res.status(400).json({ error: 'اختار صورة.', code: 'NO_PHOTOS' });
  const clean = images.clean(req.file.buffer);
  if (!clean) return res.status(400).json({ error: 'الملف ده مش صورة (JPG أو PNG أو WebP أو GIF).', code: 'NOT_AN_IMAGE' });
  const stamp = now();
  await run(
    `INSERT INTO album_covers (album_id, mime_type, size, data, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(album_id) DO UPDATE SET mime_type = excluded.mime_type, size = excluded.size,
       data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    [Number(album.id), clean.mime, clean.data.length, clean.data, stamp, req.user.id],
  );
  res.json({ ok: true, cover_url: `/api/albums/${Number(album.id)}/cover?v=${encodeURIComponent(stamp)}` });
}));

/* Hiding the cover is the owner's call, like the cover itself. It is stored on
   the album, so it is still on the next time the app opens, on any device. */
app.post('/api/albums/:id/cover-blur', requireUser, wrap(async (req, res) => {
  const album = await loadAlbum(req, res);
  if (!album) return;
  if (Number(album.owner_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'تمويه الغلاف بيتظبط من صاحب الألبوم بس.', code: 'NOT_OWNER' });
  }
  const raw = req.body ? req.body.blur : undefined;
  const on = raw === true || raw === 1 || raw === '1' || raw === 'true' ? 1 : 0;
  await run('UPDATE albums SET cover_blur = ? WHERE id = ?', [on, Number(album.id)]);
  res.json({ ok: true, cover_blur: on });
}));

app.delete('/api/albums/:id/cover', requireUser, wrap(async (req, res) => {
  const album = await loadAlbum(req, res);
  if (!album) return;
  if (Number(album.owner_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'الغلاف بيتغير من صاحب الألبوم بس.', code: 'NOT_OWNER' });
  }
  await run('DELETE FROM album_covers WHERE album_id = ?', [Number(album.id)]);
  res.json({ ok: true });
}));

// Members see the cover; nobody outside the album does.
app.get('/api/albums/:id/cover', requireUser, wrap(async (req, res) => {
  const albumId = Number(req.params.id);
  if (!(await membership(albumId, req.user.id))) {
    return res.status(404).json({ error: 'الألبوم مش موجود.', code: 'ALBUM_NOT_FOUND' });
  }
  const row = await get('SELECT mime_type, data FROM album_covers WHERE album_id = ?', [albumId]);
  if (!row) return res.status(404).json({ error: 'مفيش غلاف.', code: 'PHOTO_NOT_FOUND' });
  res.setHeader('Content-Type', row.mime_type || 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(Buffer.from(row.data));
}));

/* ------------------------------------------------------------------ uploads */

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_FILES_PER_REQUEST },
  fileFilter: (req, file, cb) => cb(null, ALLOWED_TYPES.has(file.mimetype)),
});

app.post(
  '/api/albums/:id/photos',
  requireUser,
  uploadGuard('photo', 120),
  upload.array('photos', MAX_FILES_PER_REQUEST),
  wrap(async (req, res) => {
    const album = await loadAlbum(req, res);
    if (!album) return;

    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ error: 'مفيش صور مرفوعة (JPG أو PNG أو WebP أو GIF).', code: 'NO_PHOTOS' });
    }

    const caption = String(req.body?.caption ?? '').trim().slice(0, 300) || null;
    const created = [];

    const albumUsage = await get(
      'SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM photos WHERE album_id = ?',
      [album.id],
    );
    const userUsage = await get(
      'SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM photos WHERE user_id = ?',
      [req.user.id],
    );
    let albumCount = Number(albumUsage.n);
    let albumBytes = Number(albumUsage.bytes);
    let userCount = Number(userUsage.n);
    let userBytes = Number(userUsage.bytes);

    for (const file of files) {
      // The type comes from the bytes, never from what the client called it.
      const clean = images.clean(file.buffer);
      if (!clean) {
        return res.status(400).json({
          error: `الملف "${file.originalname || 'صورة'}" مش صورة مقروءة (JPG أو PNG أو WebP أو GIF).`,
          code: 'NOT_AN_IMAGE',
        });
      }

      if (albumCount + 1 > ALBUM_MAX_PHOTOS) {
        return res.status(413).json({ error: `الألبوم وصل الحد الأقصى (${ALBUM_MAX_PHOTOS} صورة).`, code: 'ALBUM_QUOTA' });
      }
      if (albumBytes + clean.data.length > ALBUM_MAX_BYTES) {
        return res.status(413).json({ error: 'مساحة الألبوم امتلت. امسح صور قديمة الأول.', code: 'ALBUM_QUOTA' });
      }
      if (userCount + 1 > USER_MAX_PHOTOS) {
        return res.status(413).json({ error: `وصلت الحد الأقصى لصورك (${USER_MAX_PHOTOS} صورة).`, code: 'USER_QUOTA' });
      }
      if (userBytes + clean.data.length > USER_MAX_BYTES) {
        return res.status(413).json({ error: 'مساحتك امتلت. امسح صور قديمة الأول.', code: 'USER_QUOTA' });
      }

      const result = await run(
        `INSERT INTO photos (album_id, user_id, filename, original_name, mime_type, size, caption, created_at, data)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          album.id,
          req.user.id,
          file.originalname || 'photo',
          file.originalname || null,
          clean.mime,
          clean.data.length,
          caption,
          now(),
          clean.data,
        ],
      );
      const id = Number(result.lastInsertRowid);
      albumCount += 1;
      albumBytes += clean.data.length;
      userCount += 1;
      userBytes += clean.data.length;
      created.push({
        id,
        url: `/photos/${id}`,
        caption,
        uploader_id: req.user.id,
        uploader_name: req.user.name,
        created_at: now(),
      });
    }

    res.status(201).json({ photos: created });
  }),
);

app.get('/photos/:id', requireUser, wrap(async (req, res) => {
  const photo = await get('SELECT id, album_id, mime_type, data FROM photos WHERE id = ?', [Number(req.params.id)]);
  if (!photo) return res.status(404).json({ error: 'الصورة مش موجودة.', code: 'PHOTO_NOT_FOUND' });
  if (!(await membership(Number(photo.album_id), req.user.id))) {
    return res.status(403).json({ error: 'مش عضو في الألبوم ده.', code: 'NOT_MEMBER' });
  }

  const bytes = Buffer.from(photo.data);
  res.setHeader('Content-Type', photo.mime_type || 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.setHeader('ETag', `"photo-${Number(photo.id)}"`);
  res.send(bytes);
}));

app.delete('/api/albums/:id/photos/:photoId', requireUser, wrap(async (req, res) => {
  const album = await loadAlbum(req, res);
  if (!album) return;

  const photo = await get('SELECT id, user_id FROM photos WHERE id = ? AND album_id = ?', [
    Number(req.params.photoId),
    album.id,
  ]);
  if (!photo) return res.status(404).json({ error: 'الصورة مش موجودة.', code: 'PHOTO_NOT_FOUND' });
  if (Number(photo.user_id) !== req.user.id && album.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'مش مسموح تمسح الصورة دي.', code: 'PHOTO_DELETE_FORBIDDEN' });
  }

  await run('DELETE FROM photos WHERE id = ?', [Number(photo.id)]);
  res.json({ ok: true });
}));

app.delete('/api/albums/:id', requireUser, wrap(async (req, res) => {
  const album = await loadAlbum(req, res);
  if (!album) return;
  if (album.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'صاحب الألبوم بس اللي يقدر يمسحه.', code: 'ALBUM_DELETE_FORBIDDEN' });
  }

  await run('DELETE FROM photos WHERE album_id = ?', [album.id]);
  await run('DELETE FROM album_members WHERE album_id = ?', [album.id]);
  await run('DELETE FROM invites WHERE album_id = ?', [album.id]);
  await run('DELETE FROM albums WHERE id = ?', [album.id]);
  res.json({ ok: true });
}));

/* ------------------------------------------------------------------- static */

app.get('/api/health', wrap(async (req, res) => {
  await get('SELECT 1 AS ok');
  res.json({ ok: true });
}));

app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0, etag: true, index: false }));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/photos/')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

/* ------------------------------------------------------------------- errors */

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: `الصورة أكبر من ${MAX_UPLOAD_MB} ميجا.`, code: 'TOO_LARGE' });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: `أقصى عدد صور في المرة ${MAX_FILES_PER_REQUEST}.`, code: 'TOO_MANY_FILES' });
    }
    return res.status(400).json({ error: 'مش قادر أرفع الملفات دي.', code: 'UPLOAD_FAILED' });
  }
  // Body parser: a malformed body is the caller's mistake, not ours.
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'الطلب أكبر من المسموح.', code: 'TOO_LARGE' });
  }
  if (err && (err.type === 'entity.parse.failed' || err.type === 'encoding.unsupported')) {
    return res.status(400).json({ error: 'الطلب مش مظبوط.', code: 'BAD_REQUEST' });
  }
  if (err && err.status && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: 'الطلب مش مظبوط.', code: 'BAD_REQUEST' });
  }
  console.error(err);
  res.status(500).json({ error: 'حصل خطأ عندنا، جرب تاني.', code: 'SERVER_ERROR' });
});

module.exports = app;

if (require.main === module) {
  ensureReady()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`\n  ذكرياتنا شغالة على http://localhost:${PORT}\n`);
      });
    })
    .catch((error) => {
      console.error('failed to start', error);
      process.exit(1);
    });
}
