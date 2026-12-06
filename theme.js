const DECK_MIN_H = 272;

const SKINS = [
  { id: 'burgundy', label: 'Burgundy',  hue: 344, sat: 78, dot: '#7A2238' },
  { id: 'glacier',  label: 'Glacier',   hue: 204, sat: 76, dot: '#A5C8E1' },
  { id: 'orange',   label: 'Cosmic Orange', hue: 24, sat: 90, dot: '#E86F2C' },
  { id: 'night',    label: 'Night Sky', hue: 230, sat: 72, dot: '#24345C' },
  { id: 'sage',     label: 'Sage',      hue: 152, sat: 58, dot: '#8AB09B' },
  { id: 'lavender', label: 'Lavender',  hue: 268, sat: 72, dot: '#B8A6D9' },
  { id: 'gold',     label: 'Light Gold', hue: 40, sat: 74, dot: '#DFCFA8' },
  { id: 'adaptive', label: 'Adaptive',  hue: 320, sat: 74, dot: 'var(--lumen-accent)' },
];

const DEFAULT_STATE = {
  skin: 'burgundy',
  deckVisible: true,
  orbs: true,
  clarity: 42,
  deck: { x: null, y: null, width: 400, height: 288 },
  mini: { lyrics: true },
  shell: true,
};

const clamp = (v, lo, hi, fallback) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

function sanitizeState(raw) {
  const out = { ...DEFAULT_STATE, deck: { ...DEFAULT_STATE.deck }, mini: { ...DEFAULT_STATE.mini } };
  if (!raw || typeof raw !== 'object') return out;
  if (SKINS.some((k) => k.id === raw.skin)) out.skin = raw.skin;
  if (typeof raw.deckVisible === 'boolean') out.deckVisible = raw.deckVisible;
  if (typeof raw.orbs === 'boolean') out.orbs = raw.orbs;
  out.clarity = clamp(raw.clarity, 16, 74, DEFAULT_STATE.clarity);
  const d = raw.deck && typeof raw.deck === 'object' ? raw.deck : {};
  out.deck.width = clamp(d.width, 340, 720, DEFAULT_STATE.deck.width);
  out.deck.height = clamp(d.height, DECK_MIN_H, 520, DEFAULT_STATE.deck.height);
  out.deck.x = clamp(d.x, 0, 20000, null);
  out.deck.y = clamp(d.y, 0, 20000, null);
  const m = raw.mini && typeof raw.mini === 'object' ? raw.mini : {};
  if (typeof m.lyrics === 'boolean') out.mini.lyrics = m.lyrics;
  if (typeof raw.shell === 'boolean') out.shell = raw.shell;
  return out;
}

const store = LastWave?.storage ? LastWave.storage(pluginId || 'lumen-glass-theme') : null;

function readSavedState() {
  try {
    const v1 = store?.get('v1_state');
    if (v1 && typeof v1 === 'object') return v1;
  } catch (_) {}
  return null;
}

const savedState = readSavedState();
const state = sanitizeState(savedState);
const hadSavedSkin = Boolean(savedState) && SKINS.some((s) => s.id === savedState.skin);
const initialStoreVariant = LastWave?.theme?.getVariant?.();
if (!hadSavedSkin && initialStoreVariant && SKINS.some((s) => s.id === initialStoreVariant)) {
  state.skin = initialStoreVariant;
}

const channel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lumen-glass-sync') : null;

function persistState() {
  try {
    store?.set('v1_state', state);
  } catch (_) {}
  try {
    channel?.postMessage({ type: 'LUMEN_STATE_SYNC', state });
  } catch (_) {}
}

function pushSkinToApp() {
  const applied = LastWave?.theme?.setVariant?.(state.skin);
  if (!applied) document.documentElement.dataset.lwThemeVariant = state.skin;
  document.documentElement.dataset.lumenSkin = state.skin;
}

function applyFinish(notify) {
  const skin = SKINS.find((s) => s.id === state.skin) || SKINS[0];
  const root = document.documentElement.style;
  if (state.skin === 'adaptive') {
    root.removeProperty('--lumen-seed-hue');
    root.removeProperty('--lumen-seed-sat');
  } else {
    root.setProperty('--lumen-seed-hue', String(skin.hue));
    root.setProperty('--lumen-seed-sat', skin.sat + '%');
  }
  if (notify) showToast(`Finish: ${skin.label}`);
}

function setSkin(id, notify = true) {
  if (!SKINS.some((k) => k.id === id)) return;
  const changed = state.skin !== id;
  state.skin = id;
  if (changed) {
    pushSkinToApp();
    applyFinish(notify);
    positionMetaball(activeMetaballBtn, true);
    persistState();
  }
  syncDeckUI();
}

const reduceMotion =
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const perfMode = () => document.documentElement.dataset.performance === 'true';

function fmtMs(ms) {
  const s = Math.max(0, Math.floor((ms || 0) / 1000));
  return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
}

function isMiniPlayerActive() {
  if (document.querySelector('[data-lw="mini-player"]')) return true;
  if (!document.querySelector('[data-lw="app-shell"]') && window.innerHeight <= 620 && window.innerWidth <= 940) {
    return true;
  }
  return false;
}

function hasTauri() {
  return typeof window.__TAURI_INTERNALS__?.invoke === 'function';
}

function tauriInvoke(command, args) {
  try {
    const internals = window.__TAURI_INTERNALS__;
    if (internals && typeof internals.invoke === 'function') {
      return Promise.resolve(internals.invoke(command, args || {}));
    }
  } catch (err) {
    return Promise.reject(err);
  }
  return Promise.reject(new Error('no-native-shell'));
}

async function tauriTry(commands, args) {
  for (const cmd of commands) {
    try {
      await tauriInvoke(cmd, args);
      return true;
    } catch (_) {}
  }
  return false;
}

const WIN_CMD = (name) => [`plugin:window|${name.replace(/-/g, '_')}`, `plugin:window:${name}`, name];

let windowShaped = false;
let decoratedBefore = null;

async function applyDesktopLens() {
  if (windowShaped) return;
  windowShaped = true;
  if (!hasTauri()) return;
  try {
    decoratedBefore = await tauriInvoke('plugin:window|is_decorated', {});
  } catch (_) {
    decoratedBefore = null;
  }
  if (decoratedBefore === false) return;
  await tauriTry(WIN_CMD('set-decorations'), { decorations: false, value: false });
}

async function clearDesktopLens() {
  if (!windowShaped) return;
  windowShaped = false;
  if (!hasTauri() || decoratedBefore !== true) return;
  await tauriTry(WIN_CMD('set-decorations'), { decorations: true, value: true });
}

async function startWindowDrag() {
  if (!hasTauri()) return false;
  return tauriTry(WIN_CMD('start-dragging'), {});
}

function clickNativeGlyph(...labels) {
  const root = document.querySelector('[data-lw="mini-player"]');
  if (!root) return false;
  for (const label of labels) {
    const btn = root.querySelector(`button[aria-label="${label}"]`);
    if (btn) {
      try {
        btn.click();
        return true;
      } catch (_) {}
    }
  }
  return false;
}

function playerSnapshot() {
  const player = LastWave?.player;
  const t = player && player.getCurrentTrack ? player.getCurrentTrack() : null;
  let posSec = player && player.getPosition ? player.getPosition() : 0;
  let durSec = player && player.getDuration ? player.getDuration() : 0;
  if (!posSec) posSec = lastProgress.positionSec || 0;
  if (!durSec) durSec = lastProgress.durationSec || (t ? t.durationSec || 0 : 0);
  return {
    track: t,
    isPlaying: Boolean(player && player.isPlaying && player.isPlaying()),
    positionMs: Math.round((posSec || 0) * 1000),
    durationMs: Math.round((durSec || 0) * 1000),
  };
}

const lastProgress = { positionSec: 0, durationSec: 0 };

let ambientEl = null;
let specularEl = null;
let specularQueued = false;
let lastSpecular = { x: '50', y: '20', key: null };

function ensureGlassLayers() {
  if (!ambientEl || !document.body.contains(ambientEl)) {
    document.getElementById('lumen-ambient-layer')?.remove();
    ambientEl = document.createElement('div');
    ambientEl.id = 'lumen-ambient-layer';
    ambientEl.className = 'lumen-ambient';
    ambientEl.setAttribute('aria-hidden', 'true');
    ambientEl.innerHTML = '<div class="lumen-ambient-orb orb-1"></div><div class="lumen-ambient-orb orb-2"></div>';
    document.body.prepend(ambientEl);
  }
  ambientEl.style.display = state.orbs && !perfMode() ? '' : 'none';

  if (!specularEl || !document.body.contains(specularEl)) {
    document.getElementById('lumen-specular-layer')?.remove();
    specularEl = document.createElement('div');
    specularEl.id = 'lumen-specular-layer';
    specularEl.className = 'lumen-specular';
    specularEl.setAttribute('aria-hidden', 'true');
    document.body.prepend(specularEl);
  }
  specularEl.style.opacity = reduceMotion || perfMode() ? '0' : '';
}

function ensureMetaballDefs() {
  if (document.getElementById('lumen-metaball-defs')) return;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'lumen-metaball-defs';
  svg.setAttribute('class', 'hidden');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  svg.style.width = '0';
  svg.style.height = '0';
  svg.innerHTML =
    '<defs><filter id="lumen-metaball-filter">' +
    '<feGaussianBlur in="SourceGraphic" stdDeviation="6.5" result="blur" />' +
    '<feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" result="goo" />' +
    '<feComposite in="SourceGraphic" in2="goo" operator="atop" />' +
    '</filter></defs>';
  document.body.appendChild(svg);
}

