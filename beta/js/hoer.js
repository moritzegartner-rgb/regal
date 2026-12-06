// =====================================================================
// Hörabend: iPhone quer drehen → alle CDs stehen als Reihe auf einem Holzbrett.
// Wischen blättert, Antippen holt eine CD nach vorn (nochmal tippen = Album öffnen).
// Unten links die Stimmung (Gemütlich, Nachdenklich, Fröhlich, Energisch) und wie viele CDs –
// der große Knopf stellt daraus ein Set zusammen, jede CD lässt sich austauschen, „Set abspielen“
// spielt alles nacheinander über Spotify. Schwenkt man das iPhone, drehen sich die CDs leicht mit.
// =====================================================================
import * as jewel from './jewel.js';
import * as motion from './motion.js';
import { $, esc, icon, toast } from './util.js';

const H = {
  ctx: null, el: null, open: false, auto: false,
  all: [], list: [], els: [], pos: 0, target: 0, raf: 0, s: 180,
  ty: 0, tx: 0, unsub: null, drag: null, moved: false,
  mood: 'any', count: 3, moods: null, moodBusy: false,
  mode: 'row', set: [], setEls: [], calm: false, title: '',
};
const WIN = 9; // so viele Hüllen links und rechts werden gebaut
const MOODS = [
  { id: 'cozy', label: 'Gemütlich', ic: 'sofa' },
  { id: 'moody', label: 'Nachdenklich', ic: 'moon' },
  { id: 'bright', label: 'Fröhlich', ic: 'sun' },
  { id: 'intense', label: 'Energisch', ic: 'bolt' },
];
const AVG_MS = 48 * 60e3; // so lang ist eine CD im Schnitt, solange die echte Dauer fehlt
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const isOpen = () => H.open;

export function init(ctx) {
  H.ctx = ctx;
  const mq = window.matchMedia('(orientation: landscape) and (max-height: 520px)');
  const onTurn = () => {
    if (mq.matches) { if (!H.open && ctx.canAutoOpen()) open({ auto: true }); }
    else if (H.open && H.auto) close();
  };
  mq.addEventListener?.('change', onTurn);
  H.onTurn = onTurn;
  setTimeout(onTurn, 600); // schon quer gestartet
  window.addEventListener('resize', () => { if (H.open) layoutAll(); });
  window.addEventListener('hashchange', () => { if (H.open && !H.keepOnHash) close(); });
  document.addEventListener('keydown', (e) => {
    if (!H.open || document.activeElement?.tagName === 'INPUT') return;
    if (e.key === 'Escape') { if (H.mode === 'set') showRow(); else close(); }
    if (H.mode !== 'row') return;
    if (e.key === 'ArrowRight') go(Math.round(H.target) + 1);
    if (e.key === 'ArrowLeft') go(Math.round(H.target) - 1);
    if (e.key === 'a') motion.nudge(-8); // zum Ausprobieren am Computer
    if (e.key === 'd') motion.nudge(8);
  });
}

// ---------- Öffnen / Schließen ----------
// only: Liste von CD-IDs (z. B. eine eigene Sammlung), title: steht dann oben statt des Datums
export function open({ auto = false, only = null, title = '' } = {}) {
  if (H.open) return;
  let all = H.ctx.entries();
  if (only) { const keep = new Set(only); all = all.filter((e) => keep.has(e.id)); }
  if (!all.length) { if (!auto) toast(only ? 'Diese Sammlung ist noch leer.' : 'Noch keine CDs in der Sammlung.'); return; }
  H.title = title;
  H.open = true;
  H.auto = auto;
  H.all = all;
  H.mode = 'row';
  H.calm = false;
  jewel.initJewel();
  const el = document.createElement('div');
  el.className = 'ha';
  el.innerHTML = shellHtml();
  document.body.appendChild(el);
  document.body.classList.add('ha-open');
  H.el = el;
  bind(el);
  applyMood(H.mood, { quiet: true });
  requestAnimationFrame(() => el.classList.add('in'));
  H.unsub = motion.subscribe((y, x) => { H.ty = clamp(y * 0.55, -13, 13); H.tx = clamp(x * 0.4, -6, 6); layoutAll(); });
  H.ctx.loadMoods?.().then((m) => { if (m && H.open) { H.moods = m; refreshCounts(); } }).catch(() => {});
}

