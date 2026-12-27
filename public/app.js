'use strict';

/* ============================================================================
   ذكرياتنا — client
   Plain ES2020, no build step. Renders the app shell, talks to /api/*.
   ========================================================================== */

const root = document.getElementById('app');
const toastEl = document.getElementById('toast');

const state = {
  user: null,
  limits: { maxUploadMb: 12 },
  albums: [],
  invites: [],
  album: null,
  view: 'loading', // loading | auth | albums | album
  authMode: 'login',
  sheet: null, // { type: 'new-album' | 'invite' | 'upload' | 'account' | 'confirm', ... }
  drawer: false, // the account panel that comes in from the avatar's edge
  lightbox: null, // { index }
  crop: null, // { src, w, h, zoom, x, y } the photo being framed before it is saved
  member: null, // { id } the profile card for one member, over whatever opened it
  files: [],
  busy: false,
  emailVerified: false,
  verificationRequired: false,
  sessions: null,
};

/* ------------------------------------------------------------------ utils */

const AR = (n) => Number(n).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));

/** The stone a marked account carries: a brilliant cut, cool and bright for
 *  diamond, warmed for gold. One shape, so the two tiers read as one family. */
const GEM = `
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path class="gem-body" d="M7 3.4h10l4.2 6.1L12 21 2.8 9.5z" />
    <path class="gem-table" d="M7 3.4h10l2.1 3.1H4.9z" />
    <path class="gem-lines" d="M4.9 6.5h14.2M7 3.4l5 3.1 5-3.1M12 6.5V21" />
  </svg>`;

/** The gold tier's mark is its own symbol, not the stone in another metal: a
 *  bullion bar at a slight angle, a bright top face over a warmer front. */
const INGOT = `
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path class="bar-top" d="M4.6 8.6 9.2 4.6H21.2L16.6 8.6Z" />
    <path class="bar-face" d="M4.6 8.6H16.6L19 17.8H2.2Z" />
    <path class="bar-edge" d="M4.6 8.6H16.6" />
  </svg>`;

const initial = (name) => (String(name || '?').trim().charAt(0) || '?').toUpperCase();

/** A quiet, stable colour per person — variety without the candy. */
/** One avatar everywhere: their photo when they set one, the tinted initial when they have not. */
function avatarHtml(person, cls = '') {
  const name = (person && person.name) || '';
  const url = person && person.avatar_url;
  // The mark is a tier, not a flag: none, gold or diamond. Diamond is his alone
  // and no screen can hand it out; gold is his to give. Both wear the same ring
  // and the same corner stone, in a different metal.
  const tier = ['gold', 'diamond'].includes(String((person && person.tier) || 'none'))
    ? String(person.tier)
    : 'none';
  const classes = `avatar${cls ? ' ' + cls : ''}${tier === 'none' ? '' : ` marked ${tier}`}`;
  const badge = tier === 'none' ? '' : `<span class="avatar-badge" aria-hidden="true">${tier === 'gold' ? INGOT : GEM}</span>`;
  // One wrapper owns the shape, the frame and the size; the photo or the
  // initial sits inside it. That way a frame can be drawn around either.
  const inner = url
    ? `<img class="avatar-img" src="${esc(url)}" alt="${esc(name)}" />`
    : `<span class="avatar-initial">${esc(initial(name))}</span>`;
  return `<span class="${classes}"${url ? '' : ` style="${avatarStyle(name)}"`}>${inner}${badge}</span>`;
}

function avatarStyle(name) {
  let hue = 0;
  for (const ch of String(name || '?')) hue = (hue * 31 + ch.codePointAt(0)) % 360;
  const light = document.documentElement.dataset.theme === 'light';
  return light
    ? `background:hsl(${hue} 58% 92%);color:hsl(${hue} 44% 32%);border-color:hsl(${hue} 40% 84%)`
    : `background:hsl(${hue} 26% 19%);color:hsl(${hue} 58% 82%);border-color:hsl(${hue} 26% 28%)`;
}

const locale = () => (lang === 'ar' ? 'ar-EG' : 'en-GB');
const fmtCache = new Map();
function fmt(kind, options) {
  const key = `${locale()}|${kind}`;
  if (!fmtCache.has(key)) {
    fmtCache.set(key, kind === 'relative' ? new Intl.RelativeTimeFormat(locale(), options) : new Intl.DateTimeFormat(locale(), options));
  }
  return fmtCache.get(key);
}
const relative = { format: (value, unit) => fmt('relative', { numeric: 'auto' }).format(value, unit) };
const dateFmt = { format: (date) => fmt('date', { day: 'numeric', month: 'long' }).format(date) };
const dateTimeFmt = { format: (date) => fmt('datetime', { dateStyle: 'medium', timeStyle: 'short' }).format(date) };

function timeAgo(iso) {
  const diff = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(diff);
  if (abs < 45) return t('time.now');
  if (abs < 3600) return relative.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return relative.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return relative.format(Math.round(diff / 86400), 'day');
  return dateFmt.format(new Date(iso));
}

const fullDate = (iso) => dateTimeFmt.format(new Date(iso));

// The address people are sent to. The app, not this deployment.
const APP_URL = 'https://zekrayat-seven.vercel.app';

const ICONS = {
  camera: '<path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.15a1 1 0 0 0 .83-.45l.72-1.07A1 1 0 0 1 9.03 4h5.94a1 1 0 0 1 .83.48l.72 1.07A1 1 0 0 0 17.35 6h1.15A2.5 2.5 0 0 1 21 8.5v9A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-9Z"/><circle cx="12" cy="13" r="3.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v2.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V16"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.6" cy="9.6" r="1.6"/><path d="m4 17.5 4.4-4.4a2 2 0 0 1 2.8 0L20 21"/>',
  images: '<rect x="7" y="3" width="14" height="14" rx="3"/><path d="M17 21H6a3 3 0 0 1-3-3V8"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4.2 7.2 6.9 5.1a1.5 1.5 0 0 0 1.8 0l6.9-5.1"/>',
  chevronRight: '<path d="m9 5 7 7-7 7"/>',
  chevronLeft: '<path d="m15 5-7 7 7 7"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  logout: '<path d="M15 17l5-5-5-5"/><path d="M20 12H9"/><path d="M13 4H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h6"/>',
  user: '<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  check: '<path d="m5 13 4 4L19 7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
  share: '<path d="M12 15V3"/><path d="m8 7 4-4 4 4"/><path d="M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z"/>',
  link: '<path d="M10.5 13.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5l-1 1"/><path d="M13.5 10.5a3.5 3.5 0 0 0-5 0L6 13a3.5 3.5 0 0 0 5 5l1-1"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="3"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
};

function icon(name, cls = '') {
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

/* -------------------------------------------------------------------- api */

async function api(path, options = {}) {
  let res;
  try {
    res = await fetch(path, { credentials: 'same-origin', ...options });
  } catch (networkError) {
    setOffline(true);
    const error = new Error(t('err.offline'));
    error.offline = true;
    throw error;
  }
  let data = null;
  if ((res.headers.get('content-type') || '').includes('application/json')) {
    data = await res.json().catch(() => null);
  }
  // the service worker answers API calls with { offline: true } when the network is gone
  if (data && data.offline) setOffline(true);
  else if (res.ok) setOffline(false);
  if (!res.ok) {
    const error = new Error(serverMessage(data));
    error.status = res.status;
    // the code is what lets a caller tell "used" from "expired" from "gone"
    error.code = (data && data.code) || null;
    throw error;
  }
  return data;
}

let toastTimer;
function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
}

/**
 * The API answers errors with a stable code plus Arabic text. The code wins,
 * so an English screen never shows an Arabic sentence.
 */
function serverMessage(data) {
  if (data && data.code && (I18N[lang][`server.${data.code}`] || I18N.ar[`server.${data.code}`])) {
    return t(`server.${data.code}`);
  }
  return (data && data.error) || t('err.generic');
}

/* ---------------------------------------------------------------- markup */

function appbar() {
  return `
    <header class="appbar">
      <a class="wordmark" href="#/" aria-label="${t('app.name')}">
        <img class="brand-mark" src="/icons/logo-mark.png" alt="" width="26" height="26" />
        <span>${t('app.name')}</span>
      </a>
      <span class="spacer"></span>
      <div class="appbar-actions">
        ${state.invites.length ? `
          <button class="btn-icon badge-wrap" data-action="invites" aria-label="${t('invites.title')}">
            ${icon('mail')}
            <span class="badge">${AR(state.invites.length)}</span>
          </button>` : ''}
        <button class="btn-icon" data-action="account" aria-label="${t('sheet.account.title')}">
          ${avatarHtml(state.user)}
        </button>
      </div>
    </header>
  `;
}

function viewAuth() {
  const signup = state.authMode === 'signup';
  const light = document.documentElement.dataset.theme === 'light';
  const arrow = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>';
  const sun = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4L17 7M7 17l-1.6 1.6"/></svg>';
  const moon = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.8 6.8 0 0 0 10.5 10.5Z"/></svg>';

  return `
    <div class="auth">
      <div class="auth-card view">
        <div class="charhero cover-depth">
          <div class="top">
            <div class="chip">
              <img src="/icons/logo-mark.png" alt="" width="26" height="26" />
              <span>${t('app.name')}</span>
            </div>
            <button class="icon-btn" type="button" data-action="set-theme"
              data-value="${light ? 'dark' : 'light'}" aria-label="${t('settings.theme')}">
              ${light ? moon : sun}
            </button>
          </div>
          <img class="char char-rest float" src="/img/char/rest.webp" alt="" draggable="false" />
          <img class="char char-look float" src="/img/char/look.webp" alt="" draggable="false" />
          <img class="char char-peek float" src="/img/char/peek.webp" alt="" draggable="false" />
        </div>

        <div class="auth-body">
          <p class="eyebrow">${signup ? t('auth.eyebrowSignup') : t('auth.eyebrowLogin')}</p>
          <h1 class="display">${signup ? t('auth.signupTitle') : t('auth.loginTitle')}</h1>
          <p class="lede">${signup ? t('auth.signupSub') : t('auth.loginSub')}</p>

          <div class="segmented" role="tablist">
            <button type="button" role="tab" class="${signup ? '' : 'active'}" data-action="tab" data-mode="login">${t('auth.login')}</button>
            <button type="button" role="tab" class="${signup ? 'active' : ''}" data-action="tab" data-mode="signup">${t('auth.signup')}</button>
          </div>

          <form id="auth-form" novalidate autocomplete="${signup ? 'off' : 'on'}">
            ${signup ? `
              <div class="field">
                <label for="name">${t('auth.name')}</label>
                <input id="name" name="name" type="text" autocomplete="off" autocapitalize="words"
                  placeholder="${t('auth.namePlaceholder')}" />
              </div>` : ''}
            <div class="field">
              <label for="email">${t('auth.email')}</label>
              <input id="email" name="email" type="email" autocomplete="${signup ? 'off' : 'username'}"
                autocapitalize="off" autocorrect="off" spellcheck="false"
                placeholder="you@example.com" dir="ltr" />
            </div>
            <div class="field">
              <label for="password">${t('auth.password')}</label>
              <input id="password" name="password" type="password"
                autocomplete="${signup ? 'new-password' : 'current-password'}"
                placeholder="${signup ? t('auth.passwordHint') : t('auth.passwordPh')}" />
            </div>
            <div class="form-error" id="auth-error"></div>
            <button class="btn btn-primary auth-submit" type="submit">
              <span class="cta-arrow">${arrow}</span>
              ${signup ? t('auth.submitSignup') : t('auth.submitLogin')}
            </button>
          </form>

          <p class="auth-foot">
            ${signup ? t('auth.footLogin') : t('auth.footSignup')}
            <button type="button" data-action="tab" data-mode="${signup ? 'login' : 'signup'}">${signup ? t('auth.login') : t('auth.footSignupCta')}</button>
          </p>

        </div>
      </div>
      <!-- The credit belongs to the page, not to the form column: on a laptop it
           runs across the full width at the bottom of the screen, so the pair
           above it is centred in what is left instead of the page reading
           top-heavy with an empty corner. -->
      <footer class="brand-foot">
        <img class="brand-mark" src="/img/kobra-mark.png" alt="Kobra Dev" width="26" height="26" draggable="false" />
        <div class="brand-lines" dir="ltr" lang="en">
          <p class="brand-legal">&copy; 2026 Kobra Dev. All rights reserved.</p>
          <p class="brand-credit">Powered by Youssef Tamer.</p>
        </div>
      </footer>
    </div>
  `;
}

/**
 * One rule for "N photos" / "N members" everywhere a count is printed: the
 * singular comes from its own key, everything else from the counted key.
 * The join card used to have its own string that printed "1 members".
 */