function updateSpecular(clientX, clientY) {
  if (reduceMotion || perfMode()) return;
  if (specularQueued) return;
  specularQueued = true;
  requestAnimationFrame(() => {
    specularQueued = false;
    const shell = document.querySelector('[data-lw="app-shell"]') || document.body;
    const rect = shell.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((clientX - rect.left) / rect.width) * 100;
    const y = ((clientY - rect.top) / rect.height) * 100;
    const nx = Math.max(-40, Math.min(140, x)).toFixed(1);
    const ny = Math.max(-40, Math.min(140, y)).toFixed(1);
    if (lastSpecular.key === nx + ':' + ny) return;
    lastSpecular = { x: nx, y: ny, key: nx + ':' + ny };
    const root = document.documentElement.style;
    root.setProperty('--lumen-mouse-x', nx + '%');
    root.setProperty('--lumen-mouse-y', ny + '%');
  });
}

const onPointerMove = (e) => updateSpecular(e.clientX, e.clientY);
window.addEventListener('pointermove', onPointerMove, { passive: true });

let lastChromaUrl = '';

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0 };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return { h: Math.round(h * 360), s: Math.round(s * 100) };
}

function updateArtworkSeed(url) {
  if (!url || url === lastChromaUrl) return;
  lastChromaUrl = url;

  const applyFallback = () => {
    const accent = LastWave?.player?.getCurrentTrack?.()?.accentColor;
    if (accent && /^#[0-9a-f]{6}$/i.test(accent)) {
      const hsl = rgbToHsl(parseInt(accent.slice(1, 3), 16), parseInt(accent.slice(3, 5), 16), parseInt(accent.slice(5, 7), 16));
      seedFrom(hsl.h, hsl.s);
    }
  };

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext('2d');
      if (!ctx) return applyFallback();
      ctx.drawImage(img, 0, 0, 16, 16);
      const { data } = ctx.getImageData(0, 0, 16, 16);

      let hx = 0, hy = 0, weight = 0, satSum = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const lum = (max + min) / 2;
        if (lum < 36 || lum > 234) continue;
        const sat = max === 0 ? 0 : (max - min) / max;
        if (sat < 0.18) continue;
        const hsl = rgbToHsl(r, g, b);
        const rad = (hsl.h * Math.PI) / 180;
        hx += Math.cos(rad) * sat;
        hy += Math.sin(rad) * sat;
        satSum += hsl.s;
        weight += sat;
      }
      if (weight <= 0) return applyFallback();
      let h = (Math.atan2(hy / weight, hx / weight) * 180) / Math.PI;
      if (h < 0) h += 360;
      seedFrom(Math.round(h), Math.max(30, Math.min(92, Math.round(satSum / (data.length / 4)))));
    } catch (_) {
      applyFallback();
    }
  };
  img.onerror = applyFallback;
  img.src = url;
}

function seedFrom(hue, sat) {
  const root = document.documentElement.style;
  root.setProperty('--lumen-dynamic-hue', String(hue));
  root.setProperty('--lumen-dynamic-sat', sat + '%');
}

const lyricsCache = { trackId: null, lines: [], synced: false, instrumental: false, error: false };
let lyricsInflight = false;
let plainLastIdx = -1;

function applyLyricsResult(trackId, res) {
  if (!res) {
    Object.assign(lyricsCache, { trackId, lines: [], synced: false, instrumental: false, error: true });
    return;
  }
  if (res.isInstrumental) {
    Object.assign(lyricsCache, { trackId, lines: [], synced: false, instrumental: true, error: false });
    return;
  }
  const raw = Array.isArray(res.lines) ? res.lines : [];
  let lines = raw
    .map((l) => {
      const startMs = Math.max(0, Number(l.timeMs) || 0);
      const durMs = Math.max(0, Number(l.durationMs) || 0);
      return { startMs, endMs: startMs + durMs, text: String(l.text || '').trim() };
    })
    .filter((l) => l.text);
  if (lines.length === 0 && res.plainLyrics && String(res.plainLyrics).trim()) {
    lines = String(res.plainLyrics)
      .split(/\r?\n/)
      .map((t) => ({ startMs: 0, endMs: 0, text: t.trim() }))
      .filter((t) => t.text);
  }
  Object.assign(lyricsCache, {
    trackId,
    lines,
    synced: Boolean(res.isSynced && raw.length > 0),
    instrumental: false,
    error: lines.length === 0,
  });
}

function listenLyricsPartials() {
  const internals = window.__TAURI_INTERNALS__;
  if (!internals || typeof internals.listen !== 'function') return null;
  let off = null;
  try {
    Promise.resolve(
      internals.listen('lyrics-partial', (ev) => {
        try {
          const payload = ev && ev.payload ? ev.payload : ev;
          if (payload && payload.trackId && payload.result) {
            applyLyricsResult(payload.trackId, payload.result);
            renderMiniLyrics(playerSnapshot());
          }
        } catch (_) {}
      })
    )
      .then((un) => { off = typeof un === 'function' ? un : null; })
      .catch(() => {});
  } catch (_) {}
  return () => { if (off) { try { off(); } catch (_) {} } };
}

async function ensureLyrics(track) {
  if (!track || lyricsCache.trackId === track.id || lyricsInflight) return;
  lyricsInflight = true;
  try {
    const dur = Math.max(0, Math.round(track.durationSec || 0));
    const res = await tauriInvoke('lyrics_fetch', {
      title: track.title || '',
      artist: track.artist || '',
      album: track.album || '',
      durationSeconds: dur > 0 ? dur : null,
      forceRefresh: false,
      wordByWord: false,
      videoId: track.videoId || null,
      preferredProviderId: 'auto',
      excludeProviderIds: [],
      trackId: track.id,
      requestId: 'lumen-mini-' + track.id + '-' + Date.now(),
    });
    applyLyricsResult(track.id, res);
  } catch (err) {
    console.warn('[lumen] lyrics_fetch failed for', track?.id, err);
    Object.assign(lyricsCache, { trackId: track.id, lines: [], synced: false, instrumental: false, error: true });
  } finally {
    lyricsInflight = false;
  }
}

function syncedLineIndex(lines, positionMs) {
  if (!lines.length || positionMs < lines[0].startMs) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let out = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].startMs <= positionMs) {
      out = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return out;
}

function nativeLyricsText() {
  const span = document.querySelector('[data-lw="mini-player-lyrics"] span');
  const txt = span?.textContent?.trim() || '';
  return txt && txt !== '♪︎' ? txt : '';
}

function renderMiniLyrics(snap) {
  const el = miniEls.lyricsText;
  if (!el) return;
  if (!state.mini.lyrics) { el.textContent = ''; return; }
  if (!snap.track) { el.textContent = '♪︎'; return; }
  if (lyricsCache.trackId !== snap.track.id) {
    ensureLyrics(snap.track);
    el.textContent = nativeLyricsText() || 'Loading lyrics…';
    return;
  }
  if (lyricsCache.instrumental) { el.textContent = '♪︎ instrumental'; return; }
  const lines = lyricsCache.lines;
  if (!lines.length) {
    el.textContent = nativeLyricsText() || (lyricsCache.error ? 'No lyrics found' : '♪︎');
    return;
  }
  let idx = -1;
  if (lyricsCache.synced) {
    idx = syncedLineIndex(lines, snap.positionMs);
  } else if (snap.isPlaying) {
    idx = Math.floor(snap.positionMs / 5000) % lines.length;
    plainLastIdx = idx;
  } else {
    idx = plainLastIdx;
  }
  el.textContent = idx >= 0 ? lines[idx].text : nativeLyricsText() || '♪︎';
}

let deckEl = null;
let vizCanvas = null;
let vizCtx = null;
let activeMetaballBtn = null;

const DECK_NARROW_PX = 386;
const DECK_COMPACT_PX = 470;

function syncDeckDensity() {
  if (!deckEl) return;
  const w = deckEl.offsetWidth;
  deckEl.classList.toggle('is-narrow', w < DECK_NARROW_PX);
  deckEl.classList.toggle('is-compact', w < DECK_COMPACT_PX);
}

function destroyDeck() {
  deckEl?.remove();
  deckEl = null;
  vizCanvas = null;
  vizCtx = null;
  activeMetaballBtn = null;
  document.getElementById('lumen-lens-deck')?.remove();
}

function updatePillFade(pills) {
  if (!pills) return;
  const max = pills.scrollWidth - pills.clientWidth;
  pills.style.maskImage =
    max > 2
      ? 'linear-gradient(90deg, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%)'
      : '';
}

function positionMetaball(btn, stretch = true) {
  const bar = deckEl?.querySelector('.lumen-finish-bar');
  if (!bar || !btn) return;
  const blob = bar.querySelector('.lumen-metaball-blob:not(.hover-blob)');
  const hover = bar.querySelector('.lumen-metaball-blob.hover-blob');
  const lens = bar.querySelector('.lumen-metaball-lens');
  if (!blob || !lens) return;

  const left = btn.offsetLeft;
  const width = btn.offsetWidth;
  blob.style.left = left + 'px';
  blob.style.width = width + 'px';
  lens.style.left = left + 'px';
  lens.style.width = width + 'px';
  if (hover) { hover.style.left = left + 'px'; hover.style.width = width + 'px'; }

  if (stretch && !reduceMotion) {
    blob.style.transform = 'scaleX(1.14) scaleY(0.88)';
    lens.style.transform = 'scaleX(1.14) scaleY(0.88)';
    setTimeout(() => {
      blob.style.transform = 'scaleX(1) scaleY(1)';
      lens.style.transform = 'scaleX(1) scaleY(1)';
    }, 210);
  }
}

