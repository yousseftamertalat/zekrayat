'use strict';

const crypto = require('node:crypto');
const { get, run } = require('./db');

const SESSION_DAYS = 30;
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
  if (value.length < 10) return 'الباسورد لازم ١٠ حروف أو أكتر.';
  if (new Set(value).size < 4) return 'الباسورد سهل قوي، خليه أصعب شوية.';
  if (COMMON.has(value.toLowerCase())) return 'الباسورد ده مشهور قوي، اختار واحد تاني.';
  if (/^\d+$/.test(value)) return 'متخليش الباسورد أرقام بس.';
  return null;
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await run(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    [token, userId, created.toISOString(), expires.toISOString()],
  );
  return token;
}

async function getUserBySession(token) {
  if (!token) return null;
  const row = await get(
    `SELECT u.id, u.name, u.email, u.avatar_updated_at, s.expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ?`,
    [token],
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await run('DELETE FROM sessions WHERE token = ?', [token]);
    return null;
  }
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    avatar_url: row.avatar_updated_at ? `/api/users/${Number(row.id)}/avatar?v=${encodeURIComponent(row.avatar_updated_at)}` : null,
  };
}

async function destroySession(token) {
  if (token) await run('DELETE FROM sessions WHERE token = ?', [token]);
}

module.exports = {
  SESSION_DAYS,
  hashPassword,
  verifyPassword,
  needsRehash,
  passwordProblem,
  createSession,
  getUserBySession,
  destroySession,
};