function countLabel(n, kind) {
  if (lang === 'ar') return pluralCount(n, kind);
  const one = kind === 'photo' ? 'count.photoOne' : 'count.memberOne';
  const many = kind === 'photo' ? 'count.photo' : 'count.member';
  return Number(n) === 1 ? t(one) : t(many, { n: AR(n) });
}

/** Arabic says the plural word for any number; English does not ("1 albums"). */
function tileWord(n, many, one) {
  if (lang !== 'ar' && Number(n) === 1) return t(one);
  return t(many);
}

// Until a cover has painted, the tile shows the album's first letter on the same
// quiet ground the no-cover placeholder uses, so a slow cover reads as loading
// rather than as a broken tile. It is painted under the cover by the stylesheet,
// so the cover covers it; if the cover never arrives, the letter stays.
function coverInitial(name) {
  const first = Array.from(String(name || '').trim())[0] || '';
  return first && !/\s/.test(first) ? first : '';
}

/** The mark that says the blur is on purpose: a small lock on the cover. */
function coverLock(label) {
  return `<span class="cover-lock">${icon('lock', 'sm')}${label ? `<span>${esc(label)}</span>` : ''}</span>`;
}

function albumCard(album) {
  const meta = [
    countLabel(album.photo_count, 'photo'),
    countLabel(album.member_count, 'member'),
  ];
  // the owner already shows inside the album; the card stays on two facts

  return `
    <a class="card" href="#/albums/${album.id}">
      <div class="card-media${album.cover_url && album.cover_blur ? ' cover-blur' : ''}"${album.cover_url && coverInitial(album.name) ? ` data-initial="${esc(coverInitial(album.name))}"` : ''}>
        ${album.cover_url
          ? `<img src="${esc(album.cover_url)}" alt="${esc(album.name)}" data-img />`
          : `<span class="placeholder">${icon('images', 'lg')}</span>`}
        ${album.cover_url && album.cover_blur ? coverLock() : ''}
        ${album.photo_count ? `<span class="count">${icon('images', 'sm')} ${AR(album.photo_count)}</span>` : ''}
      </div>
      <div class="card-body">
        <h3 class="card-title">${esc(album.name)}</h3>
        <div class="card-meta">
          ${meta.map((m, i) => `${i ? '<span class="sep"></span>' : ''}<span>${esc(m)}</span>`).join('')}
        </div>
      </div>
    </a>
  `;
}

/**
 * One count rule for every place a number is printed: albums, photos and members.
 * Arabic agrees four ways (one, two, 3-10, 11+) and English only two, so the
 * label is built here instead of in a single '{n} photos' string.
 */
function pluralCount(n, kind) {
  const count = Number(n) || 0;
  const one = kind === 'album' ? t('count.albumOne') : kind === 'member' ? t('count.memberOne') : t('count.photoOne');
  if (lang === 'ar') {
    // Arabic agrees with the number four ways: singular, dual, the 3-10 plural,
    // then the counted singular again from 11. Zero takes the plain singular.
    const nouns = kind === 'album'
      ? { zero: 'ألبوم', two: 'ألبومان', few: 'ألبومات', many: 'ألبوماً' }
      : kind === 'member'
        ? { zero: 'عضو', two: 'عضوان', few: 'أعضاء', many: 'عضواً' }
        : { zero: 'صورة', two: 'صورتان', few: 'صور', many: 'صورةً' };
    if (count === 1) return one;
    if (count === 2) return nouns.two;
    if (count === 0) return `${AR(0)} ${nouns.zero}`;
    return `${AR(count)} ${count >= 3 && count <= 10 ? nouns.few : nouns.many}`;
  }
  const plural = kind === 'album' ? 'albums' : kind === 'member' ? 'members' : 'photos';
  return count === 1 ? one : `${AR(count)} ${plural}`;
}

function viewAlbums() {
  const albums = state.albums;
  const photos = albums.reduce((sum, a) => sum + a.photo_count, 0);
  const summary = albums.length
    ? `${pluralCount(albums.length, 'album')} · ${pluralCount(photos, 'photo')}`
    : t('albums.empty');

  return `
    <main class="main">
      <div class="shell view albums-screen">
        <header class="albums-head">
          <div class="albums-head-row">
            <div class="albums-head-text">
              <p class="eyebrow">${summary}</p>
              <h1 class="display">${t('albums.title')}</h1>
            </div>
            <!-- On a wide screen the way to make an album is an action beside the
                 title, not a pill floating in the middle of the page. -->
            <button class="btn btn-primary albums-new" data-action="new-album">
              ${icon('plus', 'sm')} ${t('albums.new')}
            </button>
          </div>
        </header>

        ${albums.length ? `
          <div class="feed${albums.length === 1 ? ' feed-single' : ''}">${albums.map(albumCard).join('')}</div>
        ` : `
          <div class="empty">
            <div class="glyph">${icon('images')}</div>
            <h2>${t('albums.emptyTitle')}</h2>
            <p>${t('albums.emptyBody')}</p>
            <button class="btn btn-primary" data-action="new-album">${icon('plus', 'sm')} ${t('albums.new')}</button>
          </div>
        `}
      </div>
      ${albums.length ? `
        <button class="fab" data-action="new-album">
          ${icon('plus', 'sm')}<span>${t('albums.new')}</span>
        </button>` : ''}
    </main>
  `;
}

function memberAvatars(members, max = 3) {
  const shown = members.slice(0, max);
  // Every face in the row is a way into that person's card: the row under the
  // album is where people look for who is in it.
  return `<span class="avatar-row">${shown.map((m) =>
    `<button class="avatar-btn" type="button" data-action="member" data-user="${Number(m.id)}" aria-label="${esc(m.name || '')}">${avatarHtml(m, 'sm')}</button>`).join('')}</span>`;
}

function shot(photo, index) {
  return `
    <figure class="shot">
      <div class="shot-media" data-action="open-photo" data-index="${index}" role="button"
           tabindex="0" aria-label="${t('lightbox.open')}">
        <img src="${esc(photo.url)}" alt="${esc(photo.caption || '')}" loading="lazy" data-img />
      </div>
      <figcaption class="shot-body">
        ${photo.caption ? `<p class="shot-caption">${esc(photo.caption)}</p>` : ''}
        <div class="shot-meta">
          ${avatarHtml({ name: photo.uploader_name, avatar_url: photo.uploader_avatar_url, tier: photo.uploader_tier }, 'sm')}
          <span class="who">${esc(photo.uploader_name)}</span>
          <span class="sep">·</span>
          <span title="${esc(fullDate(photo.created_at))}">${timeAgo(photo.created_at)}</span>
        </div>
      </figcaption>
    </figure>
  `;
}

/**
 * The header every album-scoped page shares: the name sits at the inline start
 * and the back button at the inline end, so in Arabic the button is on the left
 * and in English it is on the right, always opposite the name.
 */
function albumTopBar(album, isOwner) {
  return `
    <div class="album-top">
      <div class="grow">
        <h1 class="album-title">${esc(album.name)}</h1>
      </div>
      <div class="album-top-actions">
        ${isOwner ? `<button class="square-btn" data-action="album-menu" aria-label="${t('album.options')}">${icon('more')}</button>` : ''}
        <button class="square-btn" data-action="back" aria-label="${t('action.back')}">${icon('chevronLeft')}</button>
      </div>
    </div>
  `;
}

function viewAlbum() {
  const { album, members = [], photos = [], invites = [] } = state.album;
  const isOwner = album.owner_id === state.user?.id;
  // the cover only exists once an album has more than one photo; the head block
  // tells the layout whether there is a cover to share the row with the facts
  const hasCover = Boolean(album.cover_url && photos.length > 1);

  return `
    <main class="main">
      <div class="shell view">
        ${albumTopBar(album, isOwner)}

        <div class="album-head${hasCover ? ' has-cover' : ''}">
        ${hasCover ? `
          <div class="album-cover${state.coverFresh ? ' is-fresh' : ''}${album.cover_blur ? ' cover-blur' : ''}">
            <img src="${esc(album.cover_url)}" alt="" data-img />
            ${album.cover_blur ? coverLock(t('cover.blurOnCover')) : ''}
          </div>` : ''}

        <header class="album-hero">
          ${album.description ? `<p class="desc">${esc(album.description)}</p>` : ''}
          <div class="album-stats">
            ${memberAvatars(members)}
            ${members.length ? `<button class="members-chip" type="button" data-action="members">${t('album.members')}</button>` : ''}
            <span>${countLabel(photos.length, 'photo')}</span>
            <span class="sep">·</span>
            <span>${countLabel(members.length, 'member')}</span>
            <span class="sep">·</span>
            <span>${t('album.created', { when: timeAgo(album.created_at) })}</span>
          </div>
          <div class="album-actions">
            <button class="btn btn-primary" data-action="upload">${icon('upload', 'sm')} ${t('album.upload')}</button>
            <button class="btn btn-outline" data-action="invite">${icon('mail', 'sm')} ${t('album.invite')}</button>
          </div>
        </header>
        </div>
        <input id="cover-input" type="file" accept="image/*" hidden />

        ${photos.length ? `
          <div class="gallery">${photos.map(shot).join('')}</div>
        ` : `
          <div class="empty">
            <div class="glyph">${icon('camera')}</div>
            <h2>${t('album.emptyTitle')}</h2>
            <p>${t('album.emptyBody')}</p>
            <button class="btn btn-primary" data-action="upload">${icon('upload', 'sm')} ${t('album.upload')}</button>
          </div>
        `}
      </div>
    </main>
  `;
}

/* --------------------------------------------------------------- overlays */

function sheetNewAlbum() {
  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${t('sheet.newAlbum.title')}">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>${t('sheet.newAlbum.title')}</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="${t('action.close')}">${icon('close', 'sm')}</button>
      </div>
      <p class="sheet-sub">${t('sheet.newAlbum.sub')}</p>
      <form id="album-form">
        <div class="field">
          <label for="album-name">${t('field.albumName')}</label>
          <input id="album-name" name="name" maxlength="80" placeholder="${t('ph.albumName')}" autocomplete="off" />
        </div>
        <div class="field">
          <label for="album-desc">${t('field.albumDesc')}</label>
          <textarea id="album-desc" name="description" maxlength="300" rows="2"
            placeholder="${t('ph.albumDesc')}"></textarea>
        </div>
        <div class="form-error" id="album-error"></div>
        <div class="sheet-actions">
          <button class="btn btn-primary" type="submit">${t('action.createAlbum')}</button>
          <button class="btn btn-quiet" type="button" data-action="close-sheet">${t('action.cancel')}</button>
        </div>
      </form>
    </section>
  `;
}

function sheetInvite() {
  const { members = [] } = state.album || {};
  const links = state.links || { links: [], remaining: null, quota: 5, expires_in_days: 7 };
  const unlimited = Boolean(links.unlimited);
  const total = links.quota || 5;
  const remaining = unlimited ? null : (links.remaining === null || links.remaining === undefined ? null : links.remaining);
  const days = links.expires_in_days || 7;
  const quotaLabel = unlimited
    ? t('invite.unlimited')
    : remaining === null
      ? ''
      : remaining === 1
        ? t('invite.leftOne', { total: AR(total) })
        : t('invite.left', { n: AR(remaining), total: AR(total) });

  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${t('sheet.invite.title')}">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>${t('sheet.invite.title')}</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="${t('action.close')}">${icon('close', 'sm')}</button>
      </div>
      <p class="sheet-sub">${t('sheet.invite.sub')}</p>

      <div class="invite-meta">
        <span class="invite-rule">${icon('link', 'sm')} ${t('invite.singleUse')}</span>
        <span class="invite-days">${t('invite.expires', { days: AR(days) })}</span>
      </div>

      <button class="btn btn-primary invite-make" data-action="new-invite-link" ${!unlimited && remaining === 0 ? 'disabled' : ''}>
        ${icon('plus', 'sm')} ${t('invite.new')}
      </button>
      <p class="invite-count ${!unlimited && remaining === 0 ? 'is-full' : ''}">
        ${!unlimited && remaining === 0 ? t('invite.quotaFull', { total: AR(total) }) : quotaLabel}
      </p>

      <p class="section-label" style="margin:20px 0 4px">${t('invite.links')}</p>
      ${links.links.length ? `
        <div class="link-list">
          ${links.links.map((link) => `
            <div class="link-row">
              <span class="link-url" dir="ltr">${esc(link.url.replace(/^https?:\/\//, ''))}</span>
              <button class="btn btn-quiet sm" data-action="copy-link" data-url="${esc(link.url)}">${t('invite.copy')}</button>
              <button class="btn-icon sm" data-action="revoke-link" data-token="${esc(link.token)}" aria-label="${t('invite.revoke')}">${icon('trash', 'sm')}</button>
            </div>
          `).join('')}
        </div>
      ` : `<p class="invite-empty">${t('invite.none')}</p>`}

      ${members.length ? `
        <p class="section-label" style="margin:22px 0 4px">${t('sheet.invite.inAlbum')}</p>
        <div class="member-list">
          ${members.map((m) => `
            <div class="member-row" role="button" tabindex="0" data-action="member" data-user="${Number(m.id)}">
              ${avatarHtml(m)}
              <div class="info">
                <div class="name">${esc(m.name)}</div>
                ${m.email ? `<div class="sub" dir="ltr">${esc(m.email)}</div>` : ''}
              </div>
              ${m.role === 'owner' ? `<span class="tag">${t('tag.owner')}</span>` : ''}
            </div>
          `).join('')}
        </div>
      ` : ''}
    </section>
  `;
}

