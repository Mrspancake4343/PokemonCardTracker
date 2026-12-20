import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// Publishable key is safe to expose: Row Level Security protects the data.
const sb = createClient('https://qsivmqomiyuyesgtnank.supabase.co', 'sb_publishable_R-MaDTEEbca5QCAztJoDNQ_-8Dwih93');
const API = 'https://api.tcgdex.net/v2/en';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const TYPE_COLORS = { Grass: '#5fe36b', Fire: '#ff6b3d', Water: '#3db8ff', Lightning: '#ffe14d', Psychic: '#c77dff', Fighting: '#e0894a', Darkness: '#8a8fb5', Metal: '#b8c4d6', Fairy: '#ff8fd8', Dragon: '#d4a84a', Colorless: '#e8e8e8', Trainer: '#7de3c8', Energy: '#ffd27d' };
const badge = (t, short) => { const c = TYPE_COLORS[t] || '#ccc'; return `<span class="type" style="background:${c};box-shadow:0 0 8px ${c}">${esc(short ? t[0] : t)}</span>`; };
const img = (base, q = 'low') => !base ? '' : base.includes('scrydex.com') ? `${base}/${q === 'low' ? 'small' : 'medium'}` : base.includes('pokemontcg.io') ? `${base}${q === 'low' ? '' : '_hires'}.png` : `${base}/${q}.webp`;

let rows = [], typeFilter = '', current = null, toastT;
function toast(m, err) { const t = $('#toast'); t.textContent = m; t.classList.toggle('err', !!err); t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); }

/* ---------- AUTH ---------- */
sb.auth.onAuthStateChange((_e, session) => setTimeout(() => session ? enterApp() : showLogin(), 0));
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
let entered = false;
function enterApp() {
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  if (!entered) { entered = true; loadCollection(); }
}
$('#loginForm').onsubmit = async e => {
  e.preventDefault(); $('#loginMsg').textContent = 'Authenticating…';
  const { error } = await sb.auth.signInWithPassword({ email: $('#email').value.trim(), password: $('#password').value });
  $('#loginMsg').textContent = error ? error.message : '';
};
$('#signupBtn').onclick = async () => {
  const email = $('#email').value.trim(), password = $('#password').value;
  if (!email || password.length < 6) return $('#loginMsg').textContent = 'Enter email and a 6+ character password';
  const { data, error } = await sb.auth.signUp({ email, password });
  $('#loginMsg').textContent = error ? error.message : data.session ? '' : 'Check your email to confirm, then sign in.';
};
$('#logoutBtn').onclick = async () => { await sb.auth.signOut(); localStorage.removeItem('hd_cards'); rows = []; entered = false; render(); };

/* ---------- COLLECTION ---------- */
const saveLocal = () => localStorage.setItem('hd_cards', JSON.stringify(rows));
async function loadCollection() {
  try { rows = JSON.parse(localStorage.getItem('hd_cards')) || []; } catch { rows = []; }
  render();
  const { data, error } = await sb.from('cards').select('*').order('created_at', { ascending: false });
  if (error) return /fetch|network/i.test(error.message) ? toast('Offline: showing saved copy', true) : dbErr(error);
  rows = data; saveLocal(); render();
}

const cardCache = new Map();
function getCard(id) {
  if (!cardCache.has(id)) cardCache.set(id, fetch(`${API}/cards/${encodeURIComponent(id)}`).then(r => { if (!r.ok) throw new Error('Card not found'); return r.json(); }).catch(e => { cardCache.delete(id); throw e; }));
  return cardCache.get(id);
}
const summarize = c => ({ name: c.name, image: c.image || '', set: c.set?.name || '', setId: c.set?.id || '', localId: c.localId, total: c.set?.cardCount?.official || '', rarity: c.rarity || '', types: c.types || [], hp: c.hp || 0, category: c.category || '' });

function dbErr(error) {
  const m = /schema cache|does not exist|PGRST205/i.test(error.message + error.code) ? 'Database not set up yet: run schema.sql in Supabase'
    : /permission denied|42501/i.test(error.message + error.code) ? 'Database permissions missing: run the GRANT line from schema.sql'
    : /JWT|auth/i.test(error.message) ? 'Session expired, please sign in again' : error.message;
  toast(m, true); return false;
}
// returns true on success
async function addCard(id, n = 1) {
  const ex = rows.find(r => r.card_id === id);
  if (ex) { if (!await setQty(ex, ex.qty + n)) return false; toast(`+${n} ${ex.data.name} (×${ex.qty})`); return true; }
  let c; try { c = await getCard(id); } catch { toast('Could not load card data', true); return false; }
  const { data, error } = await sb.from('cards').insert({ card_id: id, qty: n, data: summarize(c) }).select().single();
  if (error) return dbErr(error);
  rows.unshift(data); saveLocal(); render(); toast(`Added ${c.name}${n > 1 ? ' ×' + n : ''}`); return true;
}
async function setQty(r, q) {
  if (q <= 0) {
    const { error } = await sb.from('cards').delete().eq('id', r.id);
    if (error) return dbErr(error);
    rows = rows.filter(x => x !== r);
  } else {
    const { error } = await sb.from('cards').update({ qty: q }).eq('id', r.id);
    if (error) return dbErr(error);
    r.qty = q;
  }
  saveLocal(); render(); return true;
}