export function close() {
  if (!H.open) return;
  H.open = false;
  cancelAnimationFrame(H.raf);
  H.unsub?.();
  H.unsub = null;
  const el = H.el;
  H.el = null;
  H.els = [];
  H.setEls = [];
  document.body.classList.remove('ha-open');
  el.classList.remove('in');
  setTimeout(() => el.remove(), 380);
}

function shellHtml() {
  const d = new Date();
  const date = d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').replace(',', '');
  return `
    <div class="ha-light"></div>
    <div class="ha-stage"><div class="ha-world"><div class="ha-board"><i class="ha-grain"></i></div><div class="ha-edge"></div><div class="ha-items"></div></div></div>
    <div class="ha-dim"></div>
    <div class="ha-stage ha-setstage"><div class="ha-world ha-setworld"></div></div>
    <div class="ha-caps"></div>
    <div class="ha-top">
      <button class="glass-btn round ha-x" data-ha="close" aria-label="Schließen">${icon('x', 20)}</button>
      <div class="ha-date">${esc(H.title || date)}</div>
      <button class="glass-btn round ha-dice" data-ha="dice" aria-label="Zufälliges Set">${icon('dice', 22)}</button>
    </div>
    <div class="ha-caption"><b></b><span></span></div>
    <div class="ha-panel glass">
      <div class="ha-moods">${MOODS.map((m) => `<button class="ha-mood" data-ha="mood" data-m="${m.id}">${icon(m.ic, 18)}<span>${m.label}</span><small></small></button>`).join('')}</div>
      <button class="ha-any" data-ha="mood" data-m="any">${icon('shuffle', 16)}<span>Jede Stimmung</span><i class="ha-dot"></i></button>
      <div class="ha-count"><span class="ha-n"></span><span class="ha-dur"></span></div>
      <input class="ha-range" type="range" min="1" max="6" step="1" value="${H.count}" aria-label="Anzahl CDs">
    </div>
    <button class="ha-play glass-btn" data-ha="compose" aria-label="Set zusammenstellen">${icon('play', 30)}</button>
    <div class="ha-setbar">
      <button class="btn primary ha-setplay" data-ha="playset">${icon('play', 18)} <span>Set abspielen</span></button>
      <div class="ha-setinfo"></div>
    </div>
    <div class="ha-hint"></div>`;
}

// ---------- Bedienung ----------
function bind(el) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ha]');
    if (!b) return;
    e.preventDefault();
    const a = b.dataset.ha;
    if (a === 'close') close();
    else if (a === 'dice') compose({ random: true });
    else if (a === 'compose') compose();
    else if (a === 'mood') applyMood(b.dataset.m);
    else if (a === 'swap') swap(Number(b.dataset.k));
    else if (a === 'playset') playSet();
    else if (a === 'back') showRow();
  });
  el.querySelector('.ha-range').addEventListener('input', (e) => { H.count = Number(e.target.value); updateCount(); });
  // Erlaubnis für den Schwenk-Effekt: beim ersten Antippen (iOS fragt einmal)
  const ask = () => { if (motion.needsPermission()) motion.askPermission(); };
  el.addEventListener('touchend', ask, { passive: true });
  el.addEventListener('click', ask);

  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.ha-panel, .ha-top, .ha-play, .ha-setbar, .ha-caps button, input')) return;
    cancelAnimationFrame(H.raf);
    H.drag = { x: e.clientX, y: e.clientY, pos: H.pos, lastX: e.clientX, lastT: performance.now(), vel: 0, moved: false, item: e.target.closest('.cf-item') };
    try { el.setPointerCapture(e.pointerId); } catch {}
  });
  el.addEventListener('pointermove', (e) => {
    const d = H.drag;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 6 || Math.abs(e.clientY - d.y) > 6) d.moved = true;
    if (!d.moved || H.mode !== 'row') return;
    const spacing = H.s * 1.136 * 0.2;
    H.pos = clamp(d.pos - dx / spacing, -0.4, H.list.length - 0.6);
    const now = performance.now();
    const dt = Math.max(1, now - d.lastT);
    d.vel = d.vel * 0.6 + (-(e.clientX - d.lastX) / spacing / dt * 1000) * 0.4;
    d.lastX = e.clientX;
    d.lastT = now;
    queueLayout();
  });
  const end = () => {
    const d = H.drag;
    H.drag = null;
    if (!d || !H.open) return;
    if (H.mode === 'set') { if (!d.moved && !d.item) showRow(); return; }
    if (d.moved) { go(Math.round(H.pos + clamp(d.vel * 0.22, -10, 10))); return; }
    if (d.item) {
      const i = Number(d.item.dataset.i);
      if (i === Math.round(H.pos) && Math.abs(H.pos - i) < 0.05) H.ctx.openItem(H.list[i].id);
      else go(i);
      return;
    }
    // ins Leere getippt: Bedienelemente aus- bzw. einblenden (nur die CDs bleiben)
    H.calm = !H.calm;
    H.el.classList.toggle('calm', H.calm);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', () => { if (H.drag) H.drag.moved = true; end(); });
}

