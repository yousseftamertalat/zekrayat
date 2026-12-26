'use strict';

/**
 * Login and signup throttling that survives a restart.
 *
 * Two separate buckets, because they answer different questions:
 *   acct:<email>  how many times this one account has been guessed at
 *   ip:<client>   how many times this one client has guessed at anything
 *
 * The account bucket is the one that matters: it is the only thing a lockout
 * weapon cannot exploit, because a correct password always gets through. The
 * IP bucket stops one machine from walking a list of accounts, and the signup
 * bucket stops one machine from filling the database with accounts.
 *
 * Counters live in the database, not in process memory, so a cold serverless
 * instance inherits the state instead of starting from zero.
 */

const { get, run } = require('./db');

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// An account may be wrong this many times before the first pause.
const ACCOUNT_FREE = 5;
const ACCOUNT_BASE_S = 30;
const ACCOUNT_MAX_S = 15 * 60;

// One client may be wrong this many times in an hour before it is paused. The
// window is an hour and the allowance is generous on purpose: a class signing
// in from one campus network is one address, and it should not lock itself out.
const IP_FREE = 50;
const IP_WINDOW_MS = 60 * 60 * 1000;
const IP_LOCK_S = 10 * 60;

// New accounts per client per hour. Enough for a class arriving together,
// nowhere near enough for a script filling the database.
const SIGNUP_FREE = 12;

const now = () => Date.now();

/**
 * The address we throttle on. The host puts the address it saw at the end of
 * x-forwarded-for, so the last entry is the one a client cannot choose.
 */
function clientIp(req) {
  const header = req.headers['x-forwarded-for'];
  if (typeof header === 'string' && header.trim()) {
    const parts = header.split(',').map((part) => part.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

async function readRow(key) {
  return get('SELECT key, fails, first_at, last_at, locked_until FROM auth_throttle WHERE key = ?', [key]);
}

/** Seconds left on a pause, 0 when there is none. */
async function lockRemaining(key) {
  const row = await readRow(key);
  if (!row || !row.locked_until) return 0;
  const left = new Date(row.locked_until).getTime() - now();
  return left > 0 ? Math.ceil(left / 1000) : 0;
}

/** Count one event, starting a fresh window when the last one has aged out. */
async function record(key, windowMs) {
  const row = await readRow(key);
  const stale = !row || now() - new Date(row.last_at).getTime() > windowMs;
  const fails = stale ? 1 : Number(row.fails) + 1;
  const stamp = new Date(now()).toISOString();
  await run(
    `INSERT INTO auth_throttle (key, fails, first_at, last_at, locked_until)
     VALUES (?, ?, ?, ?, NULL)
     ON CONFLICT(key) DO UPDATE SET
       fails = excluded.fails,
       first_at = excluded.first_at,
       last_at = excluded.last_at,
       locked_until = CASE WHEN ? THEN NULL ELSE auth_throttle.locked_until END`,
    [key, fails, stale ? stamp : row.first_at, stamp, stale ? 1 : 0],
  );
  return fails;
}

async function setLock(key, seconds) {
  const until = new Date(now() + seconds * 1000).toISOString();
  const row = await readRow(key);
  if (!row) {
    const stamp = new Date(now()).toISOString();
    await run(
      'INSERT INTO auth_throttle (key, fails, first_at, last_at, locked_until) VALUES (?, 0, ?, ?, ?)',
      [key, stamp, stamp, until],
    );
    return;
  }
  await run('UPDATE auth_throttle SET locked_until = ? WHERE key = ?', [until, key]);
}

async function reset(key) {
  await run('DELETE FROM auth_throttle WHERE key = ?', [key]);
}

/** 30s, 60s, 2m, 4m ... capped. */
function backoffSeconds(fails) {
  const step = Math.max(0, fails - ACCOUNT_FREE - 1);
  return Math.min(ACCOUNT_BASE_S * 2 ** Math.min(step, 10), ACCOUNT_MAX_S);
}

async function signupAllowed(ip) {
  const key = `signup:${ip}`;
  const count = await record(key, HOUR_MS);
  if (count > SIGNUP_FREE) {
    await setLock(key, HOUR_MS / 1000);
    return false;
  }
  return true;
}

/** Housekeeping: drop counters nobody has touched in a week. */
async function sweep() {
  await run("DELETE FROM auth_throttle WHERE last_at < ?", [new Date(now() - 7 * DAY_MS).toISOString()]);
}

module.exports = {
  clientIp,
  lockRemaining,
  record,
  setLock,
  reset,
  backoffSeconds,
  signupAllowed,
  sweep,
  ACCOUNT_FREE,
  IP_FREE,
  IP_WINDOW_MS,
  IP_LOCK_S,
  DAY_MS,
  HOUR_MS,
};
