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
  album: null,
  view: 'loading', // loading | auth | albums | album
  authMode: 'login',
  sheet: null, // { type: 'new-album' | 'invite' | 'upload' | 'account' | 'confirm', ... }
  lightbox: null, // { index }
  files: [],
  busy: false,
};

/* ------------------------------------------------------------------ utils */

const AR = (n) => Number(n).toLocaleString('ar-EG');

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));

const initial = (name) => (String(name || '?').trim().charAt(0) || '?').toUpperCase();

/** A quiet, stable colour per person — variety without the candy. */
function avatarStyle(name) {
  let hue = 0;
  for (const ch of String(name || '?')) hue = (hue * 31 + ch.codePointAt(0)) % 360;
  return `background:hsl(${hue} 26% 19%);color:hsl(${hue} 58% 82%);border-color:hsl(${hue} 26% 28%)`;
}

const relative = new Intl.RelativeTimeFormat('ar-EG', { numeric: 'auto' });
const dateFmt = new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'long' });
const dateTimeFmt = new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });

function timeAgo(iso) {
  const diff = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(diff);
  if (abs < 45) return 'دلوقتي';
  if (abs < 3600) return relative.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return relative.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return relative.format(Math.round(diff / 86400), 'day');
  return dateFmt.format(new Date(iso));
}

const fullDate = (iso) => dateTimeFmt.format(new Date(iso));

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
};