/** Everyone in the album in one list: the same three tiers the cards use, and
 *  every row is the way into that person's card. */
function sheetMembers() {
  const members = (state.album && state.album.members) || [];
  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${t('sheet.members.title')}">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>${t('sheet.members.title')}</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="${t('action.close')}">${icon('close', 'sm')}</button>
      </div>
      <p class="sheet-sub">${countLabel(members.length, 'member')}</p>
      <div class="member-list">
        ${members.map((m) => `
          <div class="member-row" role="button" tabindex="0" data-action="member" data-user="${Number(m.id)}">
            ${avatarHtml(m)}
            <div class="info">
              <div class="name">${esc(m.name)}</div>
              <div class="sub">${t(TIER_LABEL[tierOf(m)])}</div>
            </div>
            ${m.role === 'owner' ? `<span class="tag">${t('tag.owner')}</span>` : ''}
          </div>
        `).join('')}
      </div>
    </section>
  `;
}

function sheetUpload() {
  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${t('sheet.upload.title')}">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>${t('sheet.upload.title')}</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="${t('action.close')}">${icon('close', 'sm')}</button>
      </div>
      <p class="sheet-sub">${t('sheet.upload.sub', { mb: AR(state.limits.maxUploadMb) })}</p>
      <form id="upload-form">
        <label class="dropzone" for="photo-input">
          <span class="glyph">${icon('upload', 'lg')}</span>
          ${t('upload.pick')}
        </label>
        <input id="photo-input" name="photos" type="file" accept="image/*" multiple hidden />
        <div class="picked" id="picked"></div>
        <div class="field" style="margin-top:14px">
          <label for="caption">${t('field.caption')}</label>
          <input id="caption" name="caption" maxlength="300" placeholder="${t('ph.caption')}" autocomplete="off" />
        </div>
        <div class="progress hidden" id="progress">
          <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
          <div class="progress-label"><span id="progress-text">${t('upload.uploading')}</span><span id="progress-pct">${AR(0)}%</span></div>
        </div>
        <div class="form-error" id="upload-error"></div>
        <div class="sheet-actions">
          <button class="btn btn-primary" type="submit" id="upload-submit">${t('action.upload')}</button>
          <button class="btn btn-quiet" type="button" data-action="close-sheet">${t('action.cancel')}</button>
        </div>
      </form>
    </section>
  `;
}

/** Everything under the account's head. One body, two containers: the sheet
 *  and the drawer are the same account screen, so they cannot drift apart. */
function accountBody({ withInvite = true } = {}) {
  return `
    <label class="account-photo">
      <input id="avatar-input" type="file" accept="image/*" hidden />
      ${icon('image', 'sm')} ${t('account.changePhoto')}
    </label>
    ${installRow()}
    ${verifyBlock()}
    ${passwordBlock()}
    ${sessionsBlock()}
    ${settingsBlock()}
    ${withInvite ? inviteAppBlock() : ''}
    <div class="sheet-actions">
      <button class="btn btn-outline" data-action="logout">${icon('logout', 'sm')} ${t('action.logout')}</button>
    </div>
  `;
}

function sheetAccount() {
  const user = state.user || {};
  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${t('sheet.account.title')}">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>${t('sheet.account.title')}</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="${t('action.close')}">${icon('close', 'sm')}</button>
      </div>
      <div class="account-head">
        ${avatarHtml(user, 'lg')}
        <div>
          <div class="name">${esc(user.name || '')}</div>
          <div class="email">${esc(user.email || '')}</div>
        </div>
      </div>
      ${accountBody()}
    </section>
  `;
}

/** The drawer: the same account, in a panel that comes in from the edge the
 *  avatar sits on, with the counts a person opens it to see. */
function drawerAccount() {
  const user = state.user || {};
  const albums = state.albums || [];
  const photos = albums.reduce((total, album) => total + (Number(album.photo_count) || 0), 0);
  return `
    <div class="scrim drawer-scrim" data-action="close-drawer"></div>
    <aside class="drawer${drawerSettled ? ' is-open' : ''}" role="dialog" aria-modal="true" aria-label="${t('sheet.account.title')}">
      <div class="drawer-head">
        ${avatarHtml(user, 'lg')}
        <div class="who">
          <div class="name">${esc(user.name || '')}</div>
          <div class="email" dir="ltr">${esc(user.email || '')}</div>
        </div>
        <button class="btn-icon sm" data-action="close-drawer" aria-label="${t('action.close')}">${icon('close', 'sm')}</button>
      </div>
      <div class="drawer-counts">
        <div class="count"><b>${AR(albums.length)}</b><span>${tileWord(albums.length, 'drawer.albums', 'drawer.albumOne')}</span></div>
        <div class="count"><b>${AR(photos)}</b><span>${tileWord(photos, 'drawer.photos', 'drawer.photoOne')}</span></div>
      </div>
      ${inviteAppBlock()}
      <div class="drawer-body">
        ${accountBody({ withInvite: false })}
      </div>
    </aside>
  `;
}

function verifyBlock() {
  if (!state.verificationRequired) return '';
  if (state.emailVerified) {
    return `
      <div class="account-row good">
        <span class="row-mark">${icon('check', 'sm')}</span>
        <span class="row-copy"><strong>${t('verify.confirmed')}</strong><span>${t('verify.confirmedSub')}</span></span>
      </div>`;
  }
  return `
    <div class="account-block">
      <div class="account-row warn">
        <span class="row-mark">${icon('mail', 'sm')}</span>
        <span class="row-copy"><strong>${t('verify.pending')}</strong><span>${t('verify.pendingSub')}</span></span>
      </div>
      <button class="btn btn-outline sm block-btn" data-action="send-verify">${t('verify.send')}</button>
    </div>`;
}

function passwordBlock() {
  return `
    <form class="account-block" id="password-form" novalidate autocomplete="off">
      <h3>${t('pw.title')}</h3>
      <div class="field">
        <label for="pw-current">${t('pw.current')}</label>
        <input id="pw-current" name="current" type="password" autocomplete="current-password" placeholder="${t('pw.currentHint')}" />
      </div>
      <div class="field">
        <label for="pw-next">${t('pw.next')}</label>
        <input id="pw-next" name="next" type="password" autocomplete="new-password" placeholder="${t('pw.hint')}" />
      </div>
      <div class="field">
        <label for="pw-confirm">${t('pw.confirm')}</label>
        <input id="pw-confirm" name="confirm" type="password" autocomplete="new-password" placeholder="${t('pw.confirmHint')}" />
      </div>
      <div class="form-error" id="password-error"></div>
      <button class="btn btn-outline sm block-btn" type="submit">${t('pw.save')}</button>
    </form>`;
}

/** The same reading the server does, for the one session whose agent string the
 *  server may have missed: the device the person is holding right now. */
function uaLabel() {
  const s = navigator.userAgent || '';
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
  return [os, br].filter(Boolean).join(' · ');
}

function sessionsBlock() {
  const list = state.sessions;
  const rows = list === null
    ? `<p class="account-muted">${t('sessions.loading')}</p>`
    : list.map((s) => `
        <li class="session-row">
          <span class="row-copy">
            <strong>${esc(s.device || (s.current ? uaLabel() : '') || t('sessions.browser'))}</strong>
            <span>${s.current ? t('sessions.this') : t('sessions.lastSeen', { when: timeAgo(s.last_seen) })}</span>
          </span>
          ${s.current || !s.id ? '' : `<button class="btn-icon sm" data-action="revoke-session" data-sid="${esc(s.id)}" aria-label="${t('sessions.revoke')}">${icon('close', 'sm')}</button>`}
        </li>`).join('');
  let body;
  if (list === null) body = rows;
  else if (state.sessionsError) {
    // A list that failed is not a list that is still coming: say which.
    body = `<p class="account-muted">${t('sessions.error')}</p>
      <button class="btn btn-quiet sm block-btn" data-action="reload-sessions">${t('sessions.retry')}</button>`;
  } else if (!list.length) body = `<p class="account-muted">${t('sessions.empty')}</p>`;
  else body = `<ul class="session-list">${rows}</ul>`;
  return `
    <div class="account-block">
      <h3>${t('sessions.title')}</h3>
      ${body}
      ${list && list.length > 1 ? `<button class="btn btn-quiet sm block-btn" data-action="revoke-others">${t('sessions.signOutOthers')}</button>` : ''}
    </div>`;
}

async function loadSessions() {
  try {
    const { sessions } = await api('/api/sessions');
    state.sessions = Array.isArray(sessions) ? sessions : [];
    state.sessionsError = false;
  } catch {
    state.sessions = [];
    state.sessionsError = true;
  }
  // The drawer and the account sheet are the same body, so either one may be the
  // surface that is waiting for this list. Not while a drag is in flight: that
  // would replace the panel under the finger.
  if (drawerDrag && drawerDrag.active) { sessionsPendingRender = true; return; }
  if (state.drawer || (state.sheet && state.sheet.type === 'account')) renderOverlay();
}

function installRow() {
  if (!deferredPrompt || isStandalone()) return '';
  return `
    <button class="install-row" data-action="install">
      <span class="install-icon">${icon('plus', 'sm')}</span>
      <span class="install-copy">
        <strong>${t('install.title')}</strong>
        <span>${t('install.body')}</span>
      </span>
    </button>
  `;
}

/** The app itself, not an album. One line and one button, at the bottom of the
 *  account body, so bringing somebody to ذكرياتنا does not need a link from
 *  anywhere else. */
function inviteAppBlock() {
  return `
    <div class="account-block app-invite">
      <div class="account-row">
        <span class="row-mark">${icon('globe', 'sm')}</span>
        <span class="row-copy">
          <strong>${t('inviteApp.title')}</strong>
          <span>${t('inviteApp.sub')}</span>
        </span>
      </div>
      <button class="btn btn-outline sm block-btn" id="invite-app-btn" data-action="share-app">
        ${icon('share', 'sm')} <span>${t('inviteApp.cta')}</span>
      </button>
    </div>
  `;
}

function segmented(options, current, action) {
  return `
    <div class="segmented sm" role="group">
      ${options
        .map(([value, label]) => `
          <button type="button" role="button" class="${value === current ? 'active' : ''}"
            data-action="${action}" data-value="${value}">${label}</button>
        `)
        .join('')}
    </div>
  `;
}

function settingsBlock() {
  return `
    <div class="settings">
      <div class="setting-row">
        <span class="setting-label">${icon('sun', 'sm')} ${t('settings.theme')}</span>
        ${segmented(
          [['system', t('theme.system')], ['light', t('theme.light')], ['dark', t('theme.dark')]],
          storedTheme(),
          'set-theme'
        )}
      </div>
      <div class="setting-row">
        <span class="setting-label">${icon('globe', 'sm')} ${t('settings.lang')}</span>
        ${segmented([['ar', 'العربية'], ['en', 'English']], lang, 'set-lang')}
      </div>
    </div>
  `;
}

function sheetConfirm() {
  const s = state.sheet;
  return `
    <div class="scrim" data-action="close-sheet" style="z-index:78"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${esc(s.title)}" style="z-index:79">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>${esc(s.title)}</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="${t('action.close')}">${icon('close', 'sm')}</button>
      </div>
      <p class="sheet-sub">${esc(s.message)}</p>
      <div class="sheet-actions">
        <button class="btn btn-danger" data-action="confirm">${esc(s.confirmLabel || t('confirm.photo.ok'))}</button>
        <button class="btn btn-quiet" data-action="close-sheet">${t('action.cancel')}</button>
      </div>
    </section>
  `;
}

function inviteRow(invite) {
  return `
    <div class="invite-row">
      <div class="invite-cover${invite.cover_url && invite.cover_blur ? ' cover-blur' : ''}">
        ${invite.cover_url ? `<img src="${esc(invite.cover_url)}" alt="" />` : icon('images', 'sm')}
        ${invite.cover_url && invite.cover_blur ? `<span class="cover-lock">${icon('lock', 'sm')}</span>` : ''}
      </div>
      <div class="invite-copy">
        <strong>${esc(invite.album_name)}</strong>
        <span>${t('invites.from', { name: invite.owner_name })}</span>
      </div>
      <div class="invite-actions">
        <button class="btn btn-primary sm" data-action="accept-invite" data-album="${invite.album_id}">${t('invites.accept')}</button>
        <button class="btn btn-quiet sm" data-action="decline-invite" data-album="${invite.album_id}">${t('invites.decline')}</button>
      </div>
    </div>
  `;
}

const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const isIosSafari = () =>
  isIos() && !/CriOS|FxiOS|EdgiOS|OPiOS|mercury/i.test(navigator.userAgent);

function sheetIosGuide() {
  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet ios-guide" role="dialog" aria-modal="true" aria-label="${t('ios.title')}">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>${t('ios.title')}</h2>
        <button class="square-btn sm" data-action="close-sheet" aria-label="${t('action.close')}">${icon('close', 'sm')}</button>
      </div>
      <p class="sheet-sub">${t('ios.sub')}</p>
      <ol class="ios-steps">
        <li><span class="ios-step-icon">${icon('share', 'sm')}</span><span>${t('ios.step1')}</span></li>
        <li><span class="ios-step-icon">${icon('plus', 'sm')}</span><span>${t('ios.step2')}</span></li>
      </ol>
      <div class="sheet-actions">
        <button class="btn btn-primary" data-action="dismiss-ios-guide">${t('ios.done')}</button>
      </div>
    </section>
  `;
}