function hoverMetaball(btn) {
  const hover = deckEl?.querySelector('.lumen-metaball-blob.hover-blob');
  if (!hover || !btn || btn === activeMetaballBtn) return;
  hover.style.opacity = '0.88';
  hover.style.left = btn.offsetLeft + 4 + 'px';
  hover.style.width = Math.max(24, btn.offsetWidth - 8) + 'px';
}

function leaveMetaball() {
  const hover = deckEl?.querySelector('.lumen-metaball-blob.hover-blob');
  if (!hover || !activeMetaballBtn) return;
  hover.style.left = activeMetaballBtn.offsetLeft + 'px';
  hover.style.width = activeMetaballBtn.offsetWidth + 'px';
  hover.style.opacity = '0';
}

function syncDeckUI() {
  if (!deckEl) return;
  const snap = playerSnapshot();
  deckEl.classList.toggle('is-playing', snap.isPlaying);
  syncDeckDensity();

  deckEl.querySelectorAll('.lumen-finish-btn').forEach((btn) => {
    const on = btn.dataset.skin === state.skin;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    if (on) { activeMetaballBtn = btn; positionMetaball(btn, false); }
  });

  const title = snap.track ? snap.track.title : 'Lumen Glass Ready';
  const artist = snap.track ? snap.track.artist : 'LastWave Desktop';
  const titleEl = deckEl.querySelector('#lumen-deck-title');
  const artistEl = deckEl.querySelector('#lumen-deck-artist');
  if (titleEl) titleEl.textContent = title;
  if (artistEl) artistEl.textContent = artist;

  const art = deckEl.querySelector('#lumen-deck-art');
  if (art) {
    if (snap.track?.artworkUrl && art.src !== snap.track.artworkUrl) art.src = snap.track.artworkUrl;
    else if (!snap.track?.artworkUrl && art.src) art.removeAttribute('src');
  }

  const codec = deckEl.querySelector('#lumen-deck-codec');
  if (codec) {
    const label = snap.track?.codec ? String(snap.track.codec).toUpperCase() : '';
    if (label) {
      const hires = Number(snap.track?.bitDepth) >= 24 || (snap.track?.sampleRateHz || 0) > 48000;
      codec.textContent = hires ? label + ' HI-RES' : label;
      codec.style.display = 'inline-block';
    } else {
      codec.style.display = 'none';
    }
  }

  const playBtn = deckEl.querySelector('#lumen-deck-play');
  if (playBtn) {
    playBtn.textContent = snap.isPlaying ? '❚❚' : '▶';
    playBtn.setAttribute('aria-label', snap.isPlaying ? 'Pause' : 'Play');
  }

  const likeBtn = deckEl.querySelector('#lumen-deck-like');
  if (likeBtn) {
    const liked = snap.track?.id ? Boolean(LastWave?.library?.isLiked?.(snap.track.id)) : false;
    likeBtn.textContent = liked ? '♥' : '♡';
    likeBtn.classList.toggle('active', liked);
    likeBtn.setAttribute('aria-pressed', String(liked));
  }

  const claritySlider = deckEl.querySelector('#lumen-clarity-slider');
  if (claritySlider && Number(claritySlider.value) !== state.clarity) claritySlider.value = state.clarity;

  const orbsBtn = deckEl.querySelector('#lumen-orbs-btn');
  if (orbsBtn) {
    orbsBtn.classList.toggle('active', state.orbs);
    orbsBtn.setAttribute('aria-pressed', String(state.orbs));
  }
}

function updateScrubbers(snap) {
  const p = snap.durationMs > 0 ? Math.min(1, snap.positionMs / snap.durationMs) : 0;
  const pct = (p * 100).toFixed(2) + '%';
  const fill = deckEl?.querySelector('#lumen-deck-scrub-fill');
  const thumb = deckEl?.querySelector('#lumen-deck-scrub-thumb');
  if (fill) fill.style.width = pct;
  if (thumb) thumb.style.left = pct;
  const mFill = miniEls.scrubFill;
  const mThumb = miniEls.scrubThumb;
  if (mFill) mFill.style.width = pct;
  if (mThumb) mThumb.style.left = pct;

  const cur = fmtMs(snap.positionMs);
  const total = snap.durationMs > 0 ? fmtMs(snap.durationMs) : '--:--';
  if (deckEl) {
    const curEl = deckEl.querySelector('#lumen-deck-time-cur');
    const totEl = deckEl.querySelector('#lumen-deck-time-total');
    if (curEl) curEl.textContent = cur;
    if (totEl) totEl.textContent = total;
  }
  if (miniEls.timeCur) miniEls.timeCur.textContent = cur;
  if (miniEls.timeTotal) miniEls.timeTotal.textContent = total;

  if (snap.track) renderMiniLyrics(snap);
}

function wireDeckInteractions(el) {
  el.querySelector('#lumen-deck-drag')?.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.target.closest('input')) return;
    const rect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = rect.left;
    const origY = rect.top;
    e.currentTarget.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      const maxX = window.innerWidth - state.deck.width - 12;
      const maxY = window.innerHeight - state.deck.height - 104;
      let nx = Math.min(Math.max(12, origX + (ev.clientX - startX)), Math.max(12, maxX));
      let ny = Math.min(Math.max(52, origY + (ev.clientY - startY)), Math.max(52, maxY));
      if (Math.abs(nx - 16) < 18) nx = 16;
      if (Math.abs(nx - maxX) < 18) nx = maxX;
      state.deck.x = nx;
      state.deck.y = ny;
      el.style.left = nx + 'px';
      el.style.top = ny + 'px';
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      persistState();
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  });

  el.querySelectorAll('.lumen-finish-btn').forEach((btn) => {
    btn.addEventListener('mouseenter', () => hoverMetaball(btn));
    btn.addEventListener('click', () => {
      setSkin(btn.dataset.skin);
      leaveMetaball();
    });
  });
  const pills = el.querySelector('#lumen-finish-bar');
  pills?.addEventListener('mouseleave', leaveMetaball);
  pills?.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        pills.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    },
    { passive: false }
  );
  pills?.addEventListener('scroll', () => updatePillFade(pills), { passive: true });

  el.querySelector('#lumen-clarity-slider')?.addEventListener('input', (e) => {
    state.clarity = Number(e.target.value);
    document.documentElement.style.setProperty('--lumen-glass-alpha', (state.clarity / 100).toFixed(2));
    persistState();
  });

  el.querySelector('#lumen-orbs-btn')?.addEventListener('click', () => {
    state.orbs = !state.orbs;
    ensureGlassLayers();
    syncDeckUI();
    persistState();
    showToast(state.orbs ? 'Ambient orbs on' : 'Ambient orbs off');
  });

  el.querySelector('#lumen-hide-btn')?.addEventListener('click', () => {
    state.deckVisible = false;
    applyLayout(true);
  });

  el.querySelector('#lumen-deck-play')?.addEventListener('click', () => {
    LastWave?.player?.togglePlay?.();
    syncDeckUI();
  });
  el.querySelector('#lumen-deck-prev')?.addEventListener('click', () => LastWave?.player?.previous?.());
  el.querySelector('#lumen-deck-next')?.addEventListener('click', () => LastWave?.player?.next?.());
  el.querySelector('#lumen-deck-like')?.addEventListener('click', () => {
    LastWave?.library?.toggleLike?.();
    syncDeckUI();
  });
  el.querySelector('#lumen-deck-mini')?.addEventListener('click', () => LastWave?.window?.toggleMiniPlayer?.());
  el.querySelector('#lumen-deck-stage')?.addEventListener('click', () => LastWave?.nav?.navigate?.('/now-playing'));

  const scrub = el.querySelector('#lumen-deck-scrub');
  scrub?.addEventListener('click', (e) => {
    const rect = scrub.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const dur = LastWave?.player?.getDuration?.() || playerSnapshot().durationMs / 1000 || 0;
    if (dur > 0) LastWave?.player?.seek?.(ratio * dur);
  });

  const resize = el.querySelector('#lumen-deck-resize');
  resize?.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = state.deck.width;
    const origH = state.deck.height;
    resize.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      state.deck.width = Math.min(Math.max(340, origW + (ev.clientX - startX)), 720);
      state.deck.height = Math.min(
        Math.max(DECK_MIN_H, origH + (ev.clientY - startY)),
        520,
        window.innerHeight - 132
      );
      el.style.width = state.deck.width + 'px';
      el.style.height = state.deck.height + 'px';
      syncDeckDensity();
    };
    const onUp = () => {
      resize.removeEventListener('pointermove', onMove);
      resize.removeEventListener('pointerup', onUp);
      resize.removeEventListener('pointercancel', onUp);
      persistState();
    };
    resize.addEventListener('pointermove', onMove);
    resize.addEventListener('pointerup', onUp);
    resize.addEventListener('pointercancel', onUp);
  });
}

