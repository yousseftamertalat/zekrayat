'use strict';

const crypto = require('node:crypto');
const { all, get, run } = require('./db');

// A session is good for a week of not being used. Every request inside the last
// two days of that window pushes it back out, so someone who uses the app keeps
// their session and a stolen one dies within a week of the thief going quiet.
const SESSION_DAYS = 7;
const RENEW_BELOW_MS = 2 * 24 * 60 * 60 * 1000;
const TOUCH_EVERY_MS = 60 * 60 * 1000;
const KEY_LENGTH = 64;

/**
 * Password hashing: scrypt, run off the main thread.
 *
 * scryptSync blocks the event loop for the whole cost of the hash, which turns
 * every login into a way to stall the server. The async form hands the work to
 * the thread pool instead, so the cost buys resistance to guessing without
 * becoming a denial of service.
 *
 * Cost is N=32768, r=8, p=1 (about 32 MB per hash). Stored as
 * `scrypt2:<salt>:<hash>`. Hashes written by the older code (`scrypt:<salt>:<hash>`,
 * node's default cost) still verify, and are upgraded on the next good login.
 */
const PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function scrypt(password, salt, length, params) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(String(password), salt, length, params, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, KEY_LENGTH, PARAMS);
  return `scrypt2:${salt}:${derived.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const parts = String(stored || '').split(':');
  const scheme = parts[0];
  const salt = parts[1];
  const hash = parts[2];
  if (!salt || !hash) return false;
  let expected;
  try {
    expected = Buffer.from(hash, 'hex');
  } catch {
    return false;
  }
  if (!expected.length) return false;
  if (scheme === 'scrypt2') {
    const actual = await scrypt(password, salt, expected.length, PARAMS);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }
  if (scheme === 'scrypt') {
    const actual = await scrypt(password, salt, expected.length, undefined);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }
  return false;
}

/** True when the stored hash was written by an older, cheaper scheme. */
function needsRehash(stored) {
  return !String(stored || '').startsWith('scrypt2:');
}

// Ten characters, something other than one repeated character, and not the
// handful of passwords that show up at the top of every breach list.
const COMMON = new Set([
  'password', 'password1', 'password123', 'passw0rd', '123456789', '1234567890',
  '12345678', 'qwertyuiop', 'qwerty123', 'iloveyou', 'welcome1', 'admin123',
  'letmein1', 'football', 'baseball', 'sunshine', 'princess', 'dragon123',
  'zekrayat', 'zekrayat1', 'zekrayat123', 'moments123', 'photos1234',
]);

function passwordProblem(password) {
  const value = String(password ?? '');
  if (value.length < 12) return 'الباسورد لازم ١٢ حرف أو أكتر.';
  if (new Set(value).size < 4) return 'الباسورد سهل قوي، خليه أصعب شوية.';
  if (COMMON.has(value.toLowerCase())) return 'الباسورد ده مشهور قوي، اختار واحد تاني.';
  if (/^\d+$/.test(value)) return 'متخليش الباسورد أرقام بس.';
  return null;
}


async function getUserBySession(token) {
  if (!token) return null;
  const row = await get(
    `SELECT u.id, u.name, u.email, u.avatar_updated_at, u.unlimited_invites, u.tier, s.expires_at, s.last_seen, s.sid
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ?`,
    [token],
  );
  if (!row) return null;
  const at = Date.now();
  if (new Date(row.expires_at).getTime() < at) {
    await run('DELETE FROM sessions WHERE token = ?', [token]);
    return null;
  }
  const renew = new Date(row.expires_at).getTime() - at < RENEW_BELOW_MS;
  const patches = [];
  if (!row.sid) patches.push(run('UPDATE sessions SET sid = ? WHERE token = ?', [newSid(), token]));
  if (renew) {
    const next = new Date(at + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    patches.push(run('UPDATE sessions SET expires_at = ?, last_seen = ? WHERE token = ?', [next, new Date(at).toISOString(), token]));
  } else if (!row.last_seen || at - new Date(row.last_seen).getTime() > TOUCH_EVERY_MS) {
    patches.push(run('UPDATE sessions SET last_seen = ? WHERE token = ?', [new Date(at).toISOString(), token]));
  }
  if (patches.length) await Promise.all(patches);
  return {
    renew,
    user: {
      id: Number(row.id),
      name: row.name,
      email: row.email,
      avatar_url: row.avatar_updated_at ? `/api/users/${Number(row.id)}/avatar?v=${encodeURIComponent(row.avatar_updated_at)}` : null,
      unlimited_invites: Number(row.unlimited_invites) === 1,
      tier: row.tier || 'none',
    },
  };
}

const newSid = () => crypto.randomBytes(9).toString('base64url');

// "iPhone · Safari" rather than a user-agent string: the list is for a person
// deciding which of their own devices to sign out.
function deviceLabel(ua = '') {
  const s = String(ua);
  const os = /iPhone|iPod/.test(s) ? 'iPhone'
    : /iPad/.test(s) ? 'iPad'
    : /Android/.test(s) ? 'Android'
    : /Windows/.test(s) ? 'Windows'
    : /Macintosh|Mac OS X/.test(s) ? 'Mac'
    : /Linux/.test(s) ? 'Linux'
    : '';
  const br = /Edg\//.test(s) ? 'Edge'
    : /OPR\//.test(s) ? 'Opera'
    : /Chrome\//.test(s) ? 'Chrome'
    : /Firefox\//.test(s) ? 'Firefox'
    : /Safari\//.test(s) ? 'Safari'
    : '';
  // Nothing readable in the agent string is not "another browser": it is just a
  // browser, and the caller words it.
  return [os, br].filter(Boolean).join(' · ');
}

async function listSessions(userId, currentToken) {
  const rows = await all(
    `SELECT token, sid, created_at, last_seen, expires_at, user_agent
     FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY COALESCE(last_seen, created_at) DESC`,
    [userId, new Date().toISOString()],
  );
  return rows.map((r) => ({
    id: r.sid || null,
    device: deviceLabel(r.user_agent),
    created_at: r.created_at,
    last_seen: r.last_seen || r.created_at,
    current: r.token === currentToken,
  }));
}

async function revokeSession(userId, sid) {
  return run('DELETE FROM sessions WHERE user_id = ? AND sid = ?', [userId, sid]);
}

async function revokeOtherSessions(userId, keepToken) {
  return run('DELETE FROM sessions WHERE user_id = ? AND token != ?', [userId, keepToken]);
}

async function createSession(userId, userAgent) {
  const token = crypto.randomBytes(32).toString('base64url');
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await run(
    'INSERT INTO sessions (token, sid, user_id, created_at, expires_at, last_seen, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [token, newSid(), userId, created.toISOString(), expires.toISOString(), created.toISOString(), String(userAgent || '').slice(0, 200)],
  );
  return token;
}

async function destroySession(token) {
  if (token) await run('DELETE FROM sessions WHERE token = ?', [token]);
}

module.exports = {
  SESSION_DAYS,
  listSessions,
  revokeSession,
  revokeOtherSessions,
  deviceLabel,
  hashPassword,
  verifyPassword,
  needsRehash,
  passwordProblem,
  createSession,
  getUserBySession,
  destroySession,
};