function sheetInvites() {
  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${t('invites.title')}">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>${t('invites.title')}</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="${t('action.close')}">${icon('close', 'sm')}</button>
      </div>
      ${state.invites.length
        ? `<p class="sheet-sub">${t('invites.sub')}</p><div class="invite-list">${state.invites.map(inviteRow).join('')}</div>`
        : `<p class="sheet-sub">${t('invites.empty')}</p>`}
    </section>
  `;
}

function welcome() {
  const name = (state.user && state.user.name ? state.user.name : '').split(' ')[0];
  return `
    <div class="welcome" role="dialog" aria-modal="true" aria-label="${t('welcome.hi', { name })}">
      <canvas class="welcome-confetti" aria-hidden="true"></canvas>
      <div class="welcome-inner">
        <img class="welcome-mark" src="/icons/logo-mark.png" alt="" width="96" height="96" />
        <h1 class="welcome-name">${t('welcome.hi', { name: raw(`<bdi>${esc(name)}</bdi>`) })}</h1>
        <p class="welcome-sub">${t('welcome.sub')}</p>
        <div class="welcome-actions">
          <button class="btn btn-primary welcome-btn" data-action="welcome-album">${icon('plus', 'sm')} ${t('welcome.album')}</button>
          <button class="btn btn-outline welcome-btn" data-action="welcome-invite">${icon('mail', 'sm')} ${t('welcome.invite')}</button>
        </div>
        <button class="welcome-skip" data-action="welcome-skip">${t('welcome.skip')}</button>
      </div>
    </div>
  `;
}

/** A short, cheap-to-run flourish: ~46 light specks, done in about a second. */
function celebrate(canvas) {
  if (!canvas || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);

  const colors = ['#ff5c7a', '#8b7bf7', '#ffd9e0', '#ffffff', '#ffb3c1'];
  const parts = Array.from({ length: 46 }, () => ({
    x: w / 2 + (Math.random() - 0.5) * w * 0.22,
    y: h * 0.42,
    vx: (Math.random() - 0.5) * 4.6,
    vy: -Math.random() * 5.4 - 1.4,
    size: 2 + Math.random() * 4,
    rot: Math.random() * Math.PI,
    spin: (Math.random() - 0.5) * 0.28,
    color: colors[Math.floor(Math.random() * colors.length)],
    life: 1,
  }));

  let frames = 0;
  const tick = () => {
    frames += 1;
    ctx.clearRect(0, 0, w, h);
    for (const p of parts) {
      p.vy += 0.13;
      p.vx *= 0.995;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.spin;
      p.life = Math.max(0, 1 - frames / 95);
      ctx.save();
      ctx.globalAlpha = p.life;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }
    if (frames < 96) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, w, h);
  };
  requestAnimationFrame(tick);
}

function showWelcome() {
  const el = document.createElement('div');
  el.id = 'welcome-layer';
  el.innerHTML = welcome();
  document.body.appendChild(el);
  document.body.style.overflow = 'hidden';
  const canvas = el.querySelector('.welcome-confetti');
  setTimeout(() => celebrate(canvas), 520);
}

function hideWelcome() {
  const el = document.getElementById('welcome-layer');
  if (el) el.remove();
  document.body.style.overflow = state.sheet || state.lightbox ? 'hidden' : '';
  if (state.user) localStorage.setItem(`zk.welcome.${state.user.id}`, '1');
  state.welcome = false;
}

function lightbox() {
  const { photos = [], album } = state.album || {};
  const index = state.lightbox?.index ?? 0;
  const photo = photos[index];
  if (!photo) return '';

  const canDelete = photo.uploader_id === state.user?.id || album.owner_id === state.user?.id;
  const hasPrev = index > 0;
  const hasNext = index < photos.length - 1;

  return `
    <div class="lightbox" role="dialog" aria-modal="true" aria-label="${t('lightbox.open')}" data-lightbox>
      <div class="lightbox-bar">
        ${avatarHtml({ name: photo.uploader_name, avatar_url: photo.uploader_avatar_url, tier: photo.uploader_tier }, 'sm')}
        <div class="who">
          <span class="name">${esc(photo.uploader_name)}</span>
          <span class="when" title="${esc(fullDate(photo.created_at))}">${timeAgo(photo.created_at)}</span>
        </div>
        <span class="lightbox-counter">${AR(index + 1)} / ${AR(photos.length)}</span>
        <button class="square-btn sm" data-action="close-lightbox" aria-label="${t('action.close')}">${icon('close')}</button>
      </div>

      <div class="lightbox-stage">
        <img src="${esc(photo.url)}" alt="${esc(photo.caption || '')}" data-lightbox-img />
        <button class="lightbox-nav prev" data-action="prev-photo" aria-label="${t('lightbox.prev')}" ${hasPrev ? '' : 'disabled'}>
          ${icon('chevronRight')}
        </button>
        <button class="lightbox-nav next" data-action="next-photo" aria-label="${t('lightbox.next')}" ${hasNext ? '' : 'disabled'}>
          ${icon('chevronLeft')}
        </button>
      </div>

      <div class="lightbox-foot">
        <p class="lightbox-caption">${esc(photo.caption || '')}</p>
        <div class="lightbox-actions">
          ${canDelete ? `<button class="btn btn-quiet" data-action="delete-photo">${icon('trash', 'sm')} ${t('lightbox.delete')}</button>` : ''}
        </div>
      </div>
    </div>
  `;
}

/* Three poses of the same person: rest, looking down at the name field, and
   both hands over his eyes while a password is being typed. The password wins,
   the name (focused or already filled) comes second, rest is the floor. The
   poses still change when motion is reduced; only the cross-fade is dropped,
   which the stylesheet does. */
function initCharStates(scope) {
  const stage = scope.querySelector('.charhero');
  if (!stage) return;
  const nameField = scope.querySelector('#name');
  const sync = (el) => {
    const active = el && scope.contains(el) ? el : null;
    const onPassword = Boolean(active && active.type === 'password');
    const filled = Boolean(nameField && nameField.value.trim());
    const onName = Boolean(active && nameField && active === nameField);
    stage.classList.toggle('is-peek', onPassword);
    stage.classList.toggle('is-look', !onPassword && (onName || filled));
  };
  scope.addEventListener('focusin', (e) => sync(e.target));
  scope.addEventListener('focusout', () => setTimeout(() => sync(document.activeElement), 0));
  scope.addEventListener('input', (e) => sync(e.target));
  sync(null);
}

/* ---------------------------------------------------------------- render */

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    document.body.removeChild(area);
    return ok;
  }
}

/** Photos were cached for offline viewing; they belong to the account that
    cached them, so logging out drops them. */
async function clearCachedMedia() {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key.includes('media')).map((key) => caches.delete(key)));
    }
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'clear-media' });
    }
  } catch {
    // a cache that will not clear is not worth blocking a logout
  }
}

function renderApp() {
  if (state.view === 'join') {
    root.innerHTML = viewJoin();
    return;
  }
  if (state.view === 'auth' || !state.user) {
    root.innerHTML = viewAuth();
  } else {
    root.innerHTML = appbar() + (state.view === 'album' ? viewAlbum() : viewAlbums());
  }
  // a fresh signup form every time: nothing from a previous person stays in it
  const authForm = root.querySelector('#auth-form');
  if (authForm) authForm.reset();
  if (root.querySelector('.charhero')) initCharStates(root);
  hydrateImages(root);
}

let overlay = document.getElementById('overlay');
function sheetAlbumMenu() {
  const album = state.album.album;
  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${t('sheet.menu.title')}">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>${t('sheet.menu.title')}</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="${t('action.close')}">${icon('close', 'sm')}</button>
      </div>
      <div class="menu-list">
        <button class="menu-row" type="button" data-action="pick-cover">
          ${icon('images', 'sm')}<span>${t('cover.change')}</span>
        </button>
        ${album.cover_url ? `
        <button class="menu-row" type="button" data-action="reset-cover">
          ${icon('camera', 'sm')}<span>${t('cover.reset')}</span>
        </button>` : ''}
        <button class="menu-row" type="button" data-action="toggle-cover-blur" aria-pressed="${album.cover_blur ? 'true' : 'false'}">
          ${icon('lock', 'sm')}<span>${t('cover.blur')}</span><span class="switch" aria-hidden="true"></span>
        </button>
        <button class="menu-row danger" type="button" data-action="delete-album">
          ${icon('trash', 'sm')}<span>${t('album.delete')}</span>
        </button>
      </div>
    </section>
  `;
}

/**
 * Sheets and the viewer used to vanish the instant they were dismissed. They
 * now play their way out first, and the DOM is cleared when the exit finishes.
 * Reduced motion skips the wait entirely.
 */
let overlayClosing = false;
let themeRenderTimer = 0;
function closeOverlay(done) {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sheet = overlay && overlay.querySelector('.sheet');
  const box = overlay && overlay.querySelector('.lightbox');
  if (!overlay || overlayClosing || calm || (!sheet && !box)) { done(); return; }
  overlayClosing = true;
  overlay.classList.add('is-closing');
  if (sheet) sheet.classList.add('is-closing');
  if (box) box.classList.add('is-closing');
  const scrim = overlay.querySelector('.scrim');
  if (scrim) scrim.classList.add('is-closing');
  setTimeout(() => {
    overlayClosing = false;
    done();
    if (overlay) overlay.classList.remove('is-closing');
  }, 230);
}

/* ------------------------------------------------------------- the drawer */

/* It opens from the edge the avatar sits on. The bar puts its actions at the
   inline end in both languages, so the avatar - and the drawer - mirror with
   the language: left in Arabic, right in English. */
const DRAWER_EDGE = 28;
let drawerDrag = null;
// When a drag opened the drawer. The click that follows it belongs to the
// gesture, not to the person asking for the account sheet, so it is dropped
// (see the click guard below).
let swallowClickAt = 0;
// The panel has finished sliding in. A re-render while it is open (the device
// list arriving, for one) must not put it back off screen.
let drawerSettled = false;
let sessionsPendingRender = false;
function swallowGestureClick() { swallowClickAt = performance.now(); }

function drawerOpensLeft() {
  return getComputedStyle(document.documentElement).direction === 'rtl';
}

function drawerPanel() {
  return overlay ? overlay.querySelector('.drawer') : null;
}

function setDrawerProgress(progress) {
  const panel = drawerPanel();
  const scrim = overlay && overlay.querySelector('.drawer-scrim');
  if (panel) {
    const out = drawerOpensLeft() ? -100 : 100;
    panel.style.transform = `translateX(${out * progress}%)`;
  }
  if (scrim) scrim.style.opacity = String(1 - progress);
}

function openDrawer() {
  if (state.drawer) return;
  state.drawer = true;
  state.sheet = null;
  renderOverlay();
  const panel = drawerPanel();
  if (panel) panel.classList.add('is-open');
  drawerSettled = true;
  const opener = document.querySelector('[data-action="account"]');
  if (opener) opener.setAttribute('aria-expanded', 'true');
  if (state.sessions === null) loadSessions();
  // the back button closes it, like every other panel that covers the page
  if (!(history.state && history.state.zkDrawer)) {
    try { history.pushState({ zkDrawer: true }, '', location.href); } catch { /* history is not always writable */ }
  }
}