function render() {
  const q = norm($('#search').value), sort = $('#sort').value;
  const keyOf = r => r.data.category && r.data.category !== 'Pokemon' ? [r.data.category] : (r.data.types || []);
  let list = rows.filter(r => (!typeFilter || keyOf(r).includes(typeFilter)) && (!q || norm(`${r.data.name} ${r.data.set}`).includes(q)));
  const cmp = { name: (a, b) => a.data.name.localeCompare(b.data.name), set: (a, b) => (a.data.setId + a.data.localId).localeCompare(b.data.setId + b.data.localId, undefined, { numeric: true }), hp: (a, b) => (b.data.hp || 0) - (a.data.hp || 0) }[sort];
  if (cmp) list = [...list].sort(cmp);

  $('#statTotal').textContent = rows.reduce((s, r) => s + r.qty, 0);
  $('#statUnique').textContent = rows.length;
  $('#statSets').textContent = new Set(rows.map(r => r.data.setId)).size;

  const keys = [...new Set(rows.flatMap(keyOf))].sort();
  $('#typeChips').innerHTML = keys.length ? [`<span class="chip ${typeFilter ? '' : 'on'}" data-t="">All</span>`, ...keys.map(k => `<span class="chip ${k === typeFilter ? 'on' : ''}" data-t="${esc(k)}">${esc(k)}</span>`)].join('') : '';
  $('#grid').innerHTML = list.map((r, i) => cardHTML(r.data, r.card_id, r.qty, i)).join('');
  $('#empty').classList.toggle('hidden', rows.length > 0);
}
function cardHTML(d, id, qty = 1, i = 0, cap = '') {
  return `<div class="holo-card" data-id="${esc(id)}" style="animation-delay:${Math.min(i, 20) * 30}ms">` +
    (d.image ? `<img loading="lazy" src="${esc(img(d.image))}" alt="${esc(d.name)}">` : `<div class="noimg">${esc(d.name)}</div>`) +
    (qty > 1 ? `<span class="qty">×${qty}</span>` : '') + (cap ? `<span class="cap">${esc(cap)}</span>` : '') + `</div>`;
}
$('#search').oninput = render; $('#sort').onchange = render;
$('#typeChips').onclick = e => { const c = e.target.closest('.chip'); if (c) { typeFilter = c.dataset.t; render(); } };
$('#grid').onclick = e => { const el = e.target.closest('.holo-card'); if (el) openDetail(rows.find(r => r.card_id === el.dataset.id), el); };

/* holo tilt */
function tilt(el, e) {
  const b = el.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
  el.style.setProperty('--hx', x * 100 + '%'); el.style.setProperty('--hy', y * 100 + '%');
  el.style.transform = `perspective(700px) rotateY(${(x - .5) * 26}deg) rotateX(${(.5 - y) * 26}deg)`;
}
document.addEventListener('pointermove', e => { const el = e.target.closest?.('.holo-card'); if (el) tilt(el, e); });
document.addEventListener('pointerout', e => { const el = e.target.closest?.('.holo-card'); if (el && !el.contains(e.relatedTarget)) el.style.transform = ''; });
['pointercancel', 'pointerup'].forEach(t => document.addEventListener(t, e => { const el = e.target.closest?.('.holo-card'); if (el && !el.classList.contains('big')) el.style.transform = ''; }));