function ensureDeck() {
  if (isMiniPlayerActive() || document.getElementById('lumen-mini-card')) {
    destroyDeck();
    return;
  }
  if (deckEl && document.body.contains(deckEl)) return;
  destroyDeck();

  const el = document.createElement('aside');
  el.id = 'lumen-lens-deck';
  el.className = 'lumen-lens-deck';
  el.setAttribute('aria-label', 'Lumen Lens deck');
  el.innerHTML = `
    <div class="lumen-deck-header" id="lumen-deck-drag">
      <div class="lumen-deck-brand">
        <span class="lumen-brand-pill"><span class="lumen-brand-dot"></span>Lumen Glass</span>
      </div>
      <div class="lumen-header-actions">
        <button type="button" class="lumen-icon-btn" id="lumen-orbs-btn" title="Ambient orbs (Alt+O)" aria-label="Toggle ambient orbs" aria-pressed="false">◍</button>
        <button type="button" class="lumen-icon-btn" id="lumen-hide-btn" title="Hide deck (Alt+L)" aria-label="Hide Lumen Lens deck">✕</button>
      </div>
    </div>

    <div class="lumen-deck-body">
      <div class="lumen-finish-bar" id="lumen-finish-bar">
        <div class="lumen-metaball-stage" aria-hidden="true">
          <div class="lumen-metaball-blob"></div>
          <div class="lumen-metaball-blob hover-blob"></div>
        </div>
        <div class="lumen-metaball-lens" aria-hidden="true"></div>
        ${SKINS.map(
          (s) => `<button type="button" class="lumen-finish-btn" data-skin="${s.id}" aria-pressed="false">${s.label}</button>`
        ).join('')}
      </div>

      <div class="lumen-deck-stage">
        <div class="lumen-art-wrap">
          <img id="lumen-deck-art" alt="" />
        </div>
        <div class="lumen-telemetry">
          <div class="lumen-meta-row">
            <div style="min-width:0;flex:1;">
              <div class="lumen-track-title" id="lumen-deck-title">Lumen Glass Ready</div>
              <div class="lumen-track-artist" id="lumen-deck-artist">LastWave Desktop</div>
            </div>
            <span class="lumen-codec-pill" id="lumen-deck-codec" style="display:none;"></span>
          </div>
          <canvas class="lumen-viz-canvas" id="lumen-viz-canvas"></canvas>
          <div class="lumen-deck-scrub-row">
            <span class="lumen-deck-time" id="lumen-deck-time-cur">0:00</span>
            <div class="lumen-scrubber-group" id="lumen-deck-scrub">
              <div class="lumen-scrubber-track">
                <div class="lumen-scrubber-fill" id="lumen-deck-scrub-fill" style="width:0%"></div>
                <div class="lumen-scrubber-thumb" id="lumen-deck-scrub-thumb" style="left:0%"></div>
              </div>
            </div>
            <span class="lumen-deck-time" id="lumen-deck-time-total">--:--</span>
          </div>
        </div>
      </div>
    </div>

    <div class="lumen-deck-bottom">
      <div class="lumen-clarity" title="Liquid Glass: Clear vs Frosted Tint">
        <label for="lumen-clarity-slider">Clear</label>
        <input id="lumen-clarity-slider" type="range" min="16" max="74" value="${state.clarity}" />
        <label for="lumen-clarity-slider">Tint</label>
      </div>
      <div class="lumen-transport">
        <button type="button" class="lumen-icon-btn" id="lumen-deck-prev" title="Previous" aria-label="Previous track">⏮</button>
        <button type="button" class="lumen-play-btn" id="lumen-deck-play" title="Play / Pause" aria-label="Play">▶</button>
        <button type="button" class="lumen-icon-btn" id="lumen-deck-next" title="Next" aria-label="Next track">⏭</button>
        <button type="button" class="lumen-icon-btn lumen-like-btn" id="lumen-deck-like" title="Like track" aria-label="Like track" aria-pressed="false">♡</button>
        <button type="button" class="lumen-icon-btn" id="lumen-deck-stage" title="Open Now Playing" aria-label="Open Now Playing">◎</button>
        <button type="button" class="lumen-icon-btn" id="lumen-deck-mini" title="Toggle Mini Player" aria-label="Toggle Mini Player">⧉</button>
      </div>
    </div>
    <div class="lumen-resize-handle" id="lumen-deck-resize" title="Drag to resize"></div>
  `;

  document.body.appendChild(el);
  deckEl = el;
  vizCanvas = el.querySelector('#lumen-viz-canvas');
  vizCtx = vizCanvas?.getContext('2d') || null;
  wireDeckInteractions(el);
  updatePillFade(el.querySelector('#lumen-finish-bar'));
}

const MINI_ICONS = {
  shuffle:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="m4 4 5 5"/></svg>',
  prev:
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 5v14l-8.5-7z"/><path d="M11.5 5v14L3 12z"/></svg>',
  next:
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 5v14l8.5-7z"/><path d="M12.5 5v14L21 12z"/></svg>',
  play:
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 4.6v14.8a.7.7 0 0 0 1.07.6l11.6-7.4a.7.7 0 0 0 0-1.2L8.57 4a.7.7 0 0 0-1.07.6z"/></svg>',
  pause:
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4.4" height="16" rx="1.7"/><rect x="13.6" y="4" width="4.4" height="16" rx="1.7"/></svg>',
  repeat:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
};

let miniEl = null;
let miniEls = {};
let miniCleanups = [];

function destroyMiniCard() {
  document.getElementById('lumen-mini-card')?.remove();
  for (const fn of miniCleanups) { try { fn(); } catch (_) {} }
  miniCleanups = [];
  miniEl = null;
  miniEls = {};
  document.body.classList.remove('lumen-mini-custom');
  clearDesktopLens();
}

function ensureMiniCard() {
  if (miniEl && document.body.contains(miniEl)) return;
  destroyMiniCard();

  miniCleanups = [];
  const el = document.createElement('aside');
  el.id = 'lumen-mini-card';
  el.className = 'lumen-mini-card';
  el.setAttribute('aria-label', 'Lumen Glass Mini Player');
  el.innerHTML = `
    <div class="lumen-mini-body">
      <div class="lumen-mini-art"><img id="lumen-mini-art" alt="" /></div>
      <div class="lumen-mini-info">
        <div class="lumen-mini-texts">
          <div class="lumen-mini-title" id="lumen-mini-title">Nothing playing</div>
          <div class="lumen-mini-artist" id="lumen-mini-artist">Pick a track to begin</div>
        </div>
        <div class="lumen-mini-scrub-row">
          <span class="lumen-mini-times" id="lumen-mini-time-cur">0:00</span>
          <div class="lumen-scrubber-group" id="lumen-mini-scrub">
            <div class="lumen-scrubber-track">
              <div class="lumen-scrubber-fill" id="lumen-mini-scrub-fill" style="width:0%"></div>
              <div class="lumen-scrubber-thumb" id="lumen-mini-scrub-thumb" style="left:0%"></div>
            </div>
          </div>
          <span class="lumen-mini-times" id="lumen-mini-time-total">--:--</span>
        </div>
        <div class="lumen-mini-transport-row">
          <button type="button" class="lumen-mini-ghost" id="lumen-mini-shuffle" title="Shuffle" aria-label="Shuffle" aria-pressed="false">${MINI_ICONS.shuffle}</button>
          <button type="button" class="lumen-mini-skip" id="lumen-mini-prev" title="Previous" aria-label="Previous">${MINI_ICONS.prev}</button>
          <button type="button" class="lumen-mini-play" id="lumen-mini-play" title="Play / Pause" aria-label="Play">${MINI_ICONS.play}</button>
          <button type="button" class="lumen-mini-skip" id="lumen-mini-next" title="Next" aria-label="Next">${MINI_ICONS.next}</button>
          <button type="button" class="lumen-mini-ghost" id="lumen-mini-repeat" title="Repeat" aria-label="Repeat" aria-pressed="false">${MINI_ICONS.repeat}</button>
        </div>
      </div>
    </div>
    <div class="lumen-mini-win">
      <button type="button" class="lumen-icon-btn" id="lumen-mini-max" title="Dock back to full desktop" aria-label="Expand to window">⤢</button>
      <button type="button" class="lumen-icon-btn" id="lumen-mini-close" title="Close mini player" aria-label="Close">✕</button>
    </div>
  `;

  document.body.appendChild(el);
  miniEl = el;
  document.body.classList.add('lumen-mini-custom');

  miniEls = {
    scrubFill: el.querySelector('#lumen-mini-scrub-fill'),
    scrubThumb: el.querySelector('#lumen-mini-scrub-thumb'),
    timeCur: el.querySelector('#lumen-mini-time-cur'),
    timeTotal: el.querySelector('#lumen-mini-time-total'),
    art: el.querySelector('#lumen-mini-art'),
    title: el.querySelector('#lumen-mini-title'),
    artist: el.querySelector('#lumen-mini-artist'),
    playBtn: el.querySelector('#lumen-mini-play'),
    shuffleBtn: el.querySelector('#lumen-mini-shuffle'),
    repeatBtn: el.querySelector('#lumen-mini-repeat'),
  };

  miniEls.shuffleBtn?.addEventListener('click', () => {
    try { LastWave?.player?.toggleShuffle?.(); } catch (_) {}
    syncMiniCard();
  });
  miniEls.repeatBtn?.addEventListener('click', () => {
    try { LastWave?.player?.toggleRepeat?.(); } catch (_) {}
    syncMiniCard();
  });

  el.querySelector('#lumen-mini-max')?.addEventListener('click', () => LastWave?.window?.toggleMiniPlayer?.());
  el.querySelector('#lumen-mini-close')?.addEventListener('click', () => {
    if (clickNativeGlyph('Close mini player', 'Close')) return;
    const danger = document.querySelector('[data-lw="mini-player"] button.mini-glyph.danger');
    if (danger) { try { danger.click(); return; } catch (_) {} }
    LastWave?.window?.toggleMiniPlayer?.();
  });

  el.querySelector('#lumen-mini-prev')?.addEventListener('click', () => LastWave?.player?.previous?.());
  el.querySelector('#lumen-mini-next')?.addEventListener('click', () => LastWave?.player?.next?.());
  miniEls.playBtn?.addEventListener('click', () => {
    LastWave?.player?.togglePlay?.();
    syncMiniCard();
  });

  el.querySelector('#lumen-mini-scrub')?.addEventListener('click', (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const dur = LastWave?.player?.getDuration?.() || playerSnapshot().durationMs / 1000 || 0;
    if (dur > 0) LastWave?.player?.seek?.(ratio * dur);
  });

  const interactive = 'button, input, select, textarea, a, .lumen-scrubber-group';
  el.setAttribute('data-tauri-drag-region', '');
  el.querySelectorAll('*').forEach((node) => {
    if (node.closest(interactive)) return;
    node.setAttribute('data-tauri-drag-region', '');
  });

  el.addEventListener('mousedown', (e) => { if (e.detail > 1) e.stopPropagation(); }, true);

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.detail > 1) return;
    if (e.target.closest(interactive)) return;
    startWindowDrag();
  });

  const partialCleanup = listenLyricsPartials();
  if (partialCleanup) miniCleanups.push(partialCleanup);
  if (LastWave?.events?.on) {
    miniCleanups.push(
      LastWave.events.on('progress', (p) => {
        if (p && typeof p === 'object') {
          lastProgress.positionSec = Number(p.positionSec) || 0;
          lastProgress.durationSec = Number(p.durationSec) || 0;
        }
        syncMiniCard();
      })
    );
    miniCleanups.push(LastWave.events.on('playState', () => syncMiniCard()));
    miniCleanups.push(LastWave.events.on('trackChange', () => syncMiniCard()));
  }

  syncMiniCard();
}