function closeDrawer({ fromHistory = false } = {}) {
  if (!state.drawer) return;
  state.drawer = false;
  const opener = document.querySelector('[data-action="account"]');
  if (opener) opener.setAttribute('aria-expanded', 'false');
  const panel = drawerPanel();
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finish = () => { drawerDrag = null; drawerSettled = false; renderOverlay(); };
  if (panel && !calm) {
    panel.classList.remove('is-dragging');
    panel.classList.remove('is-open');
    panel.classList.add('is-closing');
    const scrim = overlay.querySelector('.drawer-scrim');
    if (scrim) scrim.classList.add('is-closing');
    setTimeout(finish, 220);
  } else {
    finish();
  }
  if (!fromHistory && history.state && history.state.zkDrawer) history.back();
}

window.addEventListener('popstate', (event) => {
  const back = event.state || {};
  if (state.drawer) { closeDrawer({ fromHistory: true }); return; }
  // one layer per back press: the card first, the members sheet under it after
  if (state.member && !back.zkMember) {
    state.member = null;
    renderOverlay();
  }
  if (state.sheet && state.sheet.type === 'members' && !back.zkMembers) {
    state.sheet = null;
    renderOverlay();
  }
});

/* The gesture: it has to start on the edge, and it has to be more sideways than
   it is up or down, or a scroll would open it by accident. */
document.addEventListener('pointerdown', (event) => {
  if (state.lightbox || state.sheet) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  const fromEdge = drawerOpensLeft()
    ? event.clientX <= DRAWER_EDGE
    : event.clientX >= window.innerWidth - DRAWER_EDGE;

  // The photo in the bar is the other way in. It is a drag origin anywhere on
  // it, not only where it happens to overlap the edge strip, and a tap that
  // does not travel stays a tap on the photo.
  const onPhoto = Boolean(event.target.closest && event.target.closest('[data-action="account"]'));

  if (state.drawer) {
    const panel = drawerPanel();
    if (panel && panel.contains(event.target)) {
      drawerDrag = { mode: 'close', x: event.clientX, y: event.clientY, active: false, at: performance.now() };
    }
    return;
  }
  if (!fromEdge && !onPhoto) return;
  drawerDrag = { mode: 'open', fromPhoto: onPhoto, x: event.clientX, y: event.clientY, lastX: event.clientX, lastAt: performance.now(), prevX: event.clientX, prevAt: performance.now(), active: false, at: performance.now() };
}, { passive: true });

document.addEventListener('pointermove', (event) => {
  if (!drawerDrag) return;
  const dx = event.clientX - drawerDrag.x;
  const dy = event.clientY - drawerDrag.y;

  if (!drawerDrag.active) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drawerDrag = null; return; }
    if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    const inward = drawerOpensLeft() ? dx > 0 : dx < 0;
    if (drawerDrag.mode === 'open' ? !inward : inward) { drawerDrag = null; return; }
    drawerDrag.active = true;
    if (drawerDrag.mode === 'open') {
      openDrawer();
      const panel = drawerPanel();
      if (panel) { panel.classList.add('is-dragging'); panel.classList.remove('is-open'); }
    } else {
      const panel = drawerPanel();
      if (panel) panel.classList.add('is-dragging');
    }
  }

  drawerDrag.prevX = drawerDrag.lastX;
  drawerDrag.prevAt = drawerDrag.lastAt;
  drawerDrag.lastX = event.clientX;
  drawerDrag.lastAt = performance.now();
  const width = Math.max(1, window.innerWidth * 0.86);
  setDrawerProgress(Math.min(1, Math.max(0, 1 - Math.abs(dx) / width)));
}, { passive: true });

/* The panel goes away without a performance: a drag that changed its mind
   leaves nothing half-open to snap back from. */
function discardDrawer() {
  drawerSettled = false;
  const opener = document.querySelector('[data-action="account"]');
  if (opener) opener.setAttribute('aria-expanded', 'false');
  state.drawer = false;
  renderOverlay();
  if (history.state && history.state.zkDrawer) {
    try { history.back(); } catch { /* history is not always writable */ }
  }
}

function settleDrawerOpen() {
  const panel = drawerPanel();
  if (panel) { panel.classList.add('is-open'); panel.style.transform = ''; }
  const scrim = overlay && overlay.querySelector('.drawer-scrim');
  if (scrim) scrim.style.opacity = '';
}

function endDrawerDrag(event) {
  if (!drawerDrag || !drawerDrag.active) { drawerDrag = null; return; }
  const drag = drawerDrag;
  drawerDrag = null;

  const dx = event.clientX - drag.x;
  // How fast the finger was moving over its last step, not on average: a flick
  // that paused at the start is still a flick. The release itself carries the
  // same coordinates as the last move, so the speed comes from the last two
  // moves rather than from the pointerup.
  const recent = Math.max(1, drag.lastAt - drag.prevAt);
  const speed = Math.abs(drag.lastX - drag.prevX) / recent;
  const width = Math.max(1, window.innerWidth * 0.86);
  const travelled = Math.abs(dx) / width;

  const panel = drawerPanel();
  if (panel) panel.classList.remove('is-dragging');

  if (drag.mode === 'open') {
    // A person swipes short. A sixth of the panel is a decision; so is a quick
    // flick that has clearly started. Anything less is a change of mind, and it
    // is dropped at once instead of bouncing back into view.
    const opens = event.type !== 'pointercancel' && (travelled >= 0.15 || (speed >= 0.25 && travelled >= 0.05));
    if (opens) {
      settleDrawerOpen();
      swallowGestureClick();
      if (sessionsPendingRender) { sessionsPendingRender = false; renderOverlay(); }
    } else { discardDrawer(); }
    return;
  }

  // Closing: far enough out, or flicked out, and it goes. Otherwise it returns.
  if (travelled >= 0.3 || speed >= 0.5) discardDrawer(); else settleDrawerOpen();
}
document.addEventListener('pointerup', endDrawerDrag, { passive: true });
document.addEventListener('pointercancel', endDrawerDrag, { passive: true });

// A drag ends with the finger over the scrim, and the click the browser sends
// next lands on that scrim and shuts the drawer the same gesture just opened.
// The first click after a drag that opened the panel belongs to that gesture,
// whichever edge it started from, so it is caught in the capture phase before
// anything acts on it. A tap never opens a drag, so a tap is never swallowed.
document.addEventListener('click', (event) => {
  if (!swallowClickAt || performance.now() - swallowClickAt > 400) return;
  swallowClickAt = 0;
  event.preventDefault();
  event.stopPropagation();
}, true);


/* ------------------------------------------------------------ member card */

const TIER_LABEL = { none: 'member.member', gold: 'member.gold', diamond: 'member.diamond' };
const tierOf = (person) => {
  const t = String((person && person.tier) || 'none');
  return ['gold', 'diamond'].includes(t) ? t : 'none';
};

/** One member, small and quiet: their photo, their name, and what they are.
 *  The gold control exists only for a diamond account looking at somebody else,
 *  and the server checks that again before it writes anything. */
function memberCard() {
  const id = Number(state.member.id);
  const members = (state.album && state.album.members) || [];
  const person = members.find((m) => Number(m.id) === id);
  if (!person) return '';
  const tier = tierOf(person);
  const iAmDiamond = tierOf(state.user) === 'diamond';
  const canGrant = iAmDiamond && tier !== 'diamond' && Number(state.user.id) !== id;
  const gold = tier === 'gold';
  return `
    <div class="scrim member-scrim" data-action="close-member"></div>
    <section class="sheet member-card" role="dialog" aria-modal="true" aria-label="${esc(person.name || '')}">
      <div class="member-card-head">
        ${avatarHtml(person, 'lg')}
        <div class="member-card-name">${esc(person.name || '')}</div>
        <div class="member-card-tier ${tier}">${t(TIER_LABEL[tier])}</div>
      </div>
      ${canGrant ? `
        <div class="member-card-grant">
          <button class="btn ${gold ? 'btn-outline' : 'btn-primary'}" data-action="member-gold" data-user="${id}" data-tier="${gold ? 'none' : 'gold'}">
            ${gold ? t('member.takeGold') : t('member.giveGold')}
          </button>
          <p class="member-card-note">${t('member.goldNote')}</p>
        </div>
      ` : ''}
      <button class="btn btn-quiet" data-action="close-member">${t('member.close')}</button>
    </section>
  `;
}

/* ------------------------------------------------------------------ crop */

/** He frames his own photo: the circle is exactly what the avatar will show,
 *  so nothing is cropped behind his back and no face is centred for him. */
function cropSheet() {
  const c = state.crop;
  return `
    <div class="scrim crop-scrim" data-action="crop-cancel"></div>
    <div class="crop-panel" role="dialog" aria-modal="true" aria-label="${t('crop.title')}">
      <div class="crop-head">
        <h2 class="crop-title">${t('crop.title')}</h2>
        <p class="crop-hint">${t('crop.hint')}</p>
      </div>
      <div class="crop-stage" id="crop-stage">
        <img class="crop-img" id="crop-img" src="${esc(c.src)}" alt="" draggable="false" />
        <div class="crop-ring" aria-hidden="true"></div>
      </div>
      <label class="crop-zoom">
        <span class="crop-zoom-label">${t('crop.zoom')}</span>
        <input type="range" id="crop-zoom" min="1" max="4" step="0.01" value="${c.zoom}" aria-label="${t('crop.zoom')}" />
      </label>
      <div class="crop-actions">
        <button class="btn btn-primary" data-action="crop-use">${t('crop.use')}</button>
        <button class="btn btn-ghost" data-action="crop-cancel">${t('crop.cancel')}</button>
      </div>
    </div>
  `;
}

/** Cover the stage, then let him move and scale inside it. The offsets are
 *  clamped so the circle can never look past an edge of the photo. */
function cropClamp() {
  const c = state.crop;
  const stage = document.getElementById('crop-stage');
  if (!c || !stage) return;
  const S = stage.clientWidth;
  const k = (S / Math.min(c.w, c.h)) * c.zoom; // covers the circle in both axes
  const slackX = Math.max(0, (c.w * k - S) / 2);
  const slackY = Math.max(0, (c.h * k - S) / 2);
  // Open where the avatar already sits: high in the photo, so confirming
  // without touching anything gives the same framing the app would have picked.
  if (c.y === null) c.y = 0.64 * slackY;
  c.x = Math.min(slackX, Math.max(-slackX, c.x));
  c.y = Math.min(slackY, Math.max(-slackY, c.y));
  c.k = k;
  c.S = S;
}

function paintCrop() {
  const c = state.crop;
  const img = document.getElementById('crop-img');
  if (!c || !img) return;
  cropClamp();
  const k = c.k || 1;
  img.style.width = `${c.w * k}px`;
  img.style.height = `${c.h * k}px`;
  img.style.transform = `translate(-50%, -50%) translate(${c.x}px, ${c.y}px)`;
  const slider = document.getElementById('crop-zoom');
  if (slider && Math.abs(Number(slider.value) - c.zoom) > 0.001) slider.value = c.zoom;
}

/**
 * The gallery swipes: one photo at a time, following the finger, and it commits
 * only past a real distance or a real flick. The drawer's edge gesture already
 * bails while a lightbox is open, so the two can never both answer one drag.
 */
function bindLightboxSwipe() {
  const stage = overlay && overlay.querySelector('.lightbox-stage');
  if (!stage) return;
  const img = stage.querySelector('[data-lightbox-img]');
  if (!img) return;
  const photos = (state.album && state.album.photos) || [];
  if (photos.length < 2) return;
  // next always lives on the far side of the reading direction
  const sign = document.documentElement.dir === 'rtl' ? 1 : -1;
  let drag = null;

  stage.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button')) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    drag = { x: event.clientX, y: event.clientY, dx: 0, dy: 0, at: performance.now(), live: false };
  }, { passive: true });

  stage.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.live) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
      drag.live = true;
      img.style.transition = 'none';
    }
    drag.dx = dx;
    drag.dy = dy;
    // a wall at either end, so the ends feel like ends rather than a dead drag
    const index = state.lightbox?.index ?? 0;
    const atEnd = (dx * sign > 0 && index >= photos.length - 1) || (dx * sign < 0 && index <= 0);
    const travel = atEnd ? dx * 0.28 : dx;
    img.style.transform = `translate3d(${travel}px, 0, 0) scale(${1 - Math.min(0.06, Math.abs(travel) / 2400)})`;
  }, { passive: true });

  const settle = (event) => {
    if (!drag) return;
    const wasLive = drag.live;
    const dx = drag.dx;
    const elapsed = Math.max(1, performance.now() - drag.at);
    const speed = Math.abs(dx) / elapsed;
    drag = null;
    if (!wasLive) return;
    const width = stage.clientWidth || 320;
    const passed = Math.abs(dx) > Math.max(48, width * 0.18) || (speed > 0.4 && Math.abs(dx) > 24);
    const index = state.lightbox?.index ?? 0;
    const forward = dx * sign > 0;
    const target = passed ? (forward ? index + 1 : index - 1) : index;
    if (target !== index && target >= 0 && target < photos.length) {
      state.lightbox = { index: target };
      renderOverlay();
      return;
    }
    img.style.transition = 'transform 220ms cubic-bezier(0.2, 0.9, 0.2, 1)';
    img.style.transform = '';
  };
  stage.addEventListener('pointerup', settle, { passive: true });
  stage.addEventListener('pointercancel', settle, { passive: true });
}

