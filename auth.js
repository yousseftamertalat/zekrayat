'use strict';

const crypto = require('node:crypto');
const { get, run } = require('./db');

const SESSION_DAYS = 30;
const KEY_LENGTH = 64;

// scrypt with a random per-user salt, stored as `scrypt:<salt>:<hash>`
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, KEY_LENGTH).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored || '').split(':');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(String(password), salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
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
  createSession,
  getUserBySession,
  destroySession,
};