let moveRaf = 0;
function queueLayout() {
  if (moveRaf) return;
  moveRaf = requestAnimationFrame(() => { moveRaf = 0; layoutAll(); });
}

function go(i) {
  H.target = clamp(i, 0, H.list.length - 1);
  cancelAnimationFrame(H.raf);
  const step = () => {
    const diff = H.target - H.pos;
    if (Math.abs(diff) < 0.002) { H.pos = H.target; layoutAll(); return; }
    H.pos += diff * 0.14;
    layoutAll();
    H.raf = requestAnimationFrame(step);
  };
  H.raf = requestAnimationFrame(step);
}

// ---------- Stimmung ----------
async function applyMood(m, { quiet = false } = {}) {
  if (H.moodBusy) return;
  if (m !== 'any' && !H.moods) {
    H.moodBusy = true;
    hint('Stimmungen werden bestimmt …', true);
    try {
      H.moods = await H.ctx.moodsFor(H.all, (msg) => hint(msg, true));
    } catch (e) {
      toast(e.message || String(e), 'error');
    }
    H.moodBusy = false;
    hint('');
    if (!H.open) return;
    if (!H.moods) m = 'any';
  }
  H.mood = m;
  const keep = H.list[Math.round(H.pos)]?.id;
  H.list = m === 'any' ? H.all : H.all.filter((e) => H.moods?.[e.id] === m);
  if (!H.list.length) {
    if (!quiet) toast('Zu dieser Stimmung passt keine CD – es bleibt bei allen.');
    H.mood = 'any';
    H.list = H.all;
  }
  H.el.querySelectorAll('[data-ha="mood"]').forEach((b) => b.classList.toggle('on', b.dataset.m === H.mood));
  refreshCounts();
  buildRow(keep);
}

function refreshCounts() {
  if (!H.el) return;
  H.el.querySelectorAll('.ha-mood').forEach((b) => {
    const n = H.moods ? H.all.filter((e) => H.moods[e.id] === b.dataset.m).length : 0;
    b.querySelector('small').textContent = H.moods ? String(n) : '';
  });
  updateCount();
}

function durOf(e) { return H.ctx.duration(e) || AVG_MS; }
function fmtLong(ms) {
  const min = Math.round(ms / 60e3);
  if (min < 60) return `${min} Min.`;
  const h = Math.floor(min / 60), r = min % 60;
  return r >= 10 ? `${h} Std. ${r} Min.` : `${h} Std.`;
}
function updateCount() {
  if (!H.el) return;
  const n = Math.min(H.count, H.list.length || H.count);
  const known = H.list.map((e) => H.ctx.duration(e)).filter(Boolean);
  const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : AVG_MS;
  H.el.querySelector('.ha-n').textContent = `${n} ${n === 1 ? 'CD' : 'CDs'}`;
  H.el.querySelector('.ha-dur').textContent = `ca. ${fmtLong(n * avg).replace(/ \d+ Min\.$/, '')}`;
}

function hint(msg, spin = false) {
  const el = H.el?.querySelector('.ha-hint');
  if (!el) return;
  el.innerHTML = msg ? `${spin ? '<span class="spinner small"></span> ' : ''}${esc(msg)}` : '';
  el.classList.toggle('on', !!msg);
}

// ---------- Die Reihe ----------
function buildRow(keepId) {
  const box = H.el.querySelector('.ha-items');
  box.innerHTML = H.list.map((e, i) => `<div class="cf-item ha-item" data-i="${i}" style="display:none"></div>`).join('');
  H.els = [...box.children];
  const i = H.list.findIndex((e) => e.id === keepId);
  H.pos = H.target = i >= 0 ? i : Math.min(H.list.length - 1, Math.floor(H.list.length / 2));
  layoutAll();
}

function caseFor(e, seed) {
  return jewel.caseHtml({
    seed,
    img: e.big || e.cover,
    small: e.cover,
    name: e.title,
    spine: `${e.artist} · ${e.title}`,
    backHtml: '',
    buttonsHtml: '',
  });
}

function build(el, e, seed) {
  if (el.dataset.built) return;
  el.innerHTML = caseFor(e, seed);
  el.dataset.built = '1';
  const rgid = e.rgid;
  if (!rgid) return;
  const known = jewel.scanCached(rgid);
  if (known !== undefined) { if (known) jewel.applyScan(el.firstElementChild, known); return; }
  jewel.findScan(rgid).then((sc) => { if (sc && el.dataset.built && el.isConnected) jewel.applyScan(el.firstElementChild, sc); }).catch(() => {});
}

function sizeStage() {
  const W = window.innerWidth, Hh = window.innerHeight;
  const land = W > Hh;
  const s = Math.round(land ? Math.min(Hh * 0.47, W * 0.26, 240) : Math.min(W * 0.4, Hh * 0.24, 220));
  if (s !== H.s || !H.el.style.getPropertyValue('--s')) {
    H.s = s;
    H.el.style.setProperty('--s', `${s}px`);
  }
  return { W, Hh, land };
}

function layoutAll() {
  if (!H.el) return;
  const { W } = sizeStage();
  if (H.mode === 'set') { layoutSet(W); return; }
  layoutRow(W);
}

function layoutRow(W) {
  const s = H.s, w = s * 1.136;
  const world = H.el.querySelector('.ha-world');
  world.style.transform = `rotateX(${(H.tx * 0.25).toFixed(2)}deg)`;
  const cur = clamp(Math.round(H.pos), 0, H.list.length - 1);
  H.els.forEach((el, i) => {
    const d = i - H.pos;
    const ad = Math.abs(d);
    if (ad > WIN + 0.5) {
      if (el.style.display !== 'none') el.style.display = 'none';
      if (ad > WIN * 2 && el.dataset.built) { el.innerHTML = ''; delete el.dataset.built; }
      return;
    }
    build(el, H.list[i], i + 1);
    const e = Math.sin(Math.min(1, ad) * Math.PI / 2);
    const sg = Math.sign(d);
    const x = sg * (e * 0.42 + ad * 0.2) * w;
    if (Math.abs(x) - w * 0.6 > W / 2 + 40) { if (el.style.display !== 'none') el.style.display = 'none'; return; }
    if (el.style.display === 'none') el.style.display = '';
    const z = -e * 0.5 * s;
    const ry = -sg * e * 66 + H.ty;
    const tf = `translate3d(${x.toFixed(1)}px,0,${z.toFixed(1)}px) rotateY(${ry.toFixed(2)}deg)`;
    if (el._tf !== tf) { el._tf = tf; el.style.transform = tf; }
    const zi = String(1000 - Math.round(ad * 20));
    if (el._zi !== zi) { el._zi = zi; el.style.zIndex = zi; }
    jewel.light(el, -ry / 68, H.tx * 0.5);
  });
  if (H.shown !== cur || H.shownMood !== H.mood) {
    H.shown = cur;
    H.shownMood = H.mood;
    const e = H.list[cur];
    const cap = H.el.querySelector('.ha-caption');
    cap.querySelector('b').textContent = e?.artist || '';
    cap.querySelector('span').textContent = e ? [e.title, e.year].filter(Boolean).join(' · ') : '';
  }
}

// ---------- Das Set ----------
function pickSet(pool, n, avoid = []) {
  const out = [];
  const rest = pool.filter((e) => !avoid.includes(e.id));
  while (out.length < n && rest.length) out.push(rest.splice(Math.floor(Math.random() * rest.length), 1)[0]);
  return out;
}

function compose({ random = false } = {}) {
  const pool = random ? H.all : H.list;
  if (!pool.length) return;
  H.set = pickSet(pool, Math.min(H.count, pool.length));
  showSet();
  H.set.forEach((e) => H.ctx.loadDuration?.(e).then(() => { if (H.mode === 'set') setInfo(); }).catch(() => {}));
}

function showSet() {
  H.mode = 'set';
  H.el.classList.add('set-mode');
  const world = H.el.querySelector('.ha-setworld');
  world.innerHTML = H.set.map((e, k) => `<div class="cf-item ha-sitem" data-i="${k}"></div>`).join('');
  H.setEls = [...world.children];
  H.setEls.forEach((el, k) => build(el, H.set[k], 50 + k));
  H.el.querySelector('.ha-caps').innerHTML = H.set.map((e, k) => `<div class="ha-cap" data-k="${k}">
      <b>${esc(e.artist)}</b><span>${esc(e.title)}</span>
      <button class="ha-swap" data-ha="swap" data-k="${k}">${icon('refresh', 14)} Tauschen</button></div>`).join('');
  setInfo();
  H.flyT = performance.now();
  flyIn();
}