function bindCrop() {
  const stage = document.getElementById('crop-stage');
  const slider = document.getElementById('crop-zoom');
  if (!stage) return;
  const c = state.crop;
  const points = new Map();
  let start = null;

  const mid = () => {
    const [a, b] = [...points.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const span = () => {
    const [a, b] = [...points.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const rebase = () => {
    const first = [...points.values()][0];
    start = {
      x: c.x, y: c.y, zoom: c.zoom,
      ox: first ? first.x : 0, oy: first ? first.y : 0,
      mx: points.size > 1 ? mid().x : 0, my: points.size > 1 ? mid().y : 0,
      span: points.size > 1 ? span() : 0,
    };
  };

  stage.addEventListener('pointerdown', (event) => {
    try { stage.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    rebase();
  });

  stage.addEventListener('pointermove', (event) => {
    if (!points.has(event.pointerId)) return;
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!start) return;

    if (points.size > 1) {
      // two fingers: the distance between them is the zoom, their midpoint is
      // the pan, so the photo stays put under the gesture
      const d = span();
      if (start.span > 0 && d > 0) c.zoom = Math.min(4, Math.max(1, start.zoom * (d / start.span)));
      const m = mid();
      c.x = start.x + (m.x - start.mx);
      c.y = start.y + (m.y - start.my);
    } else {
      const p = points.get(event.pointerId);
      c.x = start.x + (p.x - start.ox);
      c.y = start.y + (p.y - start.oy);
    }
    paintCrop();
  });

  const lift = (event) => {
    points.delete(event.pointerId);
    if (points.size === 0) start = null;
    else rebase(); // one finger left: it takes over from where the pinch ended
  };
  stage.addEventListener('pointerup', lift);
  stage.addEventListener('pointercancel', lift);

  stage.addEventListener('wheel', (event) => {
    event.preventDefault();
    c.zoom = Math.min(4, Math.max(1, c.zoom * (event.deltaY < 0 ? 1.08 : 0.926)));
    paintCrop();
  }, { passive: false });

  slider?.addEventListener('input', () => {
    c.zoom = Number(slider.value);
    paintCrop();
  });

  const img = document.getElementById('crop-img');
  if (img.complete && img.naturalWidth) paintCrop();
  else img.addEventListener('load', () => paintCrop(), { once: true });
}

function openCrop(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    state.crop = { src: url, w: img.naturalWidth, h: img.naturalHeight, zoom: 1, x: 0, y: null };
    renderOverlay();
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    toast(t('account.photoFailed') || 'Could not read that image.');
  };
  img.src = url;
}

function closeCrop() {
  if (state.crop?.src) URL.revokeObjectURL(state.crop.src);
  state.crop = null;
  renderOverlay();
}

/** The circle he approved, at avatar size: 512 square, the same framing. */
async function saveCrop() {
  const c = state.crop;
  if (!c) return;
  const img = document.getElementById('crop-img');
  const k = c.k || 1;
  const S = c.S || 1;
  const sx = c.w / 2 - (S / 2 + c.x) / k;
  const sy = c.h / 2 - (S / 2 + c.y) / k;
  const side = S / k;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 512, 512);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, 512, 512);
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.92));
  if (!blob) return toast(t('account.photoFailed') || 'Could not save that photo.');

  const form = new FormData();
  form.append('avatar', blob, 'avatar.jpg');
  try {
    const result = await api('/api/me/avatar', { method: 'POST', body: form });
    state.user = { ...state.user, avatar_url: result.avatar_url };
    closeCrop();
    render();
    toast(t('crop.saved'));
  } catch (error) {
    toast(error.message);
  }
}

function renderOverlay() {
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'overlay';
    document.body.appendChild(overlay);
  }

  const parts = [];
  if (state.lightbox) parts.push(lightbox());
  if (state.drawer) parts.push(drawerAccount());
  if (state.crop) parts.push(cropSheet());
  if (state.member) parts.push(memberCard());
  if (state.sheet) {
    parts.push({
      'new-album': sheetNewAlbum,
      invite: sheetInvite,
      upload: sheetUpload,
      account: sheetAccount,
      invites: sheetInvites,
      'ios-guide': sheetIosGuide,
      confirm: sheetConfirm,
      'album-menu': sheetAlbumMenu,
      members: sheetMembers,
    }[state.sheet.type]?.() || '');
  }
  overlay.innerHTML = parts.join('');

  // A sheet's head sits outside its scroll port: wrap everything after the head
  // in a scrolling body, in one place, so no sheet can be built the other way.
  overlay.querySelectorAll('.sheet').forEach((sheet) => {
    const head = sheet.querySelector(':scope > .sheet-head');
    if (!head || sheet.querySelector(':scope > .sheet-body')) return;
    const body = document.createElement('div');
    body.className = 'sheet-body';
    while (head.nextSibling) body.appendChild(head.nextSibling);
    sheet.appendChild(body);
  });

  const open = Boolean(state.lightbox || state.sheet || state.drawer || state.crop || state.member);
  document.body.style.overflow = open ? 'hidden' : '';

  hydrateImages(overlay);
  if (state.lightbox) bindLightboxSwipe();
  if (state.crop) bindCrop();
  if (state.sheet && state.sheet.type !== 'confirm') {
    // a field takes focus; a sheet with nothing to type into keeps focus where it
    // was, so opening one does not put a ring on the close button
    const focusable = overlay.querySelector('.sheet input:not([type="hidden"]), .sheet textarea');
    if (focusable) setTimeout(() => focusable.focus({ preventScroll: true }), 60);
  }
}

function hydrateImages(scope) {
  scope.querySelectorAll('img[data-img]').forEach((img) => {
    if (img.complete && img.naturalWidth > 0) {
      img.classList.add('loaded');
    } else {
      img.addEventListener('load', () => img.classList.add('loaded'), { once: true });
    }
  });
}

function render() {
  // A note about a failed confirmation must not outlive the confirmation: once
  // the account is verified, it goes away wherever the news came from.
  if (state.emailVerified) showVerifyNote(null);

  renderApp();
  renderOverlay();
}

/* ------------------------------------------------------------------ data */

async function loadInvites() {
  try {
    const { invites } = await api('/api/invites');
    state.invites = invites || [];
  } catch {
    state.invites = [];
  }
}

async function loadInviteLinks() {
  if (!state.album) return;
  try {
    state.links = await api(`/api/albums/${state.album.album.id}/invite-links`);
  } catch {
    state.links = { links: [], remaining: 0, quota: 5, expires_in_days: 7 };
  }
}

async function loadAlbums() {
  const { albums } = await api('/api/albums');
  state.albums = albums;
  state.view = 'albums';
  render();
}

async function loadAlbum(id) {
  const data = await api(`/api/albums/${id}`);
  state.album = data;
  state.view = 'album';
  render();
}

async function route() {
  const hash = location.hash.replace(/^#/, '');
  const match = hash.match(/^\/albums\/(\d+)$/);

  // /join/<token> is a real path, so the link works when it is pasted anywhere.
  const join = location.pathname.match(/^\/join\/([A-Za-z0-9_-]{16,64})\/?$/);
  if (join) {
    await loadJoin(join[1]);
    state.view = 'join';
    render();
    return;
  }

  if (!state.user) {
    state.view = 'auth';
    render();
    return;
  }

  if (match) {
    try {
      await loadAlbum(match[1]);
    } catch (error) {
      toast(error.message);
      location.hash = '#/';
    }
    return;
  }

  try {
    await loadAlbums();
  } catch (error) {
    toast(error.message);
  }
}

/**
 * Confirming in another tab, another browser or the phone's mail app happens
 * outside this page. When it comes back to the foreground the state is checked
 * again, so the app never insists the address is unconfirmed after it was.
 */
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  if (!state.user || !state.verificationRequired || state.emailVerified) return;
  try {
    const me = await api('/api/me');
    if (me && me.email_verified && !state.emailVerified) {
      state.emailVerified = true;
      render();
      toast(t('verify.done'));
    }
  } catch {
    /* offline: keep what we have */
  }
});

/**
 * The line that tells a person what happened to their confirmation. It stays
 * until it is answered: a toast alone left them guessing.
 */
function showVerifyNote(kind) {
  const el = document.getElementById('verify-note');
  if (!el) return;
  if (!kind) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  const canRetry = kind === 'expired' && state.user;
  el.innerHTML = `
    <div class="verify-note-inner">
      <span class="verify-note-text">${esc(t(kind === 'expired' ? 'verify.expired' : 'verify.done'))}</span>
      ${canRetry ? `<button class="btn btn-quiet sm" data-action="send-verify">${t('verify.send')}</button>` : ''}
    </div>`;
  el.hidden = false;
}

/**
 * Landing back from a confirmation link. The account is the authority here, not
 * the query string: the phone's mail app and the sending relay both fetch a
 * letter's link before the person taps it, so a link that looks spent can be
 * the confirmation that already landed. Ask the account, then paint. Only an
 * account that is genuinely unconfirmed hears that the link is used up, and it
 * gets the button that sends a fresh one instead of being left stuck.
 */
async function settleVerify(landed) {
  let me = null;
  try {
    me = await api('/api/me');
  } catch {
    /* offline: fall back to what the link said */
  }
  if (me) {
    state.user = me.user || state.user;
    state.emailVerified = Boolean(me.email_verified);
    state.verificationRequired = Boolean(me.verification_required);
  } else if (landed === 'ok') {
    state.emailVerified = true;
  }
  render();
  if (state.emailVerified) {
    showVerifyNote(null);
    toast(t('verify.done'));
    return;
  }
  showVerifyNote('expired');
  toast(t('verify.expired'));
}

async function boot() {
  try {
    const { user, limits, email_verified, verification_required } = await api('/api/me');
    state.user = user;
    state.emailVerified = Boolean(email_verified);
    state.verificationRequired = Boolean(verification_required);
    if (limits && limits.maxUploadMb) state.limits = limits;
    if (user) await loadInvites();
  } catch {
    state.user = null;
  }
  await route();

  // Landing back from a confirmation link. The query is dropped so a reload
  // does not replay it.
  const landed = new URLSearchParams(location.search).get('verify');
  if (landed) {
    history.replaceState(null, '', location.pathname + location.hash);
    await settleVerify(landed);
  }

  const firstVisit = state.user && !localStorage.getItem(`zk.welcome.${state.user.id}`);
  if (firstVisit) {
    state.welcome = true;
    showWelcome();
  }

  // iOS gives no install prompt, so it gets a two-step guide instead — once,
  // in Safari only, and never when the app is already running standalone.
  if (
    state.user &&
    !firstVisit &&
    isIosSafari() &&
    !isStandalone() &&
    !localStorage.getItem('zk.iosGuide')
  ) {
    setTimeout(() => {
      if (!state.sheet && !state.lightbox) {
        state.sheet = { type: 'ios-guide' };
        renderOverlay();
      }
    }, 900);
  }
}


/* ------------------------------------------------------- joining by a link */

function viewJoin() {
  const join = state.join || { loading: true };
  const mark = '<img class="join-mark" src="/icons/logo-mark.png" alt="" width="88" height="88" />';

  if (join.loading) {
    return `
      <main class="main"><div class="shell join-screen">
        ${mark}
        <div class="join-card"><span class="spinner"></span></div>
      </div></main>
    `;
  }

  // The link is fine and unused: the account holding it just has not confirmed
  // its address yet. Saying "no such link" here would send somebody hunting for
  // a copy of a link that is already open in front of them.
  if (!join.valid && join.code === 'EMAIL_UNVERIFIED') {
    const email = (state.user && state.user.email) || '';
    return `
      <main class="main"><div class="shell join-screen">
        ${mark}
        <div class="join-card">
          <p class="eyebrow">${t('join.verify.title')}</p>
          <p class="join-sub">${t('join.verify.body', { email })}</p>
          <button class="btn btn-primary join-cta" data-action="send-verify">${t('join.verify.send')}</button>
          <button class="btn btn-quiet" data-action="join-retry">${t('join.verify.retry')}</button>
        </div>
      </div></main>
    `;
  }

  if (!join.valid) {
    const reason = {
      INVITE_USED: t('join.dead.used'),
      INVITE_REVOKED: t('join.dead.revoked'),
      INVITE_EXPIRED: t('join.dead.expired'),
    }[join.code] || t('join.dead.missing');
    return `
      <main class="main"><div class="shell join-screen">
        ${mark}
        <div class="join-card">
          <p class="eyebrow">${t('join.dead.title')}</p>
          <p class="join-sub">${esc(reason)}</p>
          <a class="btn btn-outline" href="/#/">${t('app.name')}</a>
        </div>
      </div></main>
    `;
  }

  return `
    <main class="main"><div class="shell join-screen">
      ${mark}
      <div class="join-card${join.cover_url ? ' has-cover' : ''}">
        ${join.cover_url ? `<img class="join-cover" src="${esc(join.cover_url)}" alt="" data-img />` : ''}
        <p class="eyebrow">${t('join.title')}</p>
        <h1 class="join-name">${esc(join.album_name)}</h1>
        <p class="join-by">${t('join.by', { name: join.owner_name })}</p>
        <p class="join-meta">
          ${countLabel(join.photo_count, 'photo')} · ${countLabel(join.member_count, 'member')}
        </p>
        ${state.user
          ? join.joined
            ? `<a class="btn btn-primary join-cta" href="/#/albums/${join.album_id}">${t('join.open')}</a>`
            : `<button class="btn btn-primary join-cta" data-action="join-accept">${t('join.cta')}</button>`
          : `<button class="btn btn-primary join-cta" data-action="join-auth">${t('join.needAccount')}</button>`}
      </div>
    </div></main>
  `;
}