/* ---------- DETAIL ---------- */
async function openDetail(r, fromEl) {
  if (!r) return;
  current = r;
  const ov = $('#detail'), dc = $('#detailCard');
  ov.classList.remove('hidden'); ov.scrollTop = 0;
  const tk = r.data.category && r.data.category !== 'Pokemon' ? r.data.category : r.data.types?.[0];
  ov.style.setProperty('--tc', TYPE_COLORS[tk] || '#ff3b3b');
  dc.innerHTML = r.data.image ? `<img src="${esc(img(r.data.image))}" alt="">` : `<div class="noimg">${esc(r.data.name)}</div>`;
  if (r.data.image) { const hi = new Image(); hi.onload = () => { const i = dc.querySelector('img'); if (i && current === r) i.src = hi.src; }; hi.src = img(r.data.image, 'high'); }
  $('#detailStats').innerHTML = statsHTML(r);
  if (fromEl) {
    const f = fromEl.getBoundingClientRect(), t = dc.getBoundingClientRect();
    const dx = f.left + f.width / 2 - (t.left + t.width / 2), dy = f.top + f.height / 2 - (t.top + t.height / 2);
    dc.animate([{ transform: `translate(${dx}px,${dy}px) scale(${f.width / t.width}) rotateY(0)` }, { transform: 'translate(0,0) scale(1.06) rotateY(340deg)', offset: .75 }, { transform: 'none' }], { duration: 850, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  try { const c = r.data.src === 'sheet' ? sheetCard(r.data) : await getCard(r.card_id); if (current === r) { $('#detailStats').innerHTML = statsHTML(r, c); fillBars(); } } catch { }
}
function fillBars() { setTimeout(() => document.querySelectorAll('#detailStats .bar i').forEach(i => i.style.width = i.dataset.w + '%'), 450); }
const row = (k, v) => v ? `<div class="row"><span>${esc(k)}</span><b>${v}</b></div>` : '';
function statsHTML(r, c) {
  const d = r.data; let i = 0; const I = () => `style="--i:${i++}"`;
  const total = c?.set?.cardCount?.official || d.total;
  let h = `<div ${I()}><div class="d-name">${esc(d.name)}</div><div class="d-sub">${esc([c?.set?.name || d.set, d.localId && `#${d.localId}${total ? '/' + total : ''}`, c?.rarity || d.rarity].filter(Boolean).join(' · '))}</div></div>`;
  if (c) {
    const types = (c.types || []).map(t => badge(t)).join(' ');
    if (c.hp) h += `<div class="panel" ${I()}><h3><span class="hp">HP ${esc(c.hp)}</span>${types}</h3><div class="bar"><i data-w="${Math.min(c.hp / 340, 1) * 100}"></i></div>${row('Stage', esc(c.stage))}${row('Evolves from', esc(c.evolveFrom))}</div>`;
    if (c.abilities?.length) h += `<div class="panel" ${I()}><h3>Abilities</h3>${c.abilities.map(a => `<div class="atk"><div class="atk-h">${esc(a.name)} <small style="color:var(--pink)">${esc(a.type)}</small></div><p>${esc(a.effect)}</p></div>`).join('')}</div>`;
    if (c.attacks?.length) h += `<div class="panel" ${I()}><h3>Attacks</h3>${c.attacks.map(a => `<div class="atk"><div class="atk-h">${(a.cost || []).map(t => badge(t, 1)).join('')} ${esc(a.name)}<span class="dmg">${esc(a.damage ?? '')}</span></div>${a.effect ? `<p>${esc(a.effect)}</p>` : ''}</div>`).join('')}</div>`;
    if (c.effect) h += `<div class="panel" ${I()}><h3>Effect</h3><p style="margin:0">${esc(c.effect)}</p></div>`;
    const wr = a => (a || []).map(w => `${badge(w.type)} ${esc(w.value || '')}`).join(' ');
    h += `<div class="panel" ${I()}><h3>Data</h3>${row('Category', esc(c.category))}${row('Weakness', wr(c.weaknesses))}${row('Resistance', wr(c.resistances))}${row('Retreat', c.retreat ? '◆'.repeat(c.retreat) : '')}${row('Illustrator', esc(c.illustrator))}${row('Regulation', esc(c.reg))}${row('Standard legal', esc(c.legal))}${row('Notes', esc(c.notes))}</div>`;
    if (c.description) h += `<div class="panel" ${I()}><h3>Dex entry</h3><p style="margin:0;font-style:italic">${esc(c.description)}</p></div>`;
  } else h += `<div class="panel" ${I()}><h3>Loading data…</h3></div>`;
  h += `<div class="panel" ${I()}><h3>In collection</h3><div class="qty-ctl"><button class="icon-btn" data-q="-1">−</button><b id="dQty">${r.qty}</b><button class="icon-btn" data-q="1">+</button></div><button class="btn danger" data-remove>Remove from collection</button></div>`;
  return h;
}
$('#detailStats').onclick = async e => {
  const r = current; if (!r) return;
  if (e.target.dataset.q) {
    const q = r.qty + +e.target.dataset.q;
    if (q <= 0 && !confirm(`Remove ${r.data.name}?`)) return;
    await setQty(r, q); if (q <= 0) closeAll(); else $('#dQty').textContent = r.qty;
  } else if (e.target.closest('[data-remove]') && confirm(`Remove ${r.data.name}?`)) { await setQty(r, 0); closeAll(); }
};

/* ---------- OVERLAYS ---------- */
function closeAll() { document.querySelectorAll('.overlay').forEach(o => o.classList.add('hidden')); stopCam(); current = null; }
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { const o = b.closest('.overlay'); o.classList.add('hidden'); if (o.id === 'scanner') stopCam(); if (o.id === 'detail') current = null; });
document.querySelector('.tabbar').onclick = e => {
  const a = e.target.closest('button')?.dataset.act;
  if (a === 'scanCard') openScanner('card'); else if (a === 'scanPile') openScanner('multi'); else if (a === 'scanList') openScanner('list'); else if (a === 'add') openAdder();
};

/* ---------- CARD INDEX (names -> printings) ---------- */
let byName = null, names = null;
async function loadIndex() {
  if (byName) return;
  const url = `${API}/cards`;
  let cache = null, res = null;
  try { cache = await caches.open('tcg-index'); res = await cache.match(url); } catch { }
  if (!res || Date.now() - (+localStorage.getItem('hd_idx_t') || 0) > 7 * 864e5) {
    try {
      const r = await fetch(url);
      if (r.ok) { try { await cache?.put(url, r.clone()); localStorage.setItem('hd_idx_t', Date.now()); } catch { } res = r; }
    } catch { }
  }
  if (!res) throw new Error('Card database unavailable');
  byName = new Map();
  for (const b of await res.json()) { const k = norm(b.name); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(b); }
  names = [...byName.keys()].sort((a, b) => b.length - a.length);
  buckets = new Map();
  for (const n of names) if (n.length >= 5) { if (!buckets.has(n[0])) buckets.set(n[0], []); buckets.get(n[0]).push(n); }
}
let buckets = null;
function lev(a, b) {
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
  return p[b.length];
}
// short names (Hop, May, Red...) and common words only count if they are the whole line
const RISKY = new Set(['potion', 'switch', 'sleep', 'energy', 'basic']);
function fuzzy(win, min = .8) {
  if (win.length < 5) return null;
  let best = null, bs = 0;
  for (const n of buckets.get(win[0]) || []) {
    if (Math.abs(win.length - n.length) > n.length * .25) continue;
    const s = 1 - lev(n, win) / Math.max(n.length, win.length);
    if (s > bs) { bs = s; best = n; }
  }
  return bs >= min ? best : null;
}
// every card name in a line, left to right; exact (longest first) beats fuzzy
function matchAll(line, min = .8) {
  const L = norm(line), w = L.split(' ').filter(Boolean), out = [];
  const ok = s => byName.has(s) && (s === L || (s.length >= 4 && !RISKY.has(s)));
  for (let i = 0; i < w.length;) {
    let hit = null, k;
    for (k = Math.min(4, w.length - i); k >= 1; k--) { const s = w.slice(i, i + k).join(' '); if (ok(s)) { hit = s; break; } }
    if (!hit) for (k = Math.min(3, w.length - i); k >= 1; k--) { hit = fuzzy(w.slice(i, i + k).join(' '), min); if (hit && RISKY.has(hit)) hit = null; if (hit) break; }
    if (hit) { out.push(hit); i += k; } else i++;
  }
  return out;
}
const matchName = line => matchAll(line)[0] || null;
const NUM = /(\d{1,3})\s*\/\s*(\d{1,3})/;
async function resolve(name, num, total) {
  let cands = byName.get(name) || [];
  if (num) {
    const hit = cands.filter(b => parseInt(b.localId, 10) === num);
    if (hit.length > 1 && total) {
      const det = await Promise.all(hit.slice(0, 8).map(b => getCard(b.id).catch(() => null)));
      const exact = hit.filter((b, i) => det[i]?.set?.cardCount?.official === total);
      if (exact.length) return { best: exact[0], cands, exact: exact.length === 1 };
    }
    if (hit.length) return { best: hit[0], cands, exact: hit.length === 1 };
  }
  return { best: cands[cands.length - 1], cands, exact: cands.length === 1 };
}

/* ---------- SCANNER ---------- */
let stream = null, mode = 'card', worker = null;
const video = $('#video'), status = m => $('#scanStatus').textContent = m;
async function openScanner(m) {
  mode = m; $('#scanner').classList.remove('hidden'); $('#scanResults').innerHTML = '';
  $('#scanTitle').textContent = { card: 'Scan a card', multi: 'Scan a pile', list: 'Scan a list' }[m];
  $('#frame').classList.toggle('list', m !== 'card');
  status({ card: 'Fit the card inside the frame, then Capture', multi: 'Lay cards flat in a grid with names visible. Photo gives the sharpest result.', list: 'Point at the list, then Capture' }[m]);
  loadIndex().catch(() => status('Card database offline'));
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
    video.srcObject = stream; await video.play();
  } catch { status('Camera unavailable — use Photo instead'); }
}
function stopCam() { stream?.getTracks().forEach(t => t.stop()); stream = null; }

function toCanvas(src, sx, sy, sw, sh, scale) {
  const c = document.createElement('canvas'); c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  c.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height); // Tesseract does its own binarization
  return c;
}
// returns { text, lines: [{ text, h, conf }] }
async function ocrFull(canvas, psm = '3') {
  if (!window.Tesseract) throw new Error('Scanner engine still loading, try again in a moment');
  if (!worker) { status('Loading scanner engine (first time only)…'); worker = await Tesseract.createWorker('eng'); }
  await worker.setParameters({ tessedit_pageseg_mode: psm }); // 11 = sparse text, best for many cards
  const d = (await worker.recognize(canvas)).data;
  const lines = (d.lines || []).map(l => ({ text: l.text, h: l.bbox ? l.bbox.y1 - l.bbox.y0 : 0, conf: l.confidence ?? 100 }));
  return { text: d.text || '', lines: lines.length ? lines : (d.text || '').split('\n').map(t => ({ text: t, h: 0, conf: 100 })) };
}
const ocr = async (c, psm) => (await ocrFull(c, psm)).text;

