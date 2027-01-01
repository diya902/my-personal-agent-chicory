// Markers: pin a message, jump back to it. A tag above the message, a tick on the
// right edge of the chat where it sits, a list in the top bar, and ⌘[ / ⌘] to step
// through them. Kept on this Mac only (localStorage).

const KEY = 'chicory.markers';
const $ = (id) => document.getElementById(id);
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const FLAG_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 13.5V2.5h7.5l-1.8 3 1.8 3H4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

let marks = [];
try { marks = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { marks = []; }
if (!Array.isArray(marks)) marks = [];
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(marks)); } catch { /* full */ } };

let hooks = {
  log: null, messages: null, toast: () => {}, loadOlder: async () => false, flash: () => false,
  chatShown: () => true, beforeOpen: () => {},
};

const find = (id) => marks.find((m) => m.id === id);
export const isMarked = (id) => !!find(id);
const turnOf = (id) => hooks.messages?.querySelector(`.turn[data-id="${CSS.escape(id)}"]`) || null;
const byTime = () => marks.slice().sort((a, b) => (a.at || 0) - (b.at || 0));

// A short name from the message: its first few words.
function suggest(el) {
  const t = clip((el.dataset.text || '').replace(/[#*_`>\[\]()]/g, ' '), 200);
  const first = (t.split(/[.!?:,;(]\s/)[0] || t).replace(/[.!?:,;]+$/, '');
  const words = first.split(' ');
  return clip(words.slice(0, 5).join(' '), 40) || 'Marked message';
}

// ---- the name box -------------------------------------------------------------------

let pop = null;
function closePop() { pop?.remove(); pop = null; }

function openPop(el, anchor, existing) {
  closePop();
  const id = el.dataset.id;
  pop = document.createElement('div');
  pop.className = 'markpop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', existing ? 'Edit marker' : 'Name this marker');
  pop.innerHTML = `
    <label class="markpop-label" for="markName">${existing ? 'Marker name' : 'Name this marker'}</label>
    <input id="markName" class="markpop-input" maxlength="60" autocomplete="off" spellcheck="false">
    <div class="markpop-row">
      ${existing ? '<button type="button" class="link-btn markpop-remove">Remove marker</button>' : ''}
      <span class="markpop-fill"></span>
      <button type="button" class="secondary small markpop-cancel">Cancel</button>
      <button type="button" class="primary small markpop-ok">${existing ? 'Save' : 'Mark'}</button>
    </div>`;
  document.body.appendChild(pop);
  const input = pop.querySelector('input');
  input.value = existing ? existing.name : suggest(el);
  const done = (ok) => {
    const name = clip(input.value, 60);
    closePop();
    if (!ok) return;
    if (existing) { existing.name = name || existing.name; }
    else {
      marks.push({ id, name: name || suggest(el), at: Number(el.dataset.at) || Date.now(), preview: clip(String(el.dataset.text || '').replace(/[#*_`>]+/g, ''), 140), created: Date.now() });
    }
    save();
    refresh();
  };
  pop.querySelector('.markpop-ok').onclick = () => done(true);
  pop.querySelector('.markpop-cancel').onclick = () => done(false);
  const rm = pop.querySelector('.markpop-remove');
  if (rm) rm.onclick = () => { closePop(); remove(id); };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); done(true); }
    if (e.key === 'Escape') { e.preventDefault(); done(false); }
  });
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  pop.style.top = `${r.bottom + 8 + h > innerHeight ? Math.max(8, r.top - h - 8) : r.bottom + 8}px`;
  input.focus();
  input.select();
}
document.addEventListener('mousedown', (e) => { if (pop && !pop.contains(e.target)) closePop(); });

export function remove(id) {
  marks = marks.filter((m) => m.id !== id);
  save();
  refresh();
  hooks.toast('Marker removed');
}

// Mark a message, or edit its marker if it has one.
export function markTurn(el, anchor) {
  if (!el?.dataset.id || el.matches('.pending, .failed, .queued')) return;
  openPop(el, anchor || el.querySelector('.md, .bubble') || el, find(el.dataset.id));
}

// ---- tags on messages ----------------------------------------------------------------

function decorate() {
  if (!hooks.messages) return;
  const ids = new Set(marks.map((m) => m.id));
  hooks.messages.querySelectorAll('.turn').forEach((el) => {
    const m = ids.has(el.dataset.id) ? find(el.dataset.id) : null;
    let tag = el.querySelector(':scope > .mark-tag');
    el.classList.toggle('marked', !!m);
    const btn = el.querySelector('.mark-btn');
    if (btn) {
      btn.classList.toggle('on', !!m);
      btn.lastChild.textContent = m ? 'Marked' : 'Mark';
      btn.title = m ? 'Rename or remove this marker' : 'Mark this message (M)';
      btn.setAttribute('aria-label', btn.title);
    }
    if (!m) { tag?.remove(); return; }
    if (!tag) {
      tag = document.createElement('button');
      tag.type = 'button';
      tag.className = 'mark-tag';
      tag.onclick = (e) => { e.stopPropagation(); markTurn(el, tag); };
      el.prepend(tag);
    }
    tag.innerHTML = `${FLAG_ICON}<span>${esc(m.name)}</span>`;
    tag.title = 'Rename or remove this marker';
  });
}

// ---- the ticks on the right edge -----------------------------------------------------------

function offsetIn(el) {
  const log = hooks.log;
  return el.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop;
}

function placeRail() {
  const rail = $('markRail'), log = hooks.log;
  if (!rail || !log) return;
  const app = $('app').getBoundingClientRect(), r = log.getBoundingClientRect();
  rail.style.top = `${r.top - app.top + 10}px`;
  rail.style.height = `${Math.max(0, r.height - 20)}px`;
  rail.style.right = `${app.right - r.right + 14}px`;
}

function drawRail() {
  const rail = $('markRail'), log = hooks.log;
  if (!rail || !log) return;
  const loaded = byTime().map((m) => ({ m, el: turnOf(m.id) })).filter((x) => x.el);
  rail.hidden = !loaded.length || !hooks.chatShown();
  if (rail.hidden) { rail.textContent = ''; return; }
  placeRail();
  const total = Math.max(1, log.scrollHeight);
  rail.textContent = '';
  for (const { m, el } of loaded) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mark-tick';
    b.style.top = `${Math.min(99, Math.max(1, ((offsetIn(el) + el.offsetHeight / 2) / total) * 100))}%`;
    b.setAttribute('aria-label', `Jump to marker: ${m.name}`);
    b.innerHTML = `<span class="mark-tick-bar"></span><span class="mark-tick-label">${esc(m.name)}</span>`;
    b.onclick = () => jump(m.id);
    rail.appendChild(b);
  }
}

// ---- the list in the top bar ---------------------------------------------------------------

export const listOpen = () => !$('markersMenu').hidden;
export function closeList() {
  $('markersMenu').hidden = true;
  $('markersBtn').setAttribute('aria-expanded', 'false');
}
function openList() {
  hooks.beforeOpen();
  const menu = $('markersMenu');
  const list = byTime();
  menu.innerHTML = `<div class="markers-head">Markers in this chat, oldest first</div>` + (list.length
    ? list.map((m) => `<button type="button" class="markers-item" role="menuitem" data-id="${esc(m.id)}">
        <span class="markers-flag">${FLAG_ICON}</span>
        <span class="markers-text"><span class="markers-name">${esc(m.name)}</span><span class="markers-prev">${esc(m.preview || '')}</span></span>
        <span class="markers-when">${esc(when(m.at))}</span></button>`).join('')
    : '<div class="markers-empty">No markers yet. Hover a message and click Mark, or press M.</div>')
    + '<div class="markers-foot">⌘[ and ⌘] step through them</div>';
  menu.querySelectorAll('.markers-item').forEach((b) => { b.onclick = () => { closeList(); jump(b.dataset.id); }; });
  const r = $('markersBtn').getBoundingClientRect();
  menu.hidden = false;
  menu.style.top = `${r.bottom + 6}px`;
  menu.style.left = `${Math.max(8, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
  $('markersBtn').setAttribute('aria-expanded', 'true');
  menu.querySelector('.markers-item')?.focus();
}
function when(at) {
  if (!at) return '';
  const d = new Date(at), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

// ---- jumping -------------------------------------------------------------------------------

let jumping = false;
export async function jump(id) {
  if (hooks.flash(id)) return;
  if (jumping) return;
  jumping = true;
  hooks.toast('Loading back to that message…');
  try {
    for (let i = 0; i < 40; i++) {
      const more = await hooks.loadOlder();
      if (turnOf(id)) { hooks.flash(id); return; }
      if (!more) break;
    }
    hooks.toast("Couldn't find that message in this chat any more.");
  } catch (e) {
    hooks.toast(`Couldn't load earlier messages: ${e?.message || e}`);
  } finally { jumping = false; }
}

// Previous or next marker from where you are reading.
function step(dir) {
  const log = hooks.log;
  const here = log.scrollTop + log.clientHeight / 2;
  const loaded = byTime().map((m) => ({ m, el: turnOf(m.id) })).filter((x) => x.el)
    .map((x) => ({ ...x, y: offsetIn(x.el) + x.el.offsetHeight / 2 }));
  if (!marks.length) { hooks.toast('No markers yet. Hover a message and press M.'); return; }
  const pick = dir < 0 ? loaded.filter((x) => x.y < here - 12).pop() : loaded.find((x) => x.y > here + 12);
  if (pick) { hooks.flash(pick.m.id); return; }
  // Nothing loaded above: an older marker may be further back.
  if (dir < 0) {
    const first = loaded[0]?.m;
    const older = byTime().filter((m) => !turnOf(m.id) && (!first || (m.at || 0) < (first.at || 0))).pop();
    if (older) { jump(older.id); return; }
  }
  hooks.toast(dir < 0 ? 'No markers above this point.' : 'No markers below this point.');
}

// ---- wiring ---------------------------------------------------------------------------------

export function refresh() {
  decorate();
  const btn = $('markersBtn');
  if (btn) {
    btn.hidden = !marks.length || !hooks.chatShown();
    $('markersCount').textContent = marks.length ? String(marks.length) : '';
  }
  if (listOpen()) openList();
  requestAnimationFrame(drawRail);
}

export function escape() {
  if (pop) { closePop(); return true; }
  if (listOpen()) { closeList(); return true; }
  return false;
}

export function initMarkers(h) {
  hooks = { ...hooks, ...h };
  $('markersBtn').addEventListener('click', (e) => { e.stopPropagation(); listOpen() ? closeList() : openList(); });
  document.addEventListener('click', (e) => { if (listOpen() && !$('markersMenu').contains(e.target)) closeList(); });
  document.addEventListener('keydown', (e) => {
    if (e.isComposing || !hooks.chatShown()) return;
    if (e.metaKey && !e.altKey && !e.ctrlKey && (e.key === '[' || e.key === ']')) {
      e.preventDefault();
      step(e.key === '[' ? -1 : 1);
    }
  });
  new ResizeObserver(() => requestAnimationFrame(drawRail)).observe(hooks.log);
  new ResizeObserver(() => requestAnimationFrame(drawRail)).observe(hooks.messages);
  refresh();
}