function syncMiniCard() {
  if (!miniEl) return;
  const snap = playerSnapshot();
  const t = snap.track;
  miniEl.classList.toggle('is-playing', snap.isPlaying);

  if (t?.artworkUrl) {
    updateArtworkSeed(t.artworkUrl);
    if (miniEls.art && miniEls.art.src !== t.artworkUrl) miniEls.art.src = t.artworkUrl;
  } else if (t?.accentColor) {
    if (/^#[0-9a-f]{6}$/i.test(t.accentColor)) {
      const hsl = rgbToHsl(parseInt(t.accentColor.slice(1, 3), 16), parseInt(t.accentColor.slice(3, 5), 16), parseInt(t.accentColor.slice(5, 7), 16));
      seedFrom(hsl.h, hsl.s);
    }
    if (miniEls.art && miniEls.art.src) miniEls.art.removeAttribute('src');
  } else if (miniEls.art && miniEls.art.src) {
    miniEls.art.removeAttribute('src');
  }

  const setText = (node, text) => {
    if (node && node.textContent !== text) node.textContent = text;
  };
  setText(miniEls.title, t ? t.title : 'Nothing playing');
  setText(miniEls.artist, t ? t.artist : 'Pick a track to begin');
  if (miniEls.title) miniEls.title.title = t ? t.title : '';

  if (miniEls.playBtn) {
    const glyph = snap.isPlaying ? 'pause' : 'play';
    if (miniEls.playBtn.dataset.glyph !== glyph) {
      miniEls.playBtn.dataset.glyph = glyph;
      miniEls.playBtn.innerHTML = snap.isPlaying ? MINI_ICONS.pause : MINI_ICONS.play;
    }
    miniEls.playBtn.setAttribute('aria-label', snap.isPlaying ? 'Pause' : 'Play');
  }
  if (miniEls.shuffleBtn) {
    const on = Boolean(LastWave?.player?.isShuffling?.());
    miniEls.shuffleBtn.classList.toggle('active', on);
    miniEls.shuffleBtn.setAttribute('aria-pressed', String(on));
  }
  if (miniEls.repeatBtn) {
    const on = Boolean(LastWave?.player?.isRepeating?.());
    miniEls.repeatBtn.classList.toggle('active', on);
    miniEls.repeatBtn.setAttribute('aria-pressed', String(on));
  }

  updateScrubbers(snap);
}

const BAR_COUNT = 28;
const levels = new Float32Array(BAR_COUNT);
let liveBins = null;
let liveRms = 0;
let idlePhase = 0;
let lastBass = '';
let rafId = null;

const unsubSpectrum = LastWave?.player?.onSpectrum
  ? LastWave.player.onSpectrum((frame) => {
      liveBins = frame?.bins || null;
      liveRms = typeof frame?.rms === 'number' ? frame.rms : 0;
    })
  : null;

function drawViz() {
  if (!vizCanvas || !vizCtx || !state.deckVisible || isMiniPlayerActive() || perfMode()) return;
  const rect = vizCanvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const dpr = window.devicePixelRatio || 1;
  const w = Math.floor(rect.width * dpr);
  const h = Math.floor(rect.height * dpr);
  if (vizCanvas.width !== w || vizCanvas.height !== h) {
    vizCanvas.width = w;
    vizCanvas.height = h;
  }
  const ctx = vizCtx;
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, rect.width, rect.height);

  const cs = getComputedStyle(document.documentElement);
  const accent = cs.getPropertyValue('--lumen-accent').trim() || '#f7a8c8';
  const grad = ctx.createLinearGradient(0, rect.height, rect.width, 0);
  grad.addColorStop(0, accent);
  grad.addColorStop(1, '#ffffff');
  ctx.fillStyle = grad;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 8;

  const padX = 6;
  const padY = 4;
  const usableW = rect.width - padX * 2;
  const usableH = rect.height - padY * 2;
  const gap = 3;
  const barW = Math.max(2, (usableW - gap * (BAR_COUNT - 1)) / BAR_COUNT);
  for (let i = 0; i < BAR_COUNT; i++) {
    const barH = levels[i] * usableH;
    if (barH < 1.5) continue;
    const x = padX + i * (barW + gap);
    const y = rect.height - padY - barH;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, barW, barH, 2);
    else ctx.rect(x, y, barW, barH);
    ctx.fill();
  }
  ctx.restore();
}

function vizFrame() {
  rafId = requestAnimationFrame(vizFrame);
  const perfModeActive = perfMode();
  const playing = !perfModeActive && Boolean(LastWave?.player?.isPlaying?.());
  let bassEnergy = 0;

  if (playing && liveBins && liveBins.length > 0) {
    const binCount = liveBins.length;
    for (let i = 0; i < BAR_COUNT; i++) {
      const start = Math.floor((i * binCount) / BAR_COUNT);
      const end = Math.max(start + 1, Math.floor(((i + 1) * binCount) / BAR_COUNT));
      let sum = 0;
      for (let j = start; j < end; j++) sum += liveBins[Math.min(binCount - 1, j)] || 0;
      const val = Math.max(0.05, Math.min(1, sum / (end - start)));
      levels[i] = levels[i] * 0.45 + val * 0.55;
      if (i < 5) bassEnergy += levels[i];
    }
    bassEnergy = Math.max(bassEnergy / 5, Math.min(1, liveRms * 2.2));
  } else if (playing) {
    idlePhase += 0.085;
    for (let i = 0; i < BAR_COUNT; i++) {
      const wave =
        0.40 + 0.34 * Math.sin(idlePhase + i * 0.42) + 0.22 * Math.cos(idlePhase * 1.65 - i * 0.28);
      levels[i] = Math.max(0.08, Math.min(1, wave));
      if (i < 5) bassEnergy += levels[i];
    }
    bassEnergy /= 5;
  } else {
    for (let i = 0; i < BAR_COUNT; i++) levels[i] = levels[i] * 0.82 + 0.05 * 0.18;
  }

  const bass = bassEnergy.toFixed(2);
  if (bass !== lastBass) {
    lastBass = bass;
    document.documentElement.style.setProperty('--lumen-bass-level', bass);
  }

  drawViz();
}

let toastEl = null;
let toastTimer = null;const BOOT_WAVE =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M3 12h2M7 7v10M11 4v16M15 8v8M19 10v4"/></svg>';

let bootEl = null;
let bootTimer = null;

function destroyBootSplash() {
  clearTimeout(bootTimer);
  bootTimer = null;
  bootEl?.remove();
  bootEl = null;
}

function ensureBootSplash() {
  if (bootEl || isMiniPlayerActive()) return;
  const instant = reduceMotion || perfMode();
  bootEl = document.createElement('div');
  bootEl.id = 'lumen-boot';
  bootEl.className = 'lumen-boot' + (instant ? ' is-instant' : '');
  bootEl.setAttribute('aria-hidden', 'true');
  bootEl.innerHTML = `
    <div class="lumen-boot-card">
      <div class="lumen-boot-mark">${BOOT_WAVE}</div>
      <div class="lumen-boot-word">Lumen Glass</div>
      <div class="lumen-boot-sub">LastWave Desktop</div>
      <div class="lumen-boot-eq"><i></i><i></i><i></i><i></i><i></i></div>
    </div>`;
  document.body.appendChild(bootEl);
  const life = instant ? 300 : 1900;
  bootTimer = setTimeout(() => {
    bootEl?.classList.add('is-leaving');
    bootTimer = setTimeout(destroyBootSplash, instant ? 100 : 460);
  }, life);
}