function icon(name, cls = '') {
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

/* -------------------------------------------------------------------- api */

async function api(path, options = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...options });
  let data = null;
  if ((res.headers.get('content-type') || '').includes('application/json')) {
    data = await res.json().catch(() => null);
  }
  if (!res.ok) {
    const error = new Error((data && data.error) || 'حصل خطأ، جرب تاني.');
    error.status = res.status;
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

/* ---------------------------------------------------------------- markup */

function appbar() {
  const onAlbums = state.view === 'albums';
  return `
    <header class="appbar">
      <a class="wordmark" href="#/" aria-label="ذكرياتنا">
        <span class="dot" aria-hidden="true"></span>
        ذكرياتنا
      </a>
      <span class="spacer"></span>
      <div class="appbar-actions">
        ${onAlbums ? `<button class="btn-icon accent" data-action="new-album" aria-label="ألبوم جديد">${icon('plus')}</button>` : ''}
        <button class="btn-icon" data-action="account" aria-label="حسابي">
          <span class="avatar" style="${avatarStyle(state.user?.name)}">${esc(initial(state.user?.name))}</span>
        </button>
      </div>
    </header>
  `;
}

function viewAuth() {
  const signup = state.authMode === 'signup';
  return `
    <div class="auth">
      <div class="auth-card view">
        <div class="auth-brand">
          <div class="mark">${icon('camera')}</div>
          <h1>${signup ? 'اعمل حسابك' : 'أهلاً بيك تاني'}</h1>
          <p>${signup
            ? 'حسابك لوحدك، والألبومات بتشاركها مع اللي تحبهم.'
            : 'سجّل دخول تكمل صورك وذكرياتك.'}</p>
        </div>

        <div class="segmented" role="tablist">
          <button role="tab" class="${signup ? '' : 'active'}" data-action="tab" data-mode="login">دخول</button>
          <button role="tab" class="${signup ? 'active' : ''}" data-action="tab" data-mode="signup">حساب جديد</button>
        </div>

        <form id="auth-form" novalidate>
          ${signup ? `
            <div class="field">
              <label for="name">الاسم</label>
              <input id="name" name="name" type="text" autocomplete="name" placeholder="يوسف" />
            </div>` : ''}
          <div class="field">
            <label for="email">الإيميل</label>
            <input id="email" name="email" type="email" autocomplete="email" placeholder="you@example.com" dir="ltr" />
          </div>
          <div class="field">
            <label for="password">الباسورد</label>
            <input id="password" name="password" type="password"
              autocomplete="${signup ? 'new-password' : 'current-password'}"
              placeholder="${signup ? '٨ حروف على الأقل' : '••••••••'}" dir="ltr" />
          </div>
          <div class="form-error" id="auth-error"></div>
          <button class="btn btn-primary auth-submit" type="submit">
            ${signup ? 'اعمل الحساب' : 'دخول'}
          </button>
        </form>
      </div>
    </div>
  `;
}

function albumCard(album) {
  const meta = [
    `${AR(album.photo_count)} صورة`,
    `${AR(album.member_count)} ${album.member_count === 1 ? 'عضو' : 'أعضاء'}`,
  ];
  if (album.owner_name) meta.push(album.owner_name);

  return `
    <a class="card" href="#/albums/${album.id}">
      <div class="card-media">
        ${album.cover_url
          ? `<img src="${esc(album.cover_url)}" alt="${esc(album.name)}" data-img />`
          : `<span class="placeholder">${icon('images', 'lg')}</span>`}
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

function viewAlbums() {
  const albums = state.albums;
  const photos = albums.reduce((sum, a) => sum + a.photo_count, 0);

  return `
    <main class="main">
      <div class="shell view">
        <header class="page-head">
          <div class="titles">
            <h1 class="page-title">ألبوماتك</h1>
            <p class="page-sub">${albums.length
              ? `${AR(albums.length)} ألبوم · ${AR(photos)} صورة`
              : 'لسه مفيش ألبومات'}</p>
          </div>
        </header>

        ${albums.length ? `
          <div class="feed">${albums.map(albumCard).join('')}</div>
        ` : `
          <div class="empty">
            <div class="glyph">${icon('images')}</div>
            <h2>ابدأ أول ألبوم</h2>
            <p>اجمع صوركم وذكرياتكم في مكان واحد، وابعت العزومة لزمايلك.</p>
            <button class="btn btn-primary" data-action="new-album">${icon('plus', 'sm')} ألبوم جديد</button>
          </div>
        `}
      </div>
    </main>
  `;
}

function memberAvatars(members, max = 3) {
  const shown = members.slice(0, max);
  return `<span class="avatar-row">${shown.map((m) =>
    `<span class="avatar sm" title="${esc(m.name)}" style="${avatarStyle(m.name)}">${esc(initial(m.name))}</span>`).join('')}</span>`;
}

function shot(photo, index) {
  return `
    <figure class="shot">
      <div class="shot-media" data-action="open-photo" data-index="${index}" role="button"
           tabindex="0" aria-label="افتح الصورة">
        <img src="${esc(photo.url)}" alt="${esc(photo.caption || '')}" loading="lazy" data-img />
      </div>
      <figcaption class="shot-body">
        ${photo.caption ? `<p class="shot-caption">${esc(photo.caption)}</p>` : ''}
        <div class="shot-meta">
          <span class="avatar sm" style="${avatarStyle(photo.uploader_name)}">${esc(initial(photo.uploader_name))}</span>
          <span class="who">${esc(photo.uploader_name)}</span>
          <span class="sep">·</span>
          <span title="${esc(fullDate(photo.created_at))}">${timeAgo(photo.created_at)}</span>
        </div>
      </figcaption>
    </figure>
  `;
}

function viewAlbum() {
  const { album, members = [], photos = [], invites = [] } = state.album;
  const isOwner = album.owner_id === state.user?.id;

  return `
    <main class="main">
      <div class="shell view">
        <div class="album-top">
          <button class="btn-icon solid" data-action="back" aria-label="رجوع">${icon('chevronRight')}</button>
          <div class="grow"><h1 class="album-title">${esc(album.name)}</h1></div>
          ${isOwner ? `<button class="btn-icon" data-action="album-menu" aria-label="خيارات الألبوم">${icon('more')}</button>` : ''}
        </div>

        <header class="album-hero">
          ${album.description ? `<p class="desc">${esc(album.description)}</p>` : ''}
          <div class="album-stats">
            ${memberAvatars(members)}
            <span>${AR(photos.length)} صورة</span>
            <span class="sep">·</span>
            <span>${AR(members.length)} ${members.length === 1 ? 'عضو' : 'أعضاء'}</span>
            <span class="sep">·</span>
            <span>اتعمل ${timeAgo(album.created_at)}</span>
          </div>
          <div class="album-actions">
            <button class="btn btn-primary" data-action="upload">${icon('upload', 'sm')} ارفع صور</button>
            <button class="btn btn-outline" data-action="invite">${icon('mail', 'sm')} اعزم زميل</button>
          </div>
        </header>

        ${photos.length ? `
          <div class="gallery">${photos.map(shot).join('')}</div>
        ` : `
          <div class="empty">
            <div class="glyph">${icon('camera')}</div>
            <h2>الألبوم فاضي</h2>
            <p>ارفع أول صورة، وابعت العزومة لزمايلك يشاركوا معاك.</p>
            <button class="btn btn-primary" data-action="upload">${icon('upload', 'sm')} ارفع صور</button>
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
    <section class="sheet" role="dialog" aria-modal="true" aria-label="ألبوم جديد">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>ألبوم جديد</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="قفل">${icon('close', 'sm')}</button>
      </div>
      <p class="sheet-sub">اسم بسيط يفتكركم بالذكريات اللي جواه.</p>
      <form id="album-form">
        <div class="field">
          <label for="album-name">اسم الألبوم</label>
          <input id="album-name" name="name" maxlength="80" placeholder="دفعة ٢٠٢٦" autocomplete="off" />
        </div>
        <div class="field">
          <label for="album-desc">وصف — اختياري</label>
          <textarea id="album-desc" name="description" maxlength="300" rows="2"
            placeholder="صور الترم والطلعات كلها في مكان واحد"></textarea>
        </div>
        <div class="form-error" id="album-error"></div>
        <div class="sheet-actions">
          <button class="btn btn-primary" type="submit">اعمل الألبوم</button>
          <button class="btn btn-quiet" type="button" data-action="close-sheet">إلغاء</button>
        </div>
      </form>
    </section>
  `;
}

function sheetInvite() {
  const { members = [], invites = [] } = state.album || {};
  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="اعزم زميل">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>اعزم زميل</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="قفل">${icon('close', 'sm')}</button>
      </div>
      <p class="sheet-sub">لو عنده حساب هيدخل الألبوم على طول. لو لسه، العزومة بتستناه وأول ما يسجّل بيدخل لوحده.</p>
      <form id="invite-form">
        <div class="field">
          <label for="invite-email">إيميله</label>
          <input id="invite-email" name="email" type="email" dir="ltr" placeholder="friend@example.com" autocomplete="off" />
        </div>
        <div class="form-error" id="invite-error"></div>
        <div class="sheet-actions">
          <button class="btn btn-primary" type="submit">ابعت العزومة</button>
          <button class="btn btn-quiet" type="button" data-action="close-sheet">إلغاء</button>
        </div>
      </form>

      ${members.length || invites.length ? `
        <p class="section-label" style="margin:22px 0 4px">في الألبوم</p>
        <div class="member-list">
          ${members.map((m) => `
            <div class="member-row">
              <span class="avatar" style="${avatarStyle(m.name)}">${esc(initial(m.name))}</span>
              <div class="info">
                <div class="name">${esc(m.name)}</div>
                <div class="sub" dir="ltr">${esc(m.email)}</div>
              </div>
              ${m.role === 'owner' ? '<span class="tag">صاحب الألبوم</span>' : ''}
            </div>
          `).join('')}
          ${invites.map((i) => `
            <div class="member-row">
              <span class="avatar outline">${icon('mail', 'sm')}</span>
              <div class="info">
                <div class="name" dir="ltr">${esc(i.email)}</div>
                <div class="sub">مستني يعمل حساب</div>
              </div>
              <span class="tag pending">معزوم</span>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </section>
  `;
}

function sheetUpload() {
  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="ارفع صور">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>ارفع صور</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="قفل">${icon('close', 'sm')}</button>
      </div>
      <p class="sheet-sub">تقدر تختار كذا صورة مرة واحدة — JPG أو PNG أو WebP، لحد ١٥ ميجا للصورة.</p>
      <form id="upload-form">
        <label class="dropzone" for="photo-input">
          <span class="glyph">${icon('upload', 'lg')}</span>
          اختار صور من جهازك
        </label>
        <input id="photo-input" name="photos" type="file" accept="image/*" multiple hidden />
        <div class="picked" id="picked"></div>
        <div class="field" style="margin-top:14px">
          <label for="caption">تعليق — اختياري</label>
          <input id="caption" name="caption" maxlength="300" placeholder="أول يوم ترم" autocomplete="off" />
        </div>
        <div class="progress hidden" id="progress">
          <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
          <div class="progress-label"><span id="progress-text">بيرفع…</span><span id="progress-pct">٠٪</span></div>
        </div>
        <div class="form-error" id="upload-error"></div>
        <div class="sheet-actions">
          <button class="btn btn-primary" type="submit" id="upload-submit">ارفع</button>
          <button class="btn btn-quiet" type="button" data-action="close-sheet">إلغاء</button>
        </div>
      </form>
    </section>
  `;
}

function sheetAccount() {
  const user = state.user || {};
  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="حسابي">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>حسابي</h2>
        <button class="btn-icon sm" data-action="close-sheet" aria-label="قفل">${icon('close', 'sm')}</button>
      </div>
      <div class="account-head">
        <span class="avatar" style="${avatarStyle(user.name)}">${esc(initial(user.name))}</span>
        <div>
          <div class="name">${esc(user.name || '')}</div>
          <div class="email">${esc(user.email || '')}</div>
        </div>
      </div>
      <div class="sheet-actions">
        <button class="btn btn-outline" data-action="logout">${icon('logout', 'sm')} خروج</button>
      </div>
    </section>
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
        <button class="btn-icon sm" data-action="close-sheet" aria-label="قفل">${icon('close', 'sm')}</button>
      </div>
      <p class="sheet-sub">${esc(s.message)}</p>
      <div class="sheet-actions">
        <button class="btn btn-danger" data-action="confirm">${esc(s.confirmLabel || 'احذف')}</button>
        <button class="btn btn-quiet" data-action="close-sheet">إلغاء</button>
      </div>
    </section>
  `;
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
    <div class="lightbox" role="dialog" aria-modal="true" aria-label="عرض الصورة" data-lightbox>
      <div class="lightbox-bar">
        <span class="avatar sm" style="${avatarStyle(photo.uploader_name)}">${esc(initial(photo.uploader_name))}</span>
        <div class="who">
          <span class="name">${esc(photo.uploader_name)}</span>
          <span class="when" title="${esc(fullDate(photo.created_at))}">${timeAgo(photo.created_at)}</span>
        </div>
        <span class="lightbox-counter">${AR(index + 1)} / ${AR(photos.length)}</span>
        <button class="btn-icon" data-action="close-lightbox" aria-label="قفل">${icon('close')}</button>
      </div>

      <div class="lightbox-stage">
        <img src="${esc(photo.url)}" alt="${esc(photo.caption || '')}" data-lightbox-img />
        <button class="lightbox-nav prev" data-action="prev-photo" aria-label="السابق" ${hasPrev ? '' : 'disabled'}>
          ${icon('chevronRight')}
        </button>
        <button class="lightbox-nav next" data-action="next-photo" aria-label="التالي" ${hasNext ? '' : 'disabled'}>
          ${icon('chevronLeft')}
        </button>
      </div>

      <div class="lightbox-foot">
        <p class="lightbox-caption">${esc(photo.caption || '')}</p>
        <div class="lightbox-actions">
          ${canDelete ? `<button class="btn btn-quiet" data-action="delete-photo">${icon('trash', 'sm')} حذف</button>` : ''}
        </div>
      </div>
    </div>
  `;
}

/* ---------------------------------------------------------------- render */

function renderApp() {
  if (state.view === 'auth' || !state.user) {
    root.innerHTML = viewAuth();
  } else {
    root.innerHTML = appbar() + (state.view === 'album' ? viewAlbum() : viewAlbums());
  }
  hydrateImages(root);
}

let overlay = document.getElementById('overlay');
function renderOverlay() {
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'overlay';
    document.body.appendChild(overlay);
  }

  const parts = [];
  if (state.lightbox) parts.push(lightbox());
  if (state.sheet) {
    parts.push({
      'new-album': sheetNewAlbum,
      invite: sheetInvite,
      upload: sheetUpload,
      account: sheetAccount,
      confirm: sheetConfirm,
    }[state.sheet.type]?.() || '');
  }
  overlay.innerHTML = parts.join('');

  const open = Boolean(state.lightbox || state.sheet);
  document.body.style.overflow = open ? 'hidden' : '';

  hydrateImages(overlay);
  if (state.sheet && state.sheet.type !== 'confirm') {
    const focusable = overlay.querySelector('.sheet input, .sheet textarea, .sheet button');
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
  renderApp();
  renderOverlay();
}

/* ------------------------------------------------------------------ data */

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

async function boot() {
  try {
    const { user, limits } = await api('/api/me');
    state.user = user;
    if (limits && limits.maxUploadMb) state.limits = limits;
  } catch {
    state.user = null;
  }
  await route();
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
      else reject(new Error((data && data.error) || 'مقدرناش نرفع الصور، جرب تاني.'));
    });
    xhr.addEventListener('error', () => reject(new Error('الشبكة قطعت، جرب تاني.')));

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
        <button class="remove" type="button" data-action="unpick" data-index="${index}" aria-label="شيل الصورة">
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
  if (bar) bar.textContent = initial(photo.uploader_name);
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

    case 'back':
      if (history.length > 1) history.back();
      else location.hash = '#/';
      return;

    case 'new-album':
      state.sheet = { type: 'new-album' };
      renderOverlay();
      return;

    case 'invite':
      state.sheet = { type: 'invite' };
      renderOverlay();
      return;

    case 'upload':
      state.files = [];
      state.sheet = { type: 'upload' };
      renderOverlay();
      return;

    case 'account':
      state.sheet = { type: 'account' };
      renderOverlay();
      return;

    case 'album-menu':
      state.sheet = {
        type: 'confirm',
        title: 'تمسح الألبوم؟',
        message: 'كل الصور اللي جواه هتتمسح معاه، ومش هينفع نرجّعها.',
        confirmLabel: 'امسح الألبوم',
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
      state.lightbox = null;
      renderOverlay();
      return;

    case 'close-sheet':
      // clicking the sheet card itself must not close it
      if (event.target.closest('.sheet') && !event.target.closest('[data-action="close-sheet"]')) return;
      state.sheet = null;
      state.files = [];
      renderOverlay();
      return;

    case 'logout':
      await api('/api/auth/logout', { method: 'POST' });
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
        title: 'تمسح الصورة؟',
        message: 'الصورة هتتشال من الألبوم نهائي.',
        confirmLabel: 'امسح',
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
          toast('الصورة اتمسحت');
        } else if (payload.kind === 'album') {
          await api(`/api/albums/${payload.albumId}`, { method: 'DELETE' });
          state.sheet = null;
          toast('الألبوم اتمسح');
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
    if (state.sheet) { state.sheet = null; renderOverlay(); return; }
    if (state.lightbox) { state.lightbox = null; renderOverlay(); return; }
  }
  if (state.lightbox) {
    if (event.key === 'ArrowLeft') { event.preventDefault(); stepPhoto(1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); stepPhoto(-1); }
  }
});