$('#captureBtn').onclick = async () => {
  if (!stream || !video.videoWidth) return status('No camera — use Photo');
  const vw = video.videoWidth, vh = video.videoHeight;
  if (mode !== 'card') return runScan(video, 0, 0, vw, vh, true);
  // map the on-screen frame to video pixels (object-fit: cover)
  const v = video.getBoundingClientRect(), f = $('#frame').getBoundingClientRect();
  const s = Math.max(v.width / vw, v.height / vh), ox = (vw * s - v.width) / 2, oy = (vh * s - v.height) / 2;
  runScan(video, (f.left - v.left + ox) / s, (f.top - v.top + oy) / s, f.width / s, f.height / s, false);
};
$('#photoInput').onchange = e => {
  const file = e.target.files[0]; if (!file) return;
  const im = new Image(); im.onload = () => { runScan(im, 0, 0, im.naturalWidth, im.naturalHeight, true); URL.revokeObjectURL(im.src); };
  im.src = URL.createObjectURL(file); e.target.value = '';
};

let busy = false;
async function runScan(src, x, y, w, h, whole) {
  if (busy) return; busy = true; $('#scanResults').innerHTML = '';
  try {
    if (mode !== 'card') await loadIndex();
    const items = []; let raw = '';
    if (mode === 'card') {
      let top = [], bot = '', full = [];
      if (!whole) {
        const sc = Math.min(3, 1400 / w);
        status('Reading name…');
        const t = await ocrFull(toCanvas(src, x, y, w, h * .2, sc));
        top = [...t.lines].sort((a, b) => b.h - a.h).map(l => l.text); // biggest text first = the name
        status('Reading number…'); bot = await ocr(toCanvas(src, x, y + h * .82, w, h * .18, sc));
      }
      let m = bot.match(NUM);
      const num = () => m ? +m[1] : 0;
      // 1) match against HIS collection first (small list = far more accurate)
      let ms = rows.length ? matchCollection(top, num()) : [];
      if (!ms.length || (ms[0].best < .75 && !ms[0].numHit)) {
        status('Reading whole card…');
        full = (await ocr(toCanvas(src, x, y, w, h, Math.min(2, 1800 / Math.max(w, h))))).split('\n');
        m ||= full.join('\n').match(NUM);
        if (rows.length) ms = matchCollection([...top, ...full], num());
      }
      // 2) fallback: every card in existence
      const searchAll = async () => {
        status('Searching all cards…');
        try { await loadIndex(); } catch { return status('Card database offline. Use Search instead.'); }
        const name = [...top, ...full].map(matchName).find(Boolean);
        if (!name) return status('No card recognized. Try brighter light, fill the frame, or use Search.');
        const it = { name, num: num(), total: m ? +m[2] : 0, qty: 1 };
        Object.assign(it, await resolve(it.name, it.num, it.total));
        status('Closest card overall:'); if (it.best) renderResults([it]);
      };
      if (ms.length) renderMatches(ms, searchAll); else await searchAll();
      return;
    } else if (mode === 'multi') {
      status('Reading all cards… this can take 10–30 seconds');
      const r = await ocrFull(toCanvas(src, x, y, w, h, Math.min(2, 3200 / Math.max(w, h))), '11');
      raw = r.text;
      status('Matching cards…');
      // card names are the big bold text: keep only tall, confident, short lines
      const hs = r.lines.map(l => l.h).filter(Boolean).sort((a, b) => a - b);
      const minH = hs.length ? hs[Math.floor(hs.length * .9)] * .55 : 0;
      const counts = new Map();
      for (const l of r.lines) {
        if (l.conf < 55 || l.h < minH || norm(l.text).split(' ').length > 6) continue;
        const name = matchAll(l.text, .85)[0];
        if (name) counts.set(name, (counts.get(name) || 0) + 1);
      }
      for (const [name, qty] of counts) items.push({ name, num: 0, total: 0, qty });
    } else {
      const c = toCanvas(src, x, y, w, h, Math.min(2.5, 2400 / Math.max(w, h)));
      const seen = new Map();
      for (const psm of ['3', '6', '11']) { // retry other layouts if nothing matched
        status(psm === '3' ? 'Reading list…' : 'Trying another way to read it…');
        const text = await ocr(c, psm); raw = text;
        for (const line of text.split('\n')) {
          const name = matchAll(line, .75)[0]; if (!name) continue;
          const m = line.match(NUM), qm = line.replace(NUM, '').match(/(?:^|\s)(\d{1,2})\s*[x×]\b|\b[x×]\s*(\d{1,2})\b|^\s*(\d{1,2})\s+\D/i);
          const qty = qm ? +(qm[1] || qm[2] || qm[3]) : 1, num = m ? +m[1] : 0, key = name + '|' + num;
          if (seen.has(key)) seen.get(key).qty += qty; else { const it = { name, num, total: m ? +m[2] : 0, qty }; seen.set(key, it); items.push(it); }
        }
        if (items.length) break;
      }
    }
    if (!items.length) {
      status('No cards recognized. Try brighter light, get closer, or use Photo.');
      $('#scanResults').innerHTML = raw.trim() ? `<details class="panel"><summary class="msg">What the scanner read</summary><pre style="white-space:pre-wrap;font-size:.8rem;color:var(--dim)">${esc(raw.slice(0, 2000))}</pre></details>` : '';
      return;
    }
    status(`Found ${items.length} card${items.length > 1 ? 's' : ''}. Check them, then add.`);
    for (const it of items) Object.assign(it, await resolve(it.name, it.num, it.total));
    renderResults(items.filter(it => it.best));
  } catch (e) { status('Scan failed: ' + e.message); }
  finally { busy = false; }
}
function renderResults(items) {
  const box = $('#scanResults');
  const draw = () => {
    box.innerHTML = (items.length > 1 ? `<button class="btn primary" data-all>Add all (${items.length})</button>` : '') + items.map((it, i) => `
      <div class="res ${it.added ? 'added' : ''}" data-i="${i}">
        ${it.best.image ? `<img src="${esc(img(it.best.image))}" alt="" data-pick>` : '<span></span>'}
        <div><div class="nm">${esc(it.best.name)}${it.qty > 1 ? ` ×${it.qty}` : ''}</div><div class="st">${esc(it.best.id)}${it.exact ? ' ✓' : ` · ${it.cands.length} printings`}</div></div>
        <div class="btns">${it.cands.length > 1 && !it.added ? '<button class="btn ghost" data-pick>Change</button>' : ''}<button class="btn primary" data-add ${it.added ? 'disabled' : ''}>${it.added ? 'Added ✓' : 'Add'}</button>${it.added ? '' : '<button class="icon-btn" data-skip title="Not this card">✕</button>'}</div>
      </div>`).join('');
  };
  draw();
  let adding = false;
  box.onclick = async e => {
    if (adding) return;
    if (e.target.closest('[data-all]')) {
      adding = true;
      for (const it of items) if (!it.added) { if (!await addCard(it.best.id, it.qty)) break; it.added = true; }
      adding = false; return draw();
    }
    const el = e.target.closest('.res'); if (!el) return;
    const it = items[el.dataset.i];
    if (e.target.closest('[data-skip]')) { items.splice(el.dataset.i, 1); draw(); }
    else if (e.target.closest('[data-add]') && !it.added) { adding = true; it.added = await addCard(it.best.id, it.qty); adding = false; draw(); }
    else if (e.target.closest('[data-pick]') && it.cands.length > 1) pick(it.best.name, it.cands, b => { it.best = b; it.exact = true; draw(); });
  };
}