function showToast(msg) {
  if (!toastEl || !document.body.contains(toastEl)) {
    toastEl = document.createElement('div');
    toastEl.id = 'lumen-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.style.cssText = [
      'position:fixed', 'top:18px', 'left:50%', 'transform:translateX(-50%)',
      'z-index:120', 'padding:9px 18px', 'border-radius:9999px',
      'font-family:inherit', 'font-size:12px', 'font-weight:600', 'line-height:1.4', 'color:var(--lumen-text,#f5f5f7)',
      'background:linear-gradient(180deg,rgba(255,255,255,0.16),rgba(255,255,255,0.05))',
      'backdrop-filter:blur(18px) saturate(200%)', '-webkit-backdrop-filter:blur(18px) saturate(200%)',
      'border:1px solid rgba(255,255,255,0.24)',
      'box-shadow:0 14px 36px -6px rgba(0,0,0,0.56), inset 0 2px 1px rgba(255,255,255,0.45)',
      'opacity:0', 'transition:opacity 0.3s ease, translate 0.3s ease', 'pointer-events:none',
    ].join(';');
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = msg;
  toastEl.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, 2200);
}

function applyLayout(shouldPersist = true) {
  const miniActive = isMiniPlayerActive();
  document.documentElement.setAttribute('data-lumen-skin', state.skin);
  document.body.classList.toggle('lumen-in-mini-player', miniActive);

  ensureGlassLayers();
  ensureMetaballDefs();

  if (miniActive) {
    ensureShellLayer();
    destroyDeck();
    ensureMiniCard();
    applyDesktopLens();
    document.body.classList.remove('lumen-compact-docked');
    if (shouldPersist) persistState();
    return;
  }

  destroyMiniCard();
  ensureDeck();
  ensureShellLayer();

  const compact = window.innerWidth < 620 || window.innerHeight < 460;
  document.body.classList.toggle('lumen-compact-docked', compact);

  if (deckEl) {
    deckEl.classList.toggle('is-hidden', !state.deckVisible);
    if (!state.deckVisible) deckEl.setAttribute('aria-hidden', 'true');
    else deckEl.removeAttribute('aria-hidden');

    const deckW = Math.min(state.deck.width, Math.max(340, window.innerWidth - 24));
    const deckH = Math.min(state.deck.height, Math.max(DECK_MIN_H, window.innerHeight - 132));
    const defaultX = Math.max(16, window.innerWidth - deckW - 24);
    const defaultY = Math.max(56, window.innerHeight - deckH - 104);
    const x = Math.min(Math.max(12, state.deck.x ?? defaultX), Math.max(12, window.innerWidth - deckW - 12));
    const y = Math.min(Math.max(52, state.deck.y ?? defaultY), Math.max(52, window.innerHeight - deckH - 104));
    deckEl.style.left = x + 'px';
    deckEl.style.top = y + 'px';
    deckEl.style.width = deckW + 'px';
    deckEl.style.height = deckH + 'px';
    syncDeckDensity();
  }

  syncDeckUI();
  if (shouldPersist) persistState();
}

function syncTrackUI() {
  if (isMiniPlayerActive()) {
    syncMiniCard();
    return;
  }
  const track = LastWave?.player?.getCurrentTrack?.() || null;
  if (track?.artworkUrl) updateArtworkSeed(track.artworkUrl);
  else if (track?.accentColor && /^#[0-9a-f]{6}$/i.test(track.accentColor)) {
    const hsl = rgbToHsl(parseInt(track.accentColor.slice(1, 3), 16), parseInt(track.accentColor.slice(3, 5), 16), parseInt(track.accentColor.slice(5, 7), 16));
    seedFrom(hsl.h, hsl.s);
  }
  syncDeckUI();
  syncShell();
}

const SHELL_ICONS = {
  wave: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M3 12h2M7 7v10M11 4v16M15 8v8M19 10v4"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  lyrics: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h10M4 18h13"/></svg>',
};

let hdrSlotEl = null;
let dacEl = null;
let clarityMiniEl = null;
let brandEl = null;
let railCardEl = null;
let heroWrapEl = null;
let ccEl = null;
let ccOpen = false;
let heroLastArt = null;

function shellEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function setText(el, value) {
  if (el && el.textContent !== value) el.textContent = value;
}

function applyShellAttr() {
  const root = document.documentElement;
  if (state.shell && !isMiniPlayerActive()) root.dataset.lumenShell = 'canvas';
  else delete root.dataset.lumenShell;
}

function partOfDay() {
  const h = new Date().getHours();
  const part = h < 5 ? 'Night' : h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : h < 22 ? 'Evening' : 'Night';
  let day = '';
  try { day = new Date().toLocaleDateString(undefined, { weekday: 'long' }); } catch (_) {}
  return (day ? day + ' ' : '') + part;
}

function trackSpec(track) {
  if (!track) return { codec: '', depth: '', rate: '', line: 'Idle · nothing playing' };
  const codec = track.codec ? String(track.codec).toUpperCase() : '';
  const depth = track.bitDepth ? track.bitDepth + '-bit' : '';
  const rate = track.sampleRateHz ? +(track.sampleRateHz / 1000).toFixed(1) + ' kHz' : '';
  const line = [codec, [depth, rate].filter(Boolean).join(' / ')].filter(Boolean).join(' · ') || 'Playing';
  return { codec, depth, rate, line };
}

function buildClarityMini() {
  const wrap = shellEl('div', 'lumen-capsule lumen-clarity-mini');
  wrap.title = 'Liquid Glass: Clear vs Frosted Tint';
  const input = document.createElement('input');
  input.type = 'range';
  input.min = '16';
  input.max = '74';
  input.value = String(state.clarity);
  input.setAttribute('aria-label', 'Glass clarity');
  input.addEventListener('input', () => {
    state.clarity = Number(input.value);
    document.documentElement.style.setProperty('--lumen-glass-alpha', (state.clarity / 100).toFixed(2));
    syncDeckUI();
    persistState();
  });
  wrap.append(shellEl('span', '', 'Clear'), input, shellEl('span', '', 'Tint'));
  return wrap;
}

function ensureHeaderSlot() {
  const bar = document.querySelector('[data-lw="title-bar"] .title-bar');
  if (!bar) return;
  if (hdrSlotEl && bar.contains(hdrSlotEl)) return;
  hdrSlotEl?.remove();
  hdrSlotEl = shellEl('div', 'lumen-hdr-slot');

  dacEl = shellEl('button', 'lumen-capsule lumen-dac');
  dacEl.type = 'button';
  dacEl.title = 'Audio output path';
  dacEl.append(
    shellEl('span', 'lumen-pulse'),
    shellEl('span', 'lumen-dac-text'),
    shellEl('span', 'lumen-chip')
  );
  dacEl.addEventListener('click', () => LastWave?.window?.toggleRightPanel?.('output'));

  clarityMiniEl = buildClarityMini();
  hdrSlotEl.append(dacEl, clarityMiniEl);
  bar.append(hdrSlotEl);
}

function ensureBrandAndRailCard() {
  const rail = document.querySelector('[data-lw="sidebar"].rail');
  const nav = rail?.querySelector('.rail-nav');
  if (!rail || !nav) return;
  const parent = nav.parentElement || rail;

  if (!brandEl || !parent.contains(brandEl)) {
    brandEl?.remove();
    brandEl = shellEl('div', 'lumen-brand');
    const mark = shellEl('div', 'lumen-brand-mark');
    mark.innerHTML = SHELL_ICONS.wave;
    const text = shellEl('div', 'lumen-brand-text');
    text.append(shellEl('div', 'lumen-brand-name', 'LastWave'), shellEl('div', 'lumen-brand-sub', 'Lumen Glass'));
    brandEl.append(mark, text);
    parent.insertBefore(brandEl, nav);
  }

  if (!railCardEl || !parent.contains(railCardEl)) {
    railCardEl?.remove();
    railCardEl = shellEl('div', 'lumen-rail-card');
    const row = shellEl('div', 'lumen-rail-card-row');
    row.append(shellEl('span', 'lumen-rail-card-title', 'Up next'), shellEl('span', 'lumen-rail-card-state'));
    railCardEl.append(row, shellEl('p'));
    nav.after(railCardEl);
  }
}

function buildHero() {
  const wrap = shellEl('div', 'lumen-hero-wrap');

  const heroCard = shellEl('div', 'lumen-tonal lumen-hero');
  const art = shellEl('div', 'lumen-hero-art');
  art.setAttribute('role', 'button');
  art.setAttribute('aria-label', 'Play or pause');
  art.addEventListener('click', togglePlayFromShell);
  const body = shellEl('div', 'lumen-hero-body');
  const eyebrow = shellEl('div', 'lumen-capsule lumen-eyebrow');
  const title = shellEl('h2', 'lumen-hero-title');
  const artist = shellEl('p', 'lumen-hero-artist');
  const actions = shellEl('div', 'lumen-hero-actions');
  const playBtn = shellEl('button', 'lumen-btn-primary');
  playBtn.type = 'button';
  playBtn.addEventListener('click', togglePlayFromShell);
  const lyricsBtn = shellEl('button', 'lumen-capsule lumen-btn-glass');
  lyricsBtn.type = 'button';
  lyricsBtn.innerHTML = SHELL_ICONS.lyrics;
  lyricsBtn.append(shellEl('span', '', 'Lyrics & Now Playing'));
  lyricsBtn.addEventListener('click', () => LastWave?.nav?.navigate?.('/now-playing'));
  actions.append(playBtn, lyricsBtn);
  body.append(eyebrow, title, artist, actions);
  heroCard.append(art, body);

  const engine = shellEl('div', 'lumen-tonal lumen-engine');
  const head = shellEl('div', 'lumen-engine-head');
  const bars = shellEl('span', 'lumen-bars');
  for (let i = 0; i < 4; i++) bars.append(document.createElement('i'));
  head.append(shellEl('span', 'lumen-engine-title', 'Signal path'), bars);
  const grid = shellEl('div', 'lumen-stat-grid');
  for (const key of ['format', 'rate', 'depth', 'queue']) {
    const stat = shellEl('div', 'lumen-stat');
    stat.dataset.stat = key;
    stat.append(shellEl('div', 'lumen-stat-label'), shellEl('div', 'lumen-stat-value'));
    grid.append(stat);
  }
  engine.append(head, grid, shellEl('div', 'lumen-engine-foot'));

  wrap.append(heroCard, engine);
  return wrap;
}