/** One join, from either button: the first try and the try after confirming
 *  the address behave the same, and an unconfirmed address keeps the card that
 *  explains what to do instead of turning into a dead link. */
async function completeJoin() {
  const token = state.joinToken;
  try {
    const joined = await api(`/api/join/${encodeURIComponent(token)}`, { method: 'POST' });
    sessionStorage.removeItem('zk.join');
    state.join = null;
    state.view = 'album';
    await loadAlbums();
    await loadAlbum(joined.album_id);
    history.replaceState(null, '', `/#/albums/${joined.album_id}`);
    toast(t('toast.albumReady'));
  } catch (error) {
    state.join = { valid: false, code: error.code || 'INVITE_NOT_FOUND' };
    render();
    if (error.code === 'EMAIL_UNVERIFIED') toast(error.message);
  }
}

async function loadJoin(token) {
  state.joinToken = token;
  state.join = { loading: true };
  try {
    const preview = await api(`/api/join/${encodeURIComponent(token)}`);
    state.join = preview;
  } catch (error) {
    state.join = { valid: false, code: error.code || 'INVITE_NOT_FOUND' };
  }
}

/* -------------------------------------------------------------- uploads */

/**
 * Phone photos are routinely 4-8 MB, which is more than some hosts accept in a
 * single request. Anything over ~1.8 MB is re-encoded in the browser to a
 * 2000px JPEG first: same memory on screen, a fraction of the bytes.
 */
async function shrinkForUpload(file) {
  const SOFT_LIMIT = 1.8 * 1024 * 1024;
  const MAX_SIDE = 2000;
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.size <= SOFT_LIMIT) {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

function uploadPhotos(albumId, files, caption, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/albums/${albumId}/photos`);
    xhr.withCredentials = true;

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    });

    xhr.addEventListener('load', () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(serverMessage(data) || t('err.upload')));
    });
    xhr.addEventListener('error', () => reject(new Error(t('err.network'))));

    const form = new FormData();
    for (const file of files) form.append('photos', file);
    if (caption) form.append('caption', caption);
    xhr.send(form);
  });
}

function renderPicked() {
  const picked = document.getElementById('picked');
  if (!picked) return;
  picked.innerHTML = state.files.map((file, index) => {
    const url = URL.createObjectURL(file);
    return `
      <figure>
        <img src="${url}" alt="${esc(file.name)}" />
        <button class="remove" type="button" data-action="unpick" data-index="${index}" aria-label="${t('picker.remove')}">
          ${icon('close')}
        </button>
      </figure>`;
  }).join('');
}

/* --------------------------------------------------------------- actions */

function closeAll() {
  state.sheet = null;
  state.lightbox = null;
  state.files = [];
  renderOverlay();
}

function openPhoto(index) {
  state.lightbox = { index };
  renderOverlay();
}

function stepPhoto(delta) {
  if (!state.lightbox) return;
  const photos = state.album?.photos || [];
  const next = state.lightbox.index + delta;
  if (next < 0 || next >= photos.length) return;
  state.lightbox.index = next;

  // update in place so the chrome does not re-animate
  const photo = photos[next];
  const stage = overlay.querySelector('[data-lightbox-img]');
  if (stage) {
    stage.src = photo.url;
    stage.alt = photo.caption || '';
    stage.style.animation = 'none';
    void stage.offsetWidth;
    stage.style.animation = '';
  }
  const bar = overlay.querySelector('.lightbox-bar .avatar');
  if (bar) {
    bar.outerHTML = avatarHtml(
      { name: photo.uploader_name, avatar_url: photo.uploader_avatar_url, tier: photo.uploader_tier },
      'sm',
    );
  }
  const name = overlay.querySelector('.lightbox-bar .name');
  if (name) name.textContent = photo.uploader_name;
  const when = overlay.querySelector('.lightbox-bar .when');
  if (when) {
    when.textContent = timeAgo(photo.created_at);
    when.title = fullDate(photo.created_at);
  }
  const counter = overlay.querySelector('.lightbox-counter');
  if (counter) counter.textContent = `${AR(next + 1)} / ${AR(photos.length)}`;
  const caption = overlay.querySelector('.lightbox-caption');
  if (caption) caption.textContent = photo.caption || '';
  const prev = overlay.querySelector('[data-action="prev-photo"]');
  const nextBtn = overlay.querySelector('[data-action="next-photo"]');
  if (prev) prev.disabled = next === 0;
  if (nextBtn) nextBtn.disabled = next === photos.length - 1;
  const del = overlay.querySelector('[data-action="delete-photo"]');
  if (del) {
    const canDelete = photo.uploader_id === state.user?.id || state.album.album.owner_id === state.user?.id;
    del.classList.toggle('hidden', !canDelete);
  }
}

document.addEventListener('click', async (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;

  switch (action) {
    case 'tab':
      state.authMode = target.dataset.mode;
      renderApp();
      return;

    case 'dismiss-ios-guide':
      localStorage.setItem('zk.iosGuide', '1');
      state.sheet = null;
      renderOverlay();
      return;

    case 'member':
      state.member = { id: Number(target.dataset.user) };
      renderOverlay();
      // the back button closes the card, like the drawer and every panel over the page
      if (!(history.state && history.state.zkMember)) {
        try { history.pushState({ zkMember: true }, '', location.href); } catch { /* history is not always writable */ }
      }
      return;

    case 'close-member':
      if (event.target.closest('.member-card') && !event.target.closest('[data-action="close-member"]')) return;
      state.member = null;
      renderOverlay();
      if (history.state && history.state.zkMember) history.back();
      return;

    case 'member-gold': {
      const userId = Number(target.dataset.user);
      const nextTier = String(target.dataset.tier || 'gold');
      target.disabled = true;
      try {
        const result = await api(`/api/members/${userId}/tier`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tier: nextTier }),
        });
        const members = (state.album && state.album.members) || [];
        const person = members.find((m) => Number(m.id) === userId);
        if (person) person.tier = result.member.tier;
        state.member = { id: userId };
        renderOverlay();
        toast(nextTier === 'gold' ? t('member.goldGiven') : t('member.goldTaken'));
      } catch (error) {
        target.disabled = false;
        toast(error.message);
      }
      return;
    }

    case 'crop-cancel':
      closeCrop();
      return;

    case 'crop-use':
      await saveCrop();
      return;

    case 'invites':
      state.sheet = { type: 'invites' };
      renderOverlay();
      return;

    case 'accept-invite': {
      const albumId = Number(target.dataset.album);
      try {
        await api(`/api/invites/${albumId}/accept`, { method: 'POST' });
        await loadInvites();
        await loadAlbums();
        state.sheet = null;
        renderOverlay();
        toast(t('invites.accepted'));
        location.hash = `#/albums/${albumId}`;
        await loadAlbum(albumId);
      } catch (error) {
        toast(error.message);
      }
      return;
    }

    case 'decline-invite': {
      const albumId = Number(target.dataset.album);
      try {
        await api(`/api/invites/${albumId}/decline`, { method: 'POST' });
        await loadInvites();
        await loadAlbums();
        render();
        toast(t('invites.declined'));
      } catch (error) {
        toast(error.message);
      }
      return;
    }

    case 'welcome-skip':
      hideWelcome();
      return;

    case 'welcome-album':
      hideWelcome();
      state.sheet = { type: 'new-album' };
      renderOverlay();
      return;

    case 'welcome-invite': {
      hideWelcome();
      if (!state.albums.length) {
        toast(t('welcome.needAlbum'));
        state.sheet = { type: 'new-album' };
        renderOverlay();
        return;
      }
      const first = state.albums[0];
      try {
        if (!state.album || state.album.album.id !== first.id) await loadAlbum(first.id);
        state.sheet = { type: 'invite' };
        renderOverlay();
      } catch (error) {
        toast(error.message);
      }
      return;
    }

    case 'set-theme': {
      // The colours are driven by CSS variables on the root, so the cross-fade
      // has to play on the DOM that is already on screen. Re-rendering now would
      // replace every node and there would be nothing left to transition; the
      // re-render lands after the fade instead, and only the few controls whose
      // markup depends on the theme change with it.
      setTheme(target.dataset.value);
      clearTimeout(themeRenderTimer);
      themeRenderTimer = setTimeout(render, 300);
      return;
    }

    case 'set-lang':
      setLang(target.dataset.value);
      render();
      return;

    case 'reload-sessions':
      state.sessions = null;
      state.sessionsError = false;
      renderOverlay();
      loadSessions();
      return;

    case 'share-app': {
      // The phone's own share sheet when the browser has one, and the link on the
      // clipboard when it does not. Either way the button says what happened, so
      // nobody is left guessing whether the link went anywhere.
      const url = APP_URL;
      const label = t('inviteApp.cta');
      if (navigator.share) {
        try {
          await navigator.share({ title: t('app.name'), text: t('inviteApp.shareText'), url });
          return;
        } catch (error) {
          if (error && error.name === 'AbortError') return; // they closed the share sheet
        }
      }
      let copied = false;
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        const box = document.createElement('textarea');
        box.value = url;
        box.setAttribute('readonly', '');
        box.style.position = 'fixed';
        box.style.opacity = '0';
        document.body.appendChild(box);
        box.select();
        try { copied = document.execCommand('copy'); } catch { copied = false; }
        box.remove();
      }
      const btn = document.getElementById('invite-app-btn');
      if (btn) {
        btn.classList.toggle('is-copied', copied);
        btn.innerHTML = `${icon(copied ? 'check' : 'share', 'sm')} <span>${copied ? t('inviteApp.copied') : label}</span>`;
        clearTimeout(btn._reset);
        btn._reset = setTimeout(() => {
          btn.classList.remove('is-copied');
          btn.innerHTML = `${icon('share', 'sm')} <span>${label}</span>`;
        }, 2600);
      }
      return;
    }

    case 'install': {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      deferredPrompt = null;
      if (choice.outcome === 'accepted') toast(t('toast.installing'));
      renderOverlay();
      return;
    }

    case 'back':
      if (history.length > 1) history.back();
      else location.hash = '#/';
      return;

    case 'members':
      state.sheet = { type: 'members' };
      renderOverlay();
      if (!(history.state && history.state.zkMembers)) {
        try { history.pushState({ zkMembers: true }, '', location.href); } catch { /* history is not always writable */ }
      }
      return;

    case 'new-album':
      state.sheet = { type: 'new-album' };
      renderOverlay();
      return;

    case 'invite':
      state.sheet = { type: 'invite' };
      state.links = null;
      renderOverlay();
      await loadInviteLinks();
      renderOverlay();
      return;

    case 'new-invite-link': {
      const albumId = state.album.album.id;
      try {
        const made = await api(`/api/albums/${albumId}/invite-links`, { method: 'POST' });
        state.links = {
          links: [made.link, ...((state.links && state.links.links) || [])],
          remaining: made.remaining,
          quota: made.quota,
          expires_in_days: made.expires_in_days,
        };
        renderOverlay();
        await copyText(made.link.url);
        toast(t('invite.copied'));
      } catch (error) {
        toast(error.message);
        await loadInviteLinks();
        renderOverlay();
      }
      return;
    }

    case 'copy-link':
      await copyText(target.dataset.url);
      toast(t('invite.copied'));
      return;

    case 'revoke-link': {
      const albumId = state.album.album.id;
      try {
        await api(`/api/albums/${albumId}/invite-links/${encodeURIComponent(target.dataset.token)}`, { method: 'DELETE' });
        await loadInviteLinks();
        renderOverlay();
        toast(t('invite.revoked'));
      } catch (error) {
        toast(error.message);
      }
      return;
    }

    case 'join-accept':
    case 'join-retry':
      await completeJoin();
      return;

    case 'join-auth':
      sessionStorage.setItem('zk.join', state.joinToken);
      state.authMode = 'login';
      state.view = 'auth';
      history.replaceState(null, '', '/#/');
      render();
      return;

    case 'upload':
      state.files = [];
      state.sheet = { type: 'upload' };
      renderOverlay();
      return;

    case 'account':
      state.sheet = { type: 'account' };
      state.sessions = null;
      renderOverlay();
      loadSessions();
      return;

    case 'send-verify': {
      if (target.dataset.busy === '1') return;
      target.dataset.busy = '1';
      try {
        await api('/api/auth/verify/send', { method: 'POST' });
        showVerifyNote(null);
        toast(t('verify.sent'));
      } catch (error) {
        toast(error.message);
      }
      target.dataset.busy = '';
      return;
    }

    case 'revoke-session': {
      try {
        await api(`/api/sessions/${encodeURIComponent(target.dataset.sid)}`, { method: 'DELETE' });
        toast(t('sessions.revoked'));
        await loadSessions();
      } catch (error) {
        toast(error.message);
      }
      return;
    }

    case 'revoke-others': {
      try {
        await api('/api/sessions', { method: 'DELETE' });
        toast(t('sessions.revoked'));
        await loadSessions();
      } catch (error) {
        toast(error.message);
      }
      return;
    }

    case 'album-menu':
      state.sheet = { type: 'album-menu' };
      renderOverlay();
      return;

    case 'pick-cover': {
      const input = document.getElementById('cover-input');
      if (input) input.click();
      return;
    }

    case 'reset-cover': {
      const albumId = state.album.album.id;
      try {
        await api(`/api/albums/${albumId}/cover`, { method: 'DELETE' });
        state.sheet = null;
        // Ask the server what the album looks like now: automatic means the
        // newest photo, which the server picks, so the cover is still there the
        // moment the sheet closes instead of coming back on the next reload.
        await loadAlbum(albumId);
        toast(t('cover.resetDone'));
      } catch (error) {
        toast(error.message);
      }
      return;
    }

    case 'toggle-cover-blur': {
      const albumId = state.album.album.id;
      const next = state.album.album.cover_blur ? 0 : 1;
      try {
        await api(`/api/albums/${albumId}/cover-blur`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ blur: Boolean(next) }),
        });
        state.album.album.cover_blur = next;
        const card = state.albums.find((a) => a.id === albumId);
        if (card) card.cover_blur = next;
        state.sheet = { type: 'album-menu' };
        render();
        toast(next ? t('cover.blurOn') : t('cover.blurOff'));
      } catch (error) {
        toast(error.message);
      }
      return;
    }

    case 'delete-album':
      state.sheet = {
        type: 'confirm',
        title: t('confirm.album.title'),
        message: t('confirm.album.body'),
        confirmLabel: t('confirm.album.ok'),
        payload: { kind: 'album', albumId: state.album.album.id },
      };
      renderOverlay();
      return;

    case 'open-photo':
      openPhoto(Number(target.dataset.index));
      return;

    case 'prev-photo':
      stepPhoto(-1);
      return;

    case 'next-photo':
      stepPhoto(1);
      return;

    case 'close-lightbox':
      closeOverlay(() => {
        state.lightbox = null;
        renderOverlay();
      });
      return;

    case 'close-drawer':
      if (event.target.closest('.drawer') && !event.target.closest('[data-action="close-drawer"]')) return;
      closeDrawer();
      return;

    case 'close-sheet':
      // clicking the sheet card itself must not close it
      if (event.target.closest('.sheet') && !event.target.closest('[data-action="close-sheet"]')) return;
      const wasMembers = Boolean(state.sheet && state.sheet.type === 'members');
      closeOverlay(() => {
        if (state.sheet && state.sheet.type === 'ios-guide') localStorage.setItem('zk.iosGuide', '1');
        state.sheet = null;
        state.files = [];
        renderOverlay();
        if (wasMembers && history.state && history.state.zkMembers) history.back();
      });
      return;

    case 'logout':
      await api('/api/auth/logout', { method: 'POST' });
      await clearCachedMedia();
      state.user = null;
      state.albums = [];
      state.album = null;
      state.authMode = 'login';
      closeAll();
      location.hash = '#/';
      state.view = 'auth';
      renderApp();
      return;

    case 'unpick': {
      const index = Number(target.dataset.index);
      state.files.splice(index, 1);
      renderPicked();
      return;
    }

    case 'delete-photo': {
      const photo = state.album.photos[state.lightbox.index];
      state.sheet = {
        type: 'confirm',
        title: t('confirm.photo.title'),
        message: t('confirm.photo.body'),
        confirmLabel: t('confirm.photo.ok'),
        payload: { kind: 'photo', photoId: photo.id },
      };
      renderOverlay();
      return;
    }

    case 'confirm': {
      const payload = state.sheet?.payload || {};
      try {
        if (payload.kind === 'photo') {
          await api(`/api/albums/${state.album.album.id}/photos/${payload.photoId}`, { method: 'DELETE' });
          state.sheet = null;
          state.lightbox = null;
          await loadAlbum(state.album.album.id);
          toast(t('toast.photoDeleted'));
        } else if (payload.kind === 'album') {
          await api(`/api/albums/${payload.albumId}`, { method: 'DELETE' });
          state.sheet = null;
          toast(t('toast.albumDeleted'));
          location.hash = '#/';
          await loadAlbums();
        }
      } catch (error) {
        state.sheet = null;
        renderOverlay();
        toast(error.message);
      }
      return;
    }

    default:
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (state.drawer) { closeDrawer(); return; }
    if (state.sheet) { state.sheet = null; renderOverlay(); return; }
    if (state.lightbox) { state.lightbox = null; renderOverlay(); return; }
  }
  if (state.lightbox) {
    if (event.key === 'ArrowLeft') { event.preventDefault(); stepPhoto(1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); stepPhoto(-1); }
  }
});

