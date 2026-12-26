# ذكرياتنا · Moments

ألبومات صور مشتركة بين الأصحاب والزمايل. كل واحد عنده حسابه، وبعد كده يعملوا ألبوم واحد يرفعوا فيه صورهم وذكرياتهم — وكل صورة مكتوب تحتها مين اللي ضافها وإمتى.

A small, working shared photo-album app: individual accounts, shared albums, photo uploads, and a gallery that shows who added what and when. Node + Express + libSQL (SQLite locally, Turso in production), no build step, one command to run.

---

## Quick start

```bash
npm install
npm start
```

Open <http://localhost:3000>. That's it — a SQLite file is created under `./data` on first run, and the photos are stored inside it, so the whole app is one file plus the code.

Requirements: **Node.js 20+** (22 recommended).

| Command | What it does |
| --- | --- |
| `npm start` | Runs the server on port 3000 (or `$PORT`) |
| `npm run dev` | Same, but restarts when files change |
| `npm test` | Spins up a throwaway server and tests the API end to end |

## What it does

- **Accounts** — sign up / log in with email + password. Passwords are hashed with `scrypt` and a random per-user salt; sessions are random 256-bit tokens in an `HttpOnly`, `SameSite=Lax` cookie, stored server-side so they can be revoked.
- **Albums** — create one with a name and an optional description; the creator becomes its owner.
- **Invites** — invite a classmate by email. If they already have an account they join immediately; if not, the invite is stored and the album is waiting for them the moment they sign up.
- **Uploads** — drop in several photos at once (JPG / PNG / WebP / GIF, 12 MB each, 10 per request) with an optional caption, with a live progress bar.
- **Gallery** — newest first, with the uploader's name and a relative timestamp under every photo ("أضافها يوسف · منذ ساعتين"). Click a photo for a full-size view.
- **Deleting** — uploaders can delete their own photos; the album owner can delete any photo or the whole album.
- **Mobile-friendly** — the layout is responsive and the UI is RTL Arabic.

## Stack, and why

**Node.js + Express + libSQL (SQLite), with a vanilla-JS front end.**

- One `npm install`, one `npm start`, no bundler, no framework, no build step — easy to read, easy to hand to a classmate, easy to run on a free host.
- libSQL is SQLite: locally it opens a file, so there is no database server to install. In production the same code points at Turso, a hosted SQLite, by setting two environment variables. Same SQL, no rewrite.
- Photos are stored in the database as blobs rather than on the server's disk. That sounds unusual, but it means the app has no filesystem state at all: a host can restart, redeploy or scale it and nothing is lost. On a free host with no persistent disk that is the difference between "your photos survive" and "your photos vanish overnight".
- The front end is plain HTML/CSS/JS, so there is nothing between the code and what the browser does.

## Project structure

```
server.js          Express app: routes, upload handling, static files
db.js              Database connection + schema (SQLite file locally, Turso in production)
auth.js            Password hashing, sessions
public/            The client (index.html, app.js, styles.css)
test/api.test.js   End-to-end API test (node:test, no extra deps)
render.yaml        Deploy config for Render
data/              Created at runtime for the local SQLite file (git-ignored)
```

## API

| Method | Path | What it does |
| --- | --- | --- |
| `POST` | `/api/auth/signup` | `{ name, email, password }` → creates the account and signs in |
| `POST` | `/api/auth/login` | `{ email, password }` → signs in |
| `POST` | `/api/auth/logout` | Ends the session |
| `GET` | `/api/me` | The signed-in user, or `null` |
| `GET` | `/api/albums` | Albums you belong to, with photo/member counts and a cover |
| `POST` | `/api/albums` | `{ name, description? }` → creates an album |
| `GET` | `/api/albums/:id` | Album, members, pending invites, photos |
| `POST` | `/api/albums/:id/invite` | `{ email }` → adds a member or stores an invite |
| `POST` | `/api/albums/:id/photos` | `multipart/form-data`: `photos` (1–12 files), `caption?` |
| `DELETE` | `/api/albums/:id/photos/:photoId` | Uploader or album owner only |
| `DELETE` | `/api/albums/:id` | Album owner only |
| `GET` | `/photos/:id` | The image bytes, for album members only |

## Data model

```
users(id, name, email UNIQUE, password_hash, created_at)
sessions(token PK, user_id, created_at, expires_at)
albums(id, name, description, owner_id, created_at)
album_members(album_id, user_id, role, joined_at)      -- composite PK
invites(album_id, email, invited_by, created_at)       -- composite PK
photos(id, album_id, user_id, filename, original_name, mime_type, size, caption, created_at, data BLOB)
```

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `DATA_DIR` | `./data` | Where the local SQLite file lives (ignored when `TURSO_DATABASE_URL` is set) |
| `TURSO_DATABASE_URL` | — | `libsql://…` URL of a hosted database; leave empty to use the local file |
| `TURSO_AUTH_TOKEN` | — | Token for that database |
| `COOKIE_SECURE` | `false` | Set to `true` when served over HTTPS |

## Deploying

The app keeps no state on the server — accounts, albums and the photos themselves all live in the database — so any host that can run Node works, and nothing needs a disk.

1. **Database.** Create a free Turso database: `turso db create zekrayat`, then `turso db show zekrayat --url` and `turso db tokens create zekrayat`.
2. **Host.** Two shapes are included:
   - **Vercel** — `vercel.json` and `api/index.js` wrap the same Express app as a serverless function:
     ```bash
     npx vercel deploy --prod
     ```
     Set `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `COOKIE_SECURE=true` and **`MAX_UPLOAD_MB=4`** (Vercel refuses request bodies over 4.5 MB, so the per-photo cap has to come down on that host).
   - **Render** — `render.yaml` describes a free web service; add the same env vars, leaving `MAX_UPLOAD_MB` unset for the default 12 MB.
3. **Local** stays as it was: `npm start` with no env vars at all.

What a real deployment would still need (v1 keeps it simple on purpose):

- **Thumbnails** — galleries currently download the full-size image; a 480px version generated at upload would make big albums much faster on a phone.
- **Email delivery** for invites, so a classmate actually gets a link instead of relying on you telling them to sign up with the same address.
- **Backups** — `turso db shell zekrayat .dump` on a schedule, or Turso's point-in-time restore on a paid plan.
- Rate limiting on signup and upload, password reset, and a migration tool once the schema starts changing.
- A size cap per album (or a CDN in front of `/photos/:id`) if the albums grow past the free 5 GB.

## License

MIT — use it, change it, ship it.