function ensureHero() {
  const home = document.querySelector('[data-lw="home-page"]');
  if (!home) {
    heroWrapEl?.remove();
    heroWrapEl = null;
    heroLastArt = null;
    return;
  }
  if (heroWrapEl && home.contains(heroWrapEl)) return;
  heroWrapEl?.remove();
  heroWrapEl = buildHero();
  heroLastArt = null;
  const header = home.querySelector('header');
  if (header && header.parentElement) header.after(heroWrapEl);
  else home.prepend(heroWrapEl);
}

function togglePlayFromShell() {
  const p = LastWave?.player;
  if (!p) return;
  if (p.getCurrentTrack?.()) p.togglePlay?.();
  else p.play?.();
}

function nextInQueue(track) {
  const queue = LastWave?.player?.getQueue?.() || [];
  if (!queue.length) return { queue, next: null };
  const idx = track ? queue.findIndex((q) => q && q.id === track.id) : -1;
  return { queue, next: idx >= 0 ? queue[idx + 1] || null : queue[0] || null };
}

function syncShell() {
  const root = document.documentElement;
  if (!state.shell || isMiniPlayerActive()) {
    delete root.dataset.lumenPlaying;
    return;
  }
  const player = LastWave?.player;
  const track = player?.getCurrentTrack?.() || null;
  const playing = Boolean(player?.isPlaying?.());
  const spec = trackSpec(track);
  const { queue, next } = nextInQueue(track);

  root.dataset.lumenPlaying = playing ? 'true' : 'false';

  if (dacEl) {
    dacEl.classList.toggle('is-live', playing);
    setText(dacEl.querySelector('.lumen-dac-text'), spec.line);
    const chip = dacEl.querySelector('.lumen-chip');
    if (chip) {
      setText(chip, spec.codec);
      chip.style.display = spec.codec ? '' : 'none';
    }
  }
  const slider = clarityMiniEl?.querySelector('input');
  if (slider && Number(slider.value) !== state.clarity) slider.value = String(state.clarity);

  if (railCardEl) {
    setText(railCardEl.querySelector('.lumen-rail-card-state'), queue.length ? queue.length + ' queued' : 'Empty');
    railCardEl.querySelector('.lumen-rail-card-state')?.classList.toggle('is-idle', !queue.length);
    setText(
      railCardEl.querySelector('p'),
      next ? [next.title, next.artist].filter(Boolean).join(' · ') : 'Nothing queued. Start something and it lands here.'
    );
  }

  if (heroWrapEl) {
    const hero = heroWrapEl.querySelector('.lumen-hero');
    hero?.classList.toggle('is-playing', playing);
    heroWrapEl.querySelector('.lumen-engine')?.classList.toggle('is-playing', playing);
    setText(heroWrapEl.querySelector('.lumen-eyebrow'), '✨ ' + partOfDay() + ' · ' + (track ? (playing ? 'Now playing' : 'Paused') : 'Ready'));
    setText(heroWrapEl.querySelector('.lumen-hero-title'), track ? track.title || 'Untitled' : 'Nothing playing');
    setText(
      heroWrapEl.querySelector('.lumen-hero-artist'),
      track ? [track.artist, track.album].filter(Boolean).join(' · ') : 'Pick something to start'
    );

    const playBtn = heroWrapEl.querySelector('.lumen-btn-primary');
    if (playBtn) {
      const label = playing ? 'Pause' : track ? 'Play' : 'Start playing';
      if (playBtn.dataset.label !== label) {
        playBtn.dataset.label = label;
        playBtn.innerHTML = playing ? SHELL_ICONS.pause : SHELL_ICONS.play;
        playBtn.append(shellEl('span', '', label));
      }
    }

    const artWrap = heroWrapEl.querySelector('.lumen-hero-art');
    const url = track?.artworkUrl || '';
    if (artWrap && url !== heroLastArt) {
      heroLastArt = url;
      artWrap.textContent = '';
      if (url) {
        const img = document.createElement('img');
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.src = url;
        artWrap.append(img);
      }
    }

    const vals = {
      format: ['Format', spec.codec || '—'],
      rate: ['Sample rate', spec.rate || '—'],
      depth: ['Bit depth', spec.depth || '—'],
      queue: ['In queue', String(queue.length)],
    };
    for (const [key, [label, value]] of Object.entries(vals)) {
      const stat = heroWrapEl.querySelector('[data-stat="' + key + '"]');
      if (!stat) continue;
      setText(stat.children[0], label);
      setText(stat.children[1], value);
      stat.children[1].classList.toggle('is-accent', key === 'format' && Boolean(spec.codec));
    }
    let vol = null;
    try { vol = player?.getVolume?.(); } catch (_) {}
    setText(
      heroWrapEl.querySelector('.lumen-engine-foot'),
      typeof vol === 'number' ? 'Volume ' + Math.round(vol * 100) + '%' + (player?.isMuted?.() ? ' · muted' : '') : ''
    );
  }
}

function destroyShellLayer() {
  hdrSlotEl?.remove();
  brandEl?.remove();
  railCardEl?.remove();
  heroWrapEl?.remove();
  hdrSlotEl = dacEl = clarityMiniEl = brandEl = railCardEl = heroWrapEl = null;
  heroLastArt = null;
}

function ensureShellLayer() {
  applyShellAttr();
  if (!state.shell || isMiniPlayerActive()) {
    destroyShellLayer();
    return;
  }
  ensureHeaderSlot();
  ensureBrandAndRailCard();
  ensureHero();
  syncShell();
}

function makeCcRow(title, desc, key, onChange) {
  const row = shellEl('div', 'lumen-cc-row');
  const copy = shellEl('div');
  copy.append(shellEl('b', '', title), shellEl('span', '', desc));
  const sw = shellEl('button', 'lumen-switch');
  sw.type = 'button';
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-label', title);
  sw.dataset.key = key;
  sw.append(document.createElement('i'));
  sw.addEventListener('click', () => {
    state[key] = !state[key];
    onChange();
    syncCc();
    persistState();
  });
  row.append(copy, sw);
  return row;
}

function syncCc() {
  if (!ccEl) return;
  for (const sw of ccEl.querySelectorAll('.lumen-switch')) {
    sw.setAttribute('aria-checked', state[sw.dataset.key] ? 'true' : 'false');
  }
}

function ensureCc() {
  if (ccEl && document.body.contains(ccEl)) return;
  ccEl = shellEl('aside', 'lumen-cc');
  ccEl.setAttribute('role', 'dialog');
  ccEl.setAttribute('aria-label', 'Lumen Glass layout');
  ccEl.append(shellEl('h3', '', 'Lumen Glass'), shellEl('div', 'lumen-cc-sub', 'Canvas shell · Alt+K'));
  ccEl.append(
    makeCcRow('Canvas layout', 'Floating toolbar, capsule rail, hero and drawer', 'shell', () => { ensureShellLayer(); }),
    makeCcRow('Ambient orbs', 'Drifting colour fields behind the window', 'orbs', () => { ensureGlassLayers(); syncDeckUI(); }),
    makeCcRow('Lumen Lens deck', 'The draggable floating player', 'deckVisible', () => { applyLayout(false); })
  );
  document.body.append(ccEl);
  syncCc();
}

function setCcOpen(open) {
  ccOpen = open;
  if (open) ensureCc();
  syncCc();
  ccEl?.classList.toggle('is-open', open);
}

function destroyCc() {
  ccEl?.remove();
  ccEl = null;
  ccOpen = false;
}

document.documentElement.style.setProperty('--lumen-glass-alpha', (state.clarity / 100).toFixed(2));
pushSkinToApp();
applyFinish(false);
ensureBootSplash();
applyLayout(false);
syncTrackUI();
rafId = requestAnimationFrame(vizFrame);

const cleanups = [];
let disposed = false;
let shellCheckQueued = false;

function tagSearchPopover() {
  const tagged = document.querySelectorAll('[data-lumen-popover]');
  const input = document.querySelector('[data-lw="title-search"]');
  if (!state.shell || !input) {
    tagged.forEach((n) => n.removeAttribute('data-lumen-popover'));
    return;
  }
  const ir = input.getBoundingClientRect();
  const pool = [
    ...document.querySelectorAll('[data-lw="title-bar"] *'),
    ...document.body.children,
  ];
  let found = null;
  for (const node of pool) {
    if (node === input || node.contains(input) || node.id === 'lumen-lens-deck') continue;
    const pos = getComputedStyle(node).position;
    if (pos !== 'absolute' && pos !== 'fixed') continue;
    const r = node.getBoundingClientRect();
    if (r.width < 150 || r.height < 40) continue;
    if (r.top < ir.bottom - 4 || r.top > ir.bottom + 48) continue;
    if (r.left > ir.right || r.right < ir.left) continue;
    found = node;
    break;
  }
  tagged.forEach((n) => { if (n !== found) n.removeAttribute('data-lumen-popover'); });
  if (found && !found.hasAttribute('data-lumen-popover')) found.setAttribute('data-lumen-popover', '');
}