document.addEventListener('change', (event) => {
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
      if (result.joinedAlbums) toast(`اتضفت لـ ${AR(result.joinedAlbums)} ألبوم كانوا عازمينك`);
      await loadAlbums();
    } catch (error) {
      errorEl.textContent = error.message;
      submit.disabled = false;
      submit.textContent = state.authMode === 'signup' ? 'اعمل الحساب' : 'دخول';
    }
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
      toast('الألبوم جاهز');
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
      toast(result.status === 'added'
        ? `${result.name} بقى في الألبوم`
        : result.status === 'already_member'
          ? `${result.name} عضو أصلاً`
          : 'العزومة محفوظة، هيدخل أول ما يعمل حساب');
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
      errorEl.textContent = 'اختار صورة واحدة على الأقل.';
      return;
    }

    const albumId = state.album.album.id;
    const caption = document.getElementById('caption').value.trim();

    submit.disabled = true;
    submit.innerHTML = '<span class="spinner"></span>';
    progress.classList.remove('hidden');
    text.textContent = 'بنجهّز الصور…';

    try {
      const prepared = await Promise.all(state.files.map(shrinkForUpload));
      const cap = state.limits.maxUploadMb * 1024 * 1024;
      const tooBig = prepared.find((file) => file.size > cap);
      if (tooBig) {
        throw new Error(`الصورة "${tooBig.name}" أكبر من ${AR(state.limits.maxUploadMb)} ميجا.`);
      }
      text.textContent = 'بيرفع…';
      await uploadPhotos(albumId, prepared, caption, (ratio) => {
        const value = Math.round(ratio * 100);
        fill.style.width = `${value}%`;
        pct.textContent = `${AR(value)}٪`;
        if (ratio >= 1) text.textContent = 'بنحفظ…';
      });
      state.sheet = null;
      state.files = [];
      toast('الصور اترفعت');
      await loadAlbum(albumId);
    } catch (error) {
      errorEl.textContent = error.message;
      submit.disabled = false;
      submit.textContent = 'ارفع';
      progress.classList.add('hidden');
      fill.style.width = '0%';
    }
  }
});

window.addEventListener('hashchange', () => {
  if (state.user) route();
});

boot();