function flyIn() {
  const t0 = H.flyT;
  const stepFly = (now) => {
    if (H.mode !== 'set' || H.flyT !== t0 || !H.el) return;
    layoutAll();
    if (now - t0 < 1200) requestAnimationFrame(stepFly);
  };
  requestAnimationFrame(stepFly);
}

function layoutSet(W) {
  const n = H.set.length;
  if (!n) return;
  const Hh = window.innerHeight;
  const land = W > Hh;
  // Größe so, dass alle CDs nebeneinander passen
  const sz = Math.round(Math.min(land ? Hh * 0.4 : Hh * 0.24, (W * (land ? 0.82 : 0.96)) / n / 1.136 / (land ? 1.16 : 1.08), 250));
  const world = H.el.querySelector('.ha-setworld');
  world.style.setProperty('--s', `${sz}px`);
  world.style.transform = `rotateX(${(H.tx * 0.3).toFixed(2)}deg)`;
  const gap = sz * 1.136 * (land ? 1.16 : 1.08);
  const now = performance.now();
  const caps = H.el.querySelectorAll('.ha-cap');
  const top = world.getBoundingClientRect().top;
  H.setEls.forEach((el, k) => {
    const x = (k - (n - 1) / 2) * gap;
    const p = clamp((now - H.flyT - k * 90) / 700, 0, 1);
    const ease = 1 - Math.pow(1 - p, 3);
    const inward = n > 1 ? -((k - (n - 1) / 2) / ((n - 1) / 2 || 1)) * 7 : 0;
    const ry = inward + H.ty * 1.2 + (1 - ease) * 70;
    const z = -(1 - ease) * 700;
    const y = (1 - ease) * 30;
    el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,${z.toFixed(1)}px) rotateY(${ry.toFixed(2)}deg)`;
    el.style.visibility = p > 0 ? '' : 'hidden';
    jewel.light(el, -ry / 68, H.tx * 0.5);
    const cap = caps[k];
    if (cap) {
      cap.style.left = `${(W / 2 + x).toFixed(1)}px`;
      cap.style.top = `${(top + sz / 2 + 14).toFixed(1)}px`;
      cap.style.width = `${Math.max(110, gap - 14).toFixed(0)}px`;
      cap.style.opacity = String(ease);
    }
  });
}

function setInfo() {
  const total = H.set.reduce((sum, e) => sum + durOf(e), 0);
  const exact = H.set.every((e) => H.ctx.duration(e));
  const el = H.el?.querySelector('.ha-setinfo');
  if (el) el.textContent = `${H.set.length} ${H.set.length === 1 ? 'CD' : 'CDs'} · ${exact ? '' : 'ca. '}${fmtLong(total)}`;
  const lbl = H.el?.querySelector('.ha-setplay span');
  if (lbl) lbl.textContent = H.ctx.spotifyOn() ? 'Set abspielen' : 'In Spotify öffnen';
}

function swap(k) {
  const pool = H.list.length > H.set.length ? H.list : H.all;
  const [next] = pickSet(pool, 1, H.set.map((e) => e.id));
  if (!next) { toast('Keine weitere CD zum Tauschen.'); return; }
  H.set[k] = next;
  const el = H.setEls[k];
  delete el.dataset.built;
  build(el, next, 60 + Math.floor(Math.random() * 50));
  const cap = H.el.querySelectorAll('.ha-cap')[k];
  cap.querySelector('b').textContent = next.artist;
  cap.querySelector('span').textContent = next.title;
  // nur diese CD dreht sich einmal herum
  el.animate([{ filter: 'brightness(1.6)' }, { filter: 'none' }], { duration: 500 });
  setInfo();
  H.ctx.loadDuration?.(next).then(() => { if (H.mode === 'set') setInfo(); }).catch(() => {});
}

function showRow() {
  H.mode = 'row';
  H.el.classList.remove('set-mode');
  H.el.querySelector('.ha-setworld').innerHTML = '';
  H.el.querySelector('.ha-caps').innerHTML = '';
  H.setEls = [];
  layoutAll();
}

async function playSet() {
  if (!H.set.length) return;
  const btn = H.el.querySelector('.ha-setplay');
  btn.disabled = true;
  try { await H.ctx.playSet(H.set); } finally { btn.disabled = false; }
}