/* Rail resize guard: while the side rail animates its width, the heavy backdrop
   blurs are re-rasterised every frame (dropped frames). Flag the root for the
   duration so the stylesheet can drop them, then restore them. */
const RAIL_ANIM_ATTR = 'data-lumen-rail-anim';
const RAIL_PROPS = new Set(['width', 'min-width', 'max-width', 'flex-basis', 'grid-template-columns', 'margin-left', 'margin-inline-start']);
let railAnimTimer = 0;
let railWatchEl = null;
let railWatchObs = null;
let railWasExpanded = null;

function endRailAnim() {
  clearTimeout(railAnimTimer);
  railAnimTimer = 0;
  document.documentElement.removeAttribute(RAIL_ANIM_ATTR);
}

function beginRailAnim(ms) {
  if (disposed) return;
  document.documentElement.setAttribute(RAIL_ANIM_ATTR, 'true');
  clearTimeout(railAnimTimer);
  railAnimTimer = setTimeout(endRailAnim, ms);
}

function onRailTransition(e) {
  if (!RAIL_PROPS.has(e.propertyName)) return;
  const t = e.target;
  if (!(t instanceof Element) || !t.matches('[data-lw="sidebar"].rail')) return;
  const finished = e.type === 'transitionend' || e.type === 'transitioncancel';
  beginRailAnim(finished ? 80 : 700);
}

function watchRail() {
  const rail = document.querySelector('[data-lw="sidebar"].rail');
  if (rail === railWatchEl) return;
  railWatchObs?.disconnect();
  railWatchObs = null;
  railWatchEl = rail;
  if (!rail) return;
  railWasExpanded = rail.classList.contains('expanded');
  railWatchObs = new MutationObserver(() => {
    const now = rail.classList.contains('expanded');
    if (now === railWasExpanded) return;
    railWasExpanded = now;
    beginRailAnim(450);
  });
  railWatchObs.observe(rail, { attributes: true, attributeFilter: ['class'] });
}

const RAIL_EVENTS = ['transitionrun', 'transitionstart', 'transitionend', 'transitioncancel'];
RAIL_EVENTS.forEach((t) => document.addEventListener(t, onRailTransition, true));
cleanups.push(() => {
  RAIL_EVENTS.forEach((t) => document.removeEventListener(t, onRailTransition, true));
  railWatchObs?.disconnect();
  railWatchObs = railWatchEl = null;
  endRailAnim();
});

const shellObserver = new MutationObserver(() => {
  if (shellCheckQueued) return;
  shellCheckQueued = true;
  requestAnimationFrame(() => {
    shellCheckQueued = false;
    if (disposed) return;
    tagSearchPopover();
    watchRail();
    const miniNow = isMiniPlayerActive();
    const wasMini = document.body.classList.contains('lumen-in-mini-player');
    const missingPiece = miniNow ? !miniEl : Boolean(state.deckVisible) && !deckEl;
    const shellMissing =
      !miniNow &&
      state.shell &&
      ((document.querySelector('[data-lw="title-bar"] .title-bar') && !(hdrSlotEl && hdrSlotEl.isConnected)) ||
        (document.querySelector('[data-lw="sidebar"].rail .rail-nav') && !(brandEl && brandEl.isConnected)) ||
        (document.querySelector('[data-lw="home-page"]') ? !(heroWrapEl && heroWrapEl.isConnected) : Boolean(heroWrapEl)));
    if (shellMissing && miniNow === wasMini && !missingPiece) {
      ensureShellLayer();
      return;
    }
    if (miniNow !== wasMini || missingPiece) {
      applyLayout(false);
      if (!miniNow) syncTrackUI();
    }
  });
});
shellObserver.observe(document.body, { childList: true, subtree: true });
watchRail();
cleanups.push(() => shellObserver.disconnect());

if (LastWave?.ui?.registerPlayerBarControl) {
  cleanups.push(
    LastWave.ui.registerPlayerBarControl(
      {
        id: 'lumen-lens-toggle',
        label: 'Toggle Lumen Lens deck (Alt+L)',
        icon: 'sparkles',
        onClick: () => {
          state.deckVisible = !state.deckVisible;
          applyLayout(true);
        },
      },
      pluginId || 'lumen-glass-theme'
    )
  );
}

if (LastWave?.ui?.registerPlayerBarControl) {
  cleanups.push(
    LastWave.ui.registerPlayerBarControl(
      {
        id: 'lumen-layout-toggle',
        label: 'Lumen Glass layout (Alt+K)',
        icon: 'layers',
        onClick: () => setCcOpen(!ccOpen),
      },
      pluginId || 'lumen-glass-theme'
    )
  );
}

if (LastWave?.events?.on) {
  cleanups.push(LastWave.events.on('trackChange', syncTrackUI));
  cleanups.push(LastWave.events.on('playState', syncTrackUI));
  cleanups.push(LastWave.events.on('queueUpdate', syncTrackUI));
  cleanups.push(
    LastWave.events.on('progress', (p) => {
      if (p && typeof p === 'object') {
        lastProgress.positionSec = Number(p.positionSec) || 0;
        lastProgress.durationSec = Number(p.durationSec) || 0;
      }
      if (!isMiniPlayerActive()) updateScrubbers(playerSnapshot());
    })
  );
}

if (LastWave?.theme?.onVariantChange) {
  cleanups.push(
    LastWave.theme.onVariantChange((variant) => {
      if (variant && SKINS.some((s) => s.id === variant) && state.skin !== variant) {
        state.skin = variant;
        applyFinish(false);
        pushSkinToApp();
        applyLayout(true);
      }
    })
  );
}

const isTypingTarget = (t) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

const onKeyDown = (e) => {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || isTypingTarget(e.target)) return;
  const key = { KeyL: 'l', KeyS: 's', KeyO: 'o', KeyK: 'k' }[e.code];
  if (!key) return;
  if (key === 'l') {
    e.preventDefault();
    state.deckVisible = !state.deckVisible;
    applyLayout(true);
  } else if (key === 's') {
    e.preventDefault();
    const idx = SKINS.findIndex((s) => s.id === state.skin);
    setSkin(SKINS[(idx + 1) % SKINS.length].id);
  } else if (key === 'k') {
    e.preventDefault();
    setCcOpen(!ccOpen);
  } else if (key === 'o') {
    e.preventDefault();
    state.orbs = !state.orbs;
    ensureGlassLayers();
    syncDeckUI();
    persistState();
  }
};
window.addEventListener('keydown', onKeyDown);
cleanups.push(() => window.removeEventListener('keydown', onKeyDown));

const onCcPointerDown = (e) => {
  if (!ccOpen || !ccEl || !(e.target instanceof Element)) return;
  if (ccEl.contains(e.target) || e.target.closest('[aria-label="Lumen Glass layout (Alt+K)"]')) return;
  setCcOpen(false);
};
const onCcEscape = (e) => { if (e.key === 'Escape' && ccOpen) setCcOpen(false); };
window.addEventListener('pointerdown', onCcPointerDown, true);
window.addEventListener('keydown', onCcEscape);
cleanups.push(() => {
  window.removeEventListener('pointerdown', onCcPointerDown, true);
  window.removeEventListener('keydown', onCcEscape);
});

const onResize = () => applyLayout(false);
window.addEventListener('resize', onResize);
cleanups.push(() => window.removeEventListener('resize', onResize));

if (channel) {
  const onChannelMsg = (ev) => {
    if (ev.data?.type === 'LUMEN_STATE_SYNC' && ev.data.state) {
      const next = sanitizeState(ev.data.state);
      const skinChanged = next.skin !== state.skin;
      Object.assign(state, next);
      if (skinChanged) { pushSkinToApp(); applyFinish(false); }
      document.documentElement.style.setProperty('--lumen-glass-alpha', (state.clarity / 100).toFixed(2));
      applyLayout(false);
    }
  };
  channel.addEventListener('message', onChannelMsg);
  cleanups.push(() => {
    channel.removeEventListener('message', onChannelMsg);
    channel.close();
  });
}

return () => {
  disposed = true;
  clearDesktopLens();
  if (rafId !== null) cancelAnimationFrame(rafId);
  if (typeof unsubSpectrum === 'function') unsubSpectrum();
  for (const fn of cleanups) {
    try {
      fn();
    } catch (_) {}
  }
  document.querySelectorAll('[data-lumen-popover]').forEach((n) => n.removeAttribute('data-lumen-popover'));
  destroyDeck();
  destroyMiniCard();
  destroyShellLayer();
  destroyCc();
  delete document.documentElement.dataset.lumenShell;
  delete document.documentElement.dataset.lumenPlaying;
  document.getElementById('lumen-ambient-layer')?.remove();
  document.getElementById('lumen-specular-layer')?.remove();
  document.getElementById('lumen-metaball-defs')?.remove();
  document.getElementById('lumen-toast')?.remove();
  destroyBootSplash();
  const rootStyle = document.documentElement.style;
  for (const prop of [
    '--lumen-bass-level',
    '--lumen-mouse-x',
    '--lumen-mouse-y',
    '--lumen-glass-alpha',
    '--lumen-seed-hue',
    '--lumen-seed-sat',
    '--lumen-dynamic-hue',
    '--lumen-dynamic-sat',
  ]) {
    rootStyle.removeProperty(prop);
  }
  document.documentElement.removeAttribute('data-lumen-skin');
  document.body.classList.remove(
    'lumen-in-mini-player',
    'lumen-mini-custom',
    'lumen-compact-docked'
  );
};