'use strict';

/**
 * One storage layer for both local use and the cloud.
 *
 * - Locally it opens a SQLite file under ./data (nothing to install).
 * - In production it points at Turso (libSQL) when TURSO_DATABASE_URL is set,
 *   so the app itself can run on a host with no persistent disk.
 *
 * Photos live in the database as blobs: one durable store, no object-storage
 * account, and a redeploy cannot lose them.
 */

const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@libsql/client');

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');

const remoteUrl = process.env.TURSO_DATABASE_URL;
const url = remoteUrl || `file:${path.join(DATA_DIR, 'moments.db')}`;

if (!remoteUrl) fs.mkdirSync(DATA_DIR, { recursive: true });

const client = createClient({
  url,
  authToken: process.env.TURSO_AUTH_TOKEN || undefined,
});

const isRemote = Boolean(remoteUrl);

async function all(sql, args = []) {
  const result = await client.execute({ sql, args });
  return result.rows;
}

async function get(sql, args = []) {
  const rows = await all(sql, args);
  return rows[0] || null;
}

async function run(sql, args = []) {
  return client.execute({ sql, args });
}

async function init() {
  await client.execute('PRAGMA journal_mode = WAL').catch(() => {});
  await client.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      name          TEXT NOT NULL,
      email         TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at    TEXT NOT NULL
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS sessions (
      token      TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    )
  `);
  await client.execute('CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)');
  await client.execute(`
    CREATE TABLE IF NOT EXISTS albums (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      description TEXT,
      owner_id    INTEGER NOT NULL,
      created_at  TEXT NOT NULL
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS album_members (
      album_id  INTEGER NOT NULL,
      user_id   INTEGER NOT NULL,
      role      TEXT NOT NULL DEFAULT 'member',
      joined_at TEXT NOT NULL,
      PRIMARY KEY (album_id, user_id)
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS invites (
      album_id   INTEGER NOT NULL,
      email      TEXT NOT NULL,
      invited_by INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (album_id, email)
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS photos (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      album_id      INTEGER NOT NULL,
      user_id       INTEGER NOT NULL,
      filename      TEXT NOT NULL,
      original_name TEXT,
      mime_type     TEXT NOT NULL,
      size          INTEGER NOT NULL,
      caption       TEXT,
      created_at    TEXT NOT NULL,
      data          BLOB NOT NULL
    )
  `);
  await client.execute('CREATE INDEX IF NOT EXISTS photos_album ON photos(album_id, created_at DESC)');
  await client.execute(`
    CREATE TABLE IF NOT EXISTS album_covers (
      album_id   INTEGER PRIMARY KEY,
      mime_type  TEXT NOT NULL,
      size       INTEGER NOT NULL,
      data       BLOB NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by INTEGER
    )
  `);

  // migrations (safe to run on every boot)
  for (const statement of [
    "ALTER TABLE invites ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'",
    'ALTER TABLE invites ADD COLUMN responded_at TEXT',
    'ALTER TABLE users ADD COLUMN avatar_mime TEXT',
    'ALTER TABLE users ADD COLUMN avatar_data BLOB',
    'ALTER TABLE users ADD COLUMN avatar_updated_at TEXT',
    // Some accounts are trusted with more invitations than the default cap. It
    // is a flag on the account, not an email in the code, so granting it later
    // is a data change rather than a deploy.
    'ALTER TABLE users ADD COLUMN unlimited_invites INTEGER NOT NULL DEFAULT 0',
    // A premium account wears a diamond frame around its photo wherever the
    // photo appears. A flag on the row, for the same reason: granting it is a
    // data change, not a deploy.
    'ALTER TABLE users ADD COLUMN premium INTEGER NOT NULL DEFAULT 0',
    // The mark on an account is a tier now, not a flag: none, gold or diamond.
    // Diamond is his alone and no endpoint writes it; gold is his to hand out.
    "ALTER TABLE users ADD COLUMN tier TEXT NOT NULL DEFAULT 'none'",
    'ALTER TABLE sessions ADD COLUMN sid TEXT',
    'ALTER TABLE sessions ADD COLUMN last_seen TEXT',
    'ALTER TABLE sessions ADD COLUMN user_agent TEXT',
    // An album can hide its own cover: blurred on every surface where the album
    // is shown, so somebody holding the phone cannot see the family photos on
    // its face. A setting of the album, so it survives closing the app.
    'ALTER TABLE albums ADD COLUMN cover_blur INTEGER NOT NULL DEFAULT 0',
  ]) {
    try {
      await client.execute(statement);
    } catch {
      /* column already there */
    }
  }
  // The old boolean becomes the top tier, so nothing that was already marked
  // loses its mark when the column changes shape.
  await client.execute("UPDATE users SET tier = 'diamond' WHERE premium = 1 AND tier = 'none'");
  await client.execute('CREATE INDEX IF NOT EXISTS invites_email ON invites(email, status)');

  // Login and signup counters. A table of their own so the throttle state is
  // shared by every instance instead of dying with one process.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS auth_throttle (
      key          TEXT PRIMARY KEY,
      fails        INTEGER NOT NULL DEFAULT 0,
      first_at     TEXT NOT NULL,
      last_at      TEXT NOT NULL,
      locked_until TEXT
    )
  `);
  await client.execute('CREATE INDEX IF NOT EXISTS auth_throttle_last ON auth_throttle(last_at)');

  // Invitations are links, not addresses. A member mints a token, hands the
  // link over however they like, and the token is the only authority: single
  // use, expiring, revocable, and worthless to anyone who pre-registers an
  // address they do not own.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS invite_links (
      token      TEXT PRIMARY KEY,
      album_id   INTEGER NOT NULL,
      created_by INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_by    INTEGER,
      used_at    TEXT,
      revoked_at TEXT
    )
  `);
  await client.execute('CREATE INDEX IF NOT EXISTS invite_links_album ON invite_links(album_id, created_by)');

  // Confirming an address is a claim by the person who owns the inbox, kept in
  // its own table so no row in users has to change and nothing about an
  // existing account is rewritten. A row with used_at set is the confirmation.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS email_verifications (
      token      TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL,
      email      TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at    TEXT
    )
  `);
  await client.execute('CREATE INDEX IF NOT EXISTS email_verifications_user ON email_verifications(user_id, used_at)');
}

module.exports = { client, all, get, run, init, DATA_DIR, isRemote, url };