/* ---------- COLLECTION MATCHING (card scan) ---------- */
function matchCollection(lines, num) {
  const out = [], L = lines.map(l => norm(l).split(' ').filter(Boolean)).filter(w => w.length);
  for (const r of rows) {
    const n = norm(r.data.name).replace(/ (ex|v|vmax|vstar|gx)$/, ''); if (!n) continue;
    const k = n.split(' ').length; let best = 0;
    for (const w of L) for (let i = 0; i + k <= w.length && best < 1; i++) {
      const win = w.slice(i, i + k).join(' ');
      if (Math.abs(win.length - n.length) > Math.max(2, n.length * .4)) continue;
      best = Math.max(best, 1 - lev(n, win) / Math.max(n.length, win.length));
    }
    if (n.length <= 4 && best < .99) best = 0; // short names must be exact
    const numHit = !!num && parseInt(r.data.localId, 10) === num;
    if (best >= .6 || numHit) out.push({ r, best, numHit, score: best + (numHit ? .6 : 0) });
  }
  out.sort((a, b) => b.score - a.score);
  if (out[0]?.best >= .75) return out.filter(m => m.best >= .5).slice(0, 3); // clear match: drop number-only noise
  return out.slice(0, 3);
}
function renderMatches(ms, searchAll) {
  const sure = ms[0].best > .85 || (ms[0].numHit && ms[0].best > .6);
  status(sure ? 'Found it in your collection' : 'Best guesses from your collection:');
  const box = $('#scanResults');
  box.innerHTML = ms.map((m, i) => `
    <div class="res" data-i="${i}">
      ${m.r.data.image ? `<img src="${esc(img(m.r.data.image))}" alt="" data-open>` : '<span></span>'}
      <div><div class="nm">${esc(m.r.data.name)}</div><div class="st">${esc(m.r.data.set)}${m.r.data.localId ? ' #' + esc(m.r.data.localId) : ''} · you have ${m.r.qty}</div></div>
      <div class="btns"><button class="btn ghost" data-open>Stats</button><button class="btn primary" data-plus>+1</button></div>
    </div>`).join('') + `<button class="btn ghost" data-more style="width:100%">Not in my collection? Search all cards</button>`;
  box.onclick = async e => {
    if (e.target.closest('[data-more]')) return searchAll();
    const el = e.target.closest('.res'); if (!el) return;
    const m = ms[el.dataset.i];
    if (e.target.closest('[data-plus]')) { if (await setQty(m.r, m.r.qty + 1)) { toast(`${m.r.data.name}: now ×${m.r.qty}`); renderMatches(ms, searchAll); } }
    else if (e.target.closest('[data-open]')) openDetail(m.r);
  };
}