document.addEventListener('change', async (event) => {
  if (event.target.id === 'cover-input') {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const form = new FormData();
    form.append('cover', file);
    try {
      const result = await api(`/api/albums/${state.album.album.id}/cover`, { method: 'POST', body: form });
      state.album.album.cover_url = result.cover_url;
      state.coverFresh = true;
      state.sheet = null;
      render();
      toast(t('cover.saved'));
      setTimeout(() => {
        state.coverFresh = false;
      }, 900);
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (event.target.id === 'avatar-input') {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    openCrop(file);
    return;
  }

  if (event.target.id === 'photo-input') {
    state.files = Array.from(event.target.files || []).slice(0, 12);
    renderPicked();
  }
});

document.addEventListener('submit', async (event) => {
  const form = event.target;

  if (form.id === 'auth-form') {
    event.preventDefault();
    const errorEl = document.getElementById('auth-error');
    const submit = form.querySelector('button[type="submit"]');
    const payload = { email: form.email.value.trim(), password: form.password.value };
    if (state.authMode === 'signup') payload.name = form.name.value.trim();

    errorEl.textContent = '';
    submit.disabled = true;
    submit.innerHTML = '<span class="spinner"></span>';
    try {
      const result = await api(`/api/auth/${state.authMode === 'signup' ? 'signup' : 'login'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      state.user = result.user;
      await loadInvites();
      await loadAlbums();
      const pendingJoin = sessionStorage.getItem('zk.join');
      if (pendingJoin) {
        sessionStorage.removeItem('zk.join');
        location.href = `/join/${pendingJoin}`;
        return;
      }
      if (!localStorage.getItem(`zk.welcome.${state.user.id}`)) {
        state.welcome = true;
        showWelcome();
      }
    } catch (error) {
      errorEl.textContent = error.message;
      submit.disabled = false;
      submit.textContent = state.authMode === 'signup' ? t('auth.submitSignup') : t('auth.submitLogin');
    }
    return;
  }

  if (form.id === 'password-form') {
    event.preventDefault();
    const errorEl = document.getElementById('password-error');
    const submit = form.querySelector('button[type="submit"]');
    errorEl.textContent = '';
    if (form.next.value !== form.confirm.value) {
      errorEl.textContent = t('pw.mismatch');
      return;
    }
    submit.disabled = true;
    submit.innerHTML = '<span class="spinner"></span>';
    try {
      await api('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current: form.current.value, next: form.next.value }),
      });
      form.reset();
      toast(t('pw.saved'));
      await loadSessions();
    } catch (error) {
      errorEl.textContent = error.message;
    }
    submit.disabled = false;
    submit.textContent = t('pw.save');
    return;
  }

  if (form.id === 'album-form') {
    event.preventDefault();
    const errorEl = document.getElementById('album-error');
    const submit = form.querySelector('button[type="submit"]');
    errorEl.textContent = '';
    submit.disabled = true;
    try {
      const { album } = await api('/api/albums', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.value.trim(),
          description: form.description.value.trim(),
        }),
      });
      state.sheet = null;
      toast(t('toast.albumReady'));
      location.hash = `#/albums/${album.id}`;
      await loadAlbum(album.id);
    } catch (error) {
      errorEl.textContent = error.message;
      submit.disabled = false;
    }
    return;
  }

  if (form.id === 'invite-form') {
    event.preventDefault();
    const errorEl = document.getElementById('invite-error');
    const submit = form.querySelector('button[type="submit"]');
    errorEl.textContent = '';
    submit.disabled = true;
    try {
      const result = await api(`/api/albums/${state.album.album.id}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.email.value.trim() }),
      });
      // One answer for everyone: the invite either went out or the person is
      // already in the album, and the screen must not say which.
      toast(t('invite.pending'));
      await loadAlbum(state.album.album.id);
      state.sheet = { type: 'invite' };
      renderOverlay();
    } catch (error) {
      errorEl.textContent = error.message;
      submit.disabled = false;
    }
    return;
  }

  if (form.id === 'upload-form') {
    event.preventDefault();
    const errorEl = document.getElementById('upload-error');
    const submit = document.getElementById('upload-submit');
    const progress = document.getElementById('progress');
    const fill = document.getElementById('progress-fill');
    const pct = document.getElementById('progress-pct');
    const text = document.getElementById('progress-text');
    errorEl.textContent = '';

    if (!state.files.length) {
      errorEl.textContent = t('err.pickOne');
      return;
    }

    const albumId = state.album.album.id;
    const caption = document.getElementById('caption').value.trim();

    submit.disabled = true;
    submit.innerHTML = '<span class="spinner"></span>';
    progress.classList.remove('hidden');
    text.textContent = t('upload.preparing');

    try {
      const prepared = await Promise.all(state.files.map(shrinkForUpload));
      const cap = state.limits.maxUploadMb * 1024 * 1024;
      const tooBig = prepared.find((file) => file.size > cap);
      if (tooBig) {
        throw new Error(t('err.tooBig', { name: tooBig.name, mb: AR(state.limits.maxUploadMb) }));
      }
      text.textContent = t('upload.uploading');
      await uploadPhotos(albumId, prepared, caption, (ratio) => {
        const value = Math.round(ratio * 100);
        fill.style.width = `${value}%`;
        pct.textContent = `${AR(value)}%`;
        if (ratio >= 1) text.textContent = t('upload.saving');
      });
      state.sheet = null;
      state.files = [];
      toast(t('toast.uploaded'));
      await loadAlbum(albumId);
    } catch (error) {
      errorEl.textContent = error.message;
      submit.disabled = false;
      submit.textContent = t('action.upload');
      progress.classList.add('hidden');
      fill.style.width = '0%';
    }
  }
});

window.addEventListener('hashchange', () => {
  if (state.user) route();
});

/* -------------------------------------------------- installable + offline */

let deferredPrompt = null;

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event;
  if (state.sheet?.type === 'account') renderOverlay();
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  toast(t('toast.installed'));
  if (state.sheet?.type === 'account') renderOverlay();
});

function setOffline(offline) {
  document.body.classList.toggle('offline', offline);
}

window.addEventListener('online', () => setOffline(false));
window.addEventListener('offline', () => setOffline(true));
setOffline(!navigator.onLine);

if ('serviceWorker' in navigator) {
  // A new shell takes over the moment it installs, but this page keeps running
  // the JavaScript it loaded with. That is how a fix can be live and still not
  // be the thing the person is looking at. When a newer shell claims a page that
  // an older one was already running, reload once so they are on it, and only
  // when nothing is open or being typed into.
  let controlled = Boolean(navigator.serviceWorker.controller);
  let reloadedForShell = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // The first claim of a page that had no worker is not an update: it is this
    // page's own install, and reloading for it would be a reload on first visit.
    if (!controlled) { controlled = true; return; }
    if (reloadedForShell) return;
    if (document.visibilityState !== 'visible') return;
    if (state.sheet || state.member || state.drawer || state.lightbox || state.crop) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
    reloadedForShell = true;
    location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

boot();