/* ---------- SPREADSHEET IMPORT ---------- */
const COST = { G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', N: 'Dragon', Y: 'Fairy', C: 'Colorless' };
async function importSheet(file) {
  toast('Importing spreadsheet…');
  let XLSX; try { XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs'); } catch { return toast('Could not load the spreadsheet reader. Check your connection.', true); }
  const list = parseWorkbook(XLSX, await file.arrayBuffer());
  if (!list.length) return toast('No cards found in that file', true);
  const uid = (await sb.auth.getUser()).data.user?.id;
  if (!uid) return toast('Please sign in first', true);
  const { error } = await sb.from('cards').upsert(list.map(x => ({ ...x, user_id: uid })), { onConflict: 'user_id,card_id' });
  if (error) return dbErr(error);
  toast(`Imported ${list.length} cards (${list.reduce((s, x) => s + x.qty, 0)} total)`);
  loadCollection();
}
function parseWorkbook(XLSX, buf) {
  const wb = XLSX.read(buf);
  const merged = new Map();
  for (const sn of wb.SheetNames) {
    const ws = wb.Sheets[sn]; if (!ws['!ref']) continue;
    const R = XLSX.utils.decode_range(ws['!ref']), cell = (r, c) => ws[XLSX.utils.encode_cell({ r, c })];
    const head = {};
    for (let c = R.s.c; c <= R.e.c; c++) { const v = cell(R.s.r, c)?.v; if (v != null) head[String(v).trim()] = c; }
    if (!('Card Name' in head)) continue; // skips the Summary sheet
    const isPkmn = 'HP' in head;
    for (let r = R.s.r + 1; r <= R.e.r; r++) {
      const g = k => k in head ? String(cell(r, head[k])?.v ?? '').trim() : '';
      const name = g('Card Name'); if (!name) continue;
      const qty = Math.max(1, parseInt(g('Qty'), 10) || 1);
      const link = 'Image' in head ? cell(r, head.Image)?.l?.Target || '' : '';
      let pid = '', image = '', mm;
      if ((mm = link.match(/scrydex\.com\/pokemon\/([^/?#]+)/))) { pid = mm[1]; image = `https://images.scrydex.com/pokemon/${pid}`; }
      else if ((mm = link.match(/pokemontcg\.io\/([^/]+)\/([^/_.]+)(?:_hires)?\.png/))) { pid = `${mm[1]}-${mm[2]}`; image = `https://images.pokemontcg.io/${mm[1]}/${mm[2]}`; }
      const id = pid || 'x-' + norm(`${name} ${g('Set')} ${g('Card #')}`).replace(/ /g, '-');
      const data = {
        src: 'sheet', name, image, set: g('Set'), setId: g('Set'), localId: g('Card #'),
        rarity: g('Rarity'), types: isPkmn && g('Type') ? g('Type').split(/\s*[\/,]\s*/) : [], hp: +g('HP') || 0,
        category: isPkmn ? 'Pokemon' : /energy/i.test(sn) ? 'Energy' : 'Trainer', kind: g('Kind') || sn,
        stage: g('Stage'), evolveFrom: g('Evolves From'), ability: g('Ability'), attacks: [g('Attack 1'), g('Attack 2')].filter(Boolean),
        weakness: g('Weakness'), resistance: g('Resistance'), retreat: +g('Retreat') || 0, text: g('Card Text'),
        reg: g('Reg.'), legal: g('Standard Legal'), condition: g('Condition'), notes: g('Notes')
      };
      if (merged.has(id)) merged.get(id).qty += qty; else merged.set(id, { card_id: id, qty, data });
    }
  }
  return [...merged.values()];
}
$('#importInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importSheet(f).catch(err => toast('Import failed: ' + err.message, true)); };
// turn a spreadsheet row into the same shape the detail view uses for online cards
function sheetCard(d) {
  const split = s => { const i = s.search(/\s[—–]\s|\s-\s/); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i).replace(/^\s[—–-]\s/, '')]; };
  const atk = s => {
    const [head, effect] = split(s), m = head.match(/^(.*?)\s*\[([A-Z]*)\]\s*(.*)$/);
    return m ? { name: m[1], cost: [...m[2]].map(ch => COST[ch] || 'Colorless'), damage: m[3].trim(), effect } : { name: head, cost: [], damage: '', effect };
  };
  const wr = s => s ? [{ type: s.split(/\s+/)[0], value: s.split(/\s+/).slice(1).join(' ') }] : [];
  const am = d.ability && d.ability.match(/^(.*?)\s*\((Ability|Pok[eé]-Power|Pok[eé]-Body)\):\s*(.*)$/s);
  const ab = am ? [am[1], am[3]] : d.ability ? split(d.ability) : null;
  return {
    name: d.name, hp: d.hp, types: d.types, stage: d.stage, evolveFrom: d.evolveFrom, rarity: d.rarity, set: { name: d.set },
    abilities: ab ? [{ name: ab[0], type: 'Ability', effect: ab[1] }] : [], attacks: (d.attacks || []).map(atk),
    weaknesses: wr(d.weakness), resistances: wr(d.resistance), retreat: d.retreat,
    category: d.category === 'Pokemon' ? 'Pokémon' : d.kind, effect: d.text, reg: d.reg, legal: d.legal, notes: d.notes
  };
}

/* ---------- PICKER & ADD ---------- */
function pick(title, cands, cb) {
  $('#pickTitle').textContent = title; $('#picker').classList.remove('hidden');
  $('#pickGrid').innerHTML = cands.map((b, i) => cardHTML(b, b.id, 1, i, b.id)).join('');
  $('#pickGrid').onclick = e => { const el = e.target.closest('.holo-card'); if (!el) return; $('#picker').classList.add('hidden'); cb(cands.find(b => b.id === el.dataset.id)); };
}
function openAdder() {
  $('#adder').classList.remove('hidden'); $('#addSearch').value = ''; $('#addResults').innerHTML = '';
  setTimeout(() => $('#addSearch').focus(), 100);
  loadIndex().catch(() => toast('Card database offline'));
}
let addT;
$('#addSearch').oninput = () => {
  clearTimeout(addT);
  addT = setTimeout(async () => {
    const q = norm($('#addSearch').value); if (q.length < 2) return $('#addResults').innerHTML = '';
    await loadIndex();
    const list = names.filter(n => n.includes(q)).sort((a, b) => (b.startsWith(q) - a.startsWith(q)) || a.length - b.length).flatMap(n => byName.get(n)).slice(0, 80);
    $('#addResults').innerHTML = list.length ? list.map((b, i) => cardHTML(b, b.id, 1, i, b.id)).join('') : '<p class="msg">No matches</p>';
  }, 250);
};
$('#addResults').onclick = e => { const el = e.target.closest('.holo-card'); if (el) addCard(el.dataset.id); };

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
window.__hdReady = true;
window.__hd = { parseWorkbook, sheetCard, matchCollection, setRows: r => { rows = r; } }; // for testing
