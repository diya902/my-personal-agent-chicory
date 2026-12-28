// Chicory, the companion: the 3D panda in the top bar, the Saved sidebar and the
// gentle motivation (greetings, the Today card, milestones). Everything here is
// kept on this computer, in localStorage; nothing is sent to Instinct.
import { mount } from './chicory.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(key, JSON.stringify(value)); },
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => { const t = oneLine(s); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const lateNight = (d = new Date()) => d.getHours() >= 22 || d.getHours() < 6;

// ---- preferences, all switchable from the menu ------------------------------------

const prefs = Object.assign({ show: true, greet: true, today: true, milestones: true, name: 'Chicory' }, store.get('chicory.prefs', {}));
prefs.show = true; // Chicory is always shown; the menu no longer offers to hide it
const savePrefs = () => store.set('chicory.prefs', prefs);
export const companionName = () => (oneLine(prefs.name).slice(0, 24) || 'Chicory');

let hooks = { notify: () => {}, exportFile: async () => '', toast: () => {}, flash: () => false, isWorking: () => false };

// ---- Chicory in the top bar ---------------------------------------------------------

const LABEL = {
  idle: 'resting', look: 'looking around', yawn: 'yawning', wave: 'waving hello', sent: 'perking up',
  search: 'searching', browse: 'browsing', calendar: 'checking a calendar', mail: 'reading mail',
  think: 'thinking', write: 'writing a reply', reply: 'hopping happily', sleep: 'dozing, offline',
};
const DOING_MOOD = {
  search: 'search', web: 'browse', browser: 'browse', globe: 'browse', calendar: 'calendar', mail: 'mail', email: 'mail',
};

const bar = { el: null, inst: null, mood: 'idle', base: 'idle', override: '', overrideUntil: 0, quirkTimer: 0, lastFocus: Date.now() };

function showMood(m) {
  if (bar.mood === m) return;
  bar.mood = m;
  bar.inst?.setMood(m);
  bar.el?.setAttribute('aria-label', `${companionName()} the panda, ${LABEL[m] || 'resting'}`);
}
function refreshMood() {
  const now = Date.now();
  showMood(bar.override && bar.overrideUntil > now ? bar.override : bar.base);
}
// A short, one-off pose that then settles back to whatever is really going on.
function flashMood(m, ms) {
  bar.override = m; bar.overrideUntil = Date.now() + ms;
  refreshMood();
  setTimeout(refreshMood, ms + 20);
}

// Called whenever the connection or Instinct's activity changes.
export function setActivity({ conn, typing, working, doing, awaiting, sentAt }) {
  let m = 'idle';
  if (['offline', 'expired', 'reconnecting'].includes(conn)) m = 'sleep';
  else if (typing) m = 'write';
  else if (working) m = DOING_MOOD[String(doing || '').toLowerCase()] || 'think';
  else if (awaiting) m = Date.now() - (sentAt || 0) < 1600 ? 'sent' : 'think';
  bar.base = m;
  if (m !== 'idle') bar.override = '';
  refreshMood();
}

export function onReplyArrived(counts) { flashMood('reply', 2800); if (counts) countHandled(); }

// Idle quirks: now and then Chicory looks around, or yawns late at night.
function scheduleQuirk() {
  clearTimeout(bar.quirkTimer);
  bar.quirkTimer = setTimeout(() => {
    if (bar.base === 'idle' && !(bar.override && bar.overrideUntil > Date.now()) && !document.hidden) {
      flashMood(lateNight() && Math.random() < 0.6 ? 'yawn' : 'look', 4200);
    }
    scheduleQuirk();
  }, 18000 + Math.random() * 22000);
}

function applyShow() {
  $('chicory').hidden = !prefs.show;
  $('mark').hidden = prefs.show;
  document.querySelectorAll('.greet-chicory').forEach((c) => { c.hidden = !prefs.show; });
}

function applyName() {
  const n = companionName();
  $('title').textContent = n;
  $('input').placeholder = `Message ${n}`;
  $('nameVal').textContent = n;
  document.querySelector('.drawer-brand').textContent = n;
  document.title = n;
  refreshMoodLabel();
}
function refreshMoodLabel() { bar.el?.setAttribute('aria-label', `${companionName()} the panda, ${LABEL[bar.mood] || 'resting'}`); }

// ---- Saved for later ---------------------------------------------------------------

const TAGS = [
  { id: 'todo', label: 'To-do', plural: 'To-do', icon: 'M3.5 8.5l3 3 6-7' },
  { id: 'idea', label: 'Idea', plural: 'Ideas', icon: 'M6 12.5h4M6.5 14.5h3M8 1.8a4.4 4.4 0 0 0-2.6 8c.4.3.6.8.6 1.2v.5h4v-.5c0-.4.2-.9.6-1.2A4.4 4.4 0 0 0 8 1.8z' },
  { id: 'read', label: 'Read later', plural: 'Read later', icon: 'M2.5 3.5c2-.8 3.8-.6 5.5.8 1.7-1.4 3.5-1.6 5.5-.8v9c-2-.8-3.8-.6-5.5.8-1.7-1.4-3.5-1.6-5.5-.8zM8 4.3v9' },
  { id: 'keep', label: 'Keep', plural: 'Keep', icon: 'M8 2l1.8 3.8 4.1.5-3 2.8.8 4.1L8 11.2l-3.7 2 .8-4.1-3-2.8 4.1-.5z' },
];
const tagOf = (id) => TAGS.find((t) => t.id === id) || TAGS[0];
const tagIcon = (id) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${tagOf(id).icon}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const BELL = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 11V7.5a4 4 0 0 1 8 0V11l1 1.5H3zM6.5 14h3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function at(hour, addDays = 0) { const d = new Date(); d.setDate(d.getDate() + addDays); d.setHours(hour, 0, 0, 0); return d.getTime(); }
function nextMonday9() { const d = new Date(); const add = ((8 - d.getDay()) % 7) || 7; d.setDate(d.getDate() + add); d.setHours(9, 0, 0, 0); return d.getTime(); }
const REMIND = [
  { id: 'none', label: 'No reminder', when: () => 0 },
  { id: 'evening', label: 'This evening', when: () => at(18), ok: () => new Date().getHours() < 17 },
  { id: 'tomorrow', label: 'Tomorrow, 9:00', when: () => at(9, 1) },
  { id: 'week', label: 'Next week', when: nextMonday9 },
  { id: 'pick', label: 'Pick a time…', when: () => 0 },
];

let saved = store.get('chicory.saved', []);
const persist = () => { store.set('chicory.saved', saved); renderSaved(); markSaved(); };

// The Save pill on each message: "Saved" once that message is kept here.
export function markSaved() {
  const kept = new Set(saved.filter((s) => !s.done && s.msgId).map((s) => s.msgId));
  document.querySelectorAll('.save-btn').forEach((b) => {
    const on = kept.has(b.closest('.turn')?.dataset.id || '');
    b.classList.toggle('on', on);
    b.lastChild.textContent = on ? 'Saved' : 'Save';
    b.title = on ? 'Saved for later (open Saved)' : 'Save for later (S)';
    b.setAttribute('aria-label', b.title);
  });
}
export const isSaved = (msgId) => saved.some((s) => !s.done && s.msgId === msgId);
const sv = { filter: 'all', query: '', showDone: false };

function whenLabel(ms) {
  const d = new Date(ms), now = new Date();
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400000);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (days === 0) return `Today, ${time}`;
  if (days === -1) return 'Yesterday';
  if (days === 1) return `Tomorrow, ${time}`;
  if (days > 1 && days < 7) return `${d.toLocaleDateString(undefined, { weekday: 'long' })}, ${time}`;
  if (days < 0 && days > -7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

// The little "Save for later" sheet that opens from a message's right-click menu.
const pop = { el: null, item: null, tag: 'todo', remind: 'none' };
export function openSave(turn, x, y) {
  const text = turn.dataset.text || turn.querySelector('.bubble, .md')?.textContent || '';
  if (!oneLine(text)) { hooks.toast('Only messages with text can be saved for now.'); return; }
  pop.item = { msgId: turn.dataset.id || '', who: turn.classList.contains('me') ? 'me' : 'bot', text: text.slice(0, 4000), at: Number(turn.dataset.at || 0) || Date.now() };
  pop.tag = 'todo'; pop.remind = 'none';
  const el = pop.el;
  el.querySelector('.savepop-excerpt').textContent = clip(text, 140);
  el.querySelector('#saveNote').value = '';
  el.querySelector('#savePick').value = '';
  el.querySelector('#savePick').hidden = true;
  renderPop();
  el.hidden = false;
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
  el.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  el.querySelector('#saveNote').focus();
}
export function closeSave() { if (pop.el) pop.el.hidden = true; pop.item = null; }
export const saveOpen = () => pop.el && !pop.el.hidden;

function renderPop() {
  const tags = pop.el.querySelector('#saveTags');
  tags.innerHTML = TAGS.map((t) => `<button type="button" class="chipbtn tag-${t.id}${pop.tag === t.id ? ' on' : ''}" data-tag="${t.id}" aria-pressed="${pop.tag === t.id}">${tagIcon(t.id)}${t.label}</button>`).join('');
  const rem = pop.el.querySelector('#saveRemind');
  rem.innerHTML = REMIND.filter((r) => !r.ok || r.ok()).map((r) => `<button type="button" class="chipbtn solidpick${pop.remind === r.id ? ' on' : ''}" data-remind="${r.id}" aria-pressed="${pop.remind === r.id}">${r.label}</button>`).join('');
}

function commitSave() {
  if (!pop.item) return;
  let remindAt = 0;
  if (pop.remind === 'pick') {
    const v = pop.el.querySelector('#savePick').value;
    remindAt = v ? new Date(v).getTime() : 0;
    if (remindAt && remindAt < Date.now()) { hooks.toast('Pick a time that is still ahead.'); return; }
  } else remindAt = (REMIND.find((r) => r.id === pop.remind) || REMIND[0]).when();
  const item = {
    id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    ...pop.item, note: oneLine(pop.el.querySelector('#saveNote').value).slice(0, 140), tag: pop.tag,
    remindAt, reminded: false, done: false, savedAt: Date.now(),
  };
  saved.unshift(item);
  persist();
  closeSave();
  flashMood('sent', 1400);
  hooks.toast(remindAt ? `Saved. I'll remind you ${whenLabel(remindAt).replace(/^Today, /, 'at ').toLowerCase()}.` : 'Saved for later.', { label: 'Open', fn: () => openSaved() });
}

function setupPop() {
  pop.el = $('savePop');
  pop.el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tag]');
    if (t) { pop.tag = t.dataset.tag; renderPop(); return; }
    const r = e.target.closest('[data-remind]');
    if (r) {
      pop.remind = r.dataset.remind;
      const pick = pop.el.querySelector('#savePick');
      pick.hidden = pop.remind !== 'pick';
      if (!pick.hidden) {
        const d = new Date(Date.now() + 3600000); d.setMinutes(0, 0, 0);
        pick.min = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        if (!pick.value) pick.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      }
      renderPop();
    }
  });
  $('saveCancel').addEventListener('click', closeSave);
  $('saveConfirm').addEventListener('click', commitSave);
  $('saveNote').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitSave(); } });
  document.addEventListener('mousedown', (e) => { if (saveOpen() && !pop.el.contains(e.target)) closeSave(); });
}

// The sidebar itself.
export const savedOpen = () => !$('saved').hidden;
export function openSaved() {
  hooks.beforeSavedOpen?.();
  $('saved').hidden = false;
  document.body.classList.add('saved-open');
  $('savedBtn').setAttribute('aria-expanded', 'true');
  layoutSaved();
  renderSaved();
  $('savedSearch').focus();
}
export function closeSaved() {
  $('saved').hidden = true;
  document.body.classList.remove('saved-open');
  $('savedBtn').setAttribute('aria-expanded', 'false');
}
function layoutSaved() {
  document.documentElement.style.setProperty('--bar-h', `${$('bar').offsetHeight}px`);
  document.body.classList.toggle('wide', innerWidth >= 980);
}

function renderSaved() {
  const open = saved.filter((s) => !s.done);
  const done = saved.filter((s) => s.done);
  $('savedCount').textContent = open.length ? String(open.length) : '';
  $('savedBtnCount').textContent = open.length ? String(open.length) : '';
  $('savedBtn').classList.toggle('due', open.some((s) => s.reminded));
  if ($('saved').hidden) return;
  const q = sv.query.toLowerCase();
  const match = (s) => !q || `${s.note} ${s.text}`.toLowerCase().includes(q);
  $('savedFilters').innerHTML = [{ id: 'all', plural: 'All' }, ...TAGS].map((t) => {
    const n = t.id === 'all' ? open.length : open.filter((s) => s.tag === t.id).length;
    const on = sv.filter === t.id;
    return `<button type="button" class="chipbtn solidpick${on ? ' on' : ''}" data-filter="${t.id}" aria-pressed="${on}">${t.plural} <span class="chipcount">${n}</span></button>`;
  }).join('');
  const shown = open.filter((s) => (sv.filter === 'all' || s.tag === sv.filter) && match(s));
  const list = $('savedList');
  if (!saved.length) {
    list.innerHTML = `<div class="saved-empty"><canvas class="saved-chicory" aria-hidden="true"></canvas><div class="saved-empty-title">Nothing saved yet</div><div class="saved-empty-sub">Right-click any message and choose Save for later. It'll wait here for you.</div></div>`;
    mountOnce(list.querySelector('.saved-chicory'), 'idle');
  } else if (!shown.length) {
    list.innerHTML = `<div class="saved-empty"><div class="saved-empty-sub">${q ? 'Nothing saved matches that.' : 'All done here. Nice going.'}</div></div>`;
  } else list.innerHTML = shown.map(card).join('');
  const doneBox = $('savedDone');
  doneBox.hidden = !done.length;
  $('savedDoneToggle').textContent = `Done (${done.length})`;
  $('savedDoneToggle').setAttribute('aria-expanded', String(sv.showDone));
  $('savedDoneList').hidden = !sv.showDone;
  $('savedDoneList').innerHTML = sv.showDone ? done.filter(match).map((s) => `
    <div class="saved-done-row" data-id="${s.id}">
      <button type="button" class="tick on" data-act="undo" aria-label="Mark as not done">${tagIcon('todo')}</button>
      <span class="saved-done-text">${esc(s.note || clip(s.text, 60))}</span>
      <button type="button" class="link-btn" data-act="remove">Remove</button>
    </div>`).join('') : '';
}

function card(s) {
  const excerpt = clip(s.text, 220);
  const due = s.remindAt && !s.reminded ? `<span class="saved-remind">${BELL}${esc(whenLabel(s.remindAt))}</span>` : s.reminded ? `<span class="saved-remind due">${BELL}Reminder sent</span>` : '';
  return `
  <article class="saved-card tag-${s.tag}" data-id="${s.id}">
    <div class="saved-card-head">
      <button type="button" class="tick" data-act="done" aria-label="Mark done"></button>
      <span class="saved-tag">${tagIcon(s.tag)}${tagOf(s.tag).label}</span>
      <span class="saved-meta">${esc(s.who === 'me' ? 'You' : companionName())} · ${esc(whenLabel(s.at || s.savedAt))}</span>
      <button type="button" class="saved-x" data-act="remove" aria-label="Remove from Saved">×</button>
    </div>
    ${s.note ? `<div class="saved-title">${esc(s.note)}</div>` : ''}
    <div class="saved-excerpt${s.note ? '' : ' main'}">${esc(excerpt)}</div>
    <div class="saved-foot">${due}${s.msgId ? '<button type="button" class="link-btn" data-act="jump">Jump to message</button>' : ''}</div>
  </article>`;
}

function setupSaved() {
  $('savedBtn').addEventListener('click', (e) => { e.stopPropagation(); savedOpen() ? closeSaved() : openSaved(); });
  $('savedClose').addEventListener('click', closeSaved);
  $('savedSearch').addEventListener('input', (e) => { sv.query = e.target.value.trim(); renderSaved(); });
  $('savedFilters').addEventListener('click', (e) => { const b = e.target.closest('[data-filter]'); if (b) { sv.filter = b.dataset.filter; renderSaved(); } });
  $('savedDoneToggle').addEventListener('click', () => { sv.showDone = !sv.showDone; renderSaved(); });
  $('saved').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.closest('[data-id]')?.dataset.id;
    const s = saved.find((x) => x.id === id);
    if (!s) return;
    if (b.dataset.act === 'done') { s.done = true; s.doneAt = Date.now(); flashMood('reply', 1800); }
    if (b.dataset.act === 'undo') s.done = false;
    if (b.dataset.act === 'remove') saved = saved.filter((x) => x !== s);
    if (b.dataset.act === 'jump') { if (!hooks.flash(s.msgId)) hooks.toast('That message is further back. Load earlier messages to see it.'); return; }
    persist();
  });
  $('savedExport').addEventListener('click', async () => {
    if (!saved.length) { hooks.toast('Nothing saved to export yet.'); return; }
    const lines = [`# Saved in ${companionName()}`, ''];
    for (const [label, list] of [['Open', saved.filter((s) => !s.done)], ['Done', saved.filter((s) => s.done)]]) {
      if (!list.length) continue;
      lines.push(`## ${label}`, '');
      for (const s of list) {
        lines.push(`- [${s.done ? 'x' : ' '}] **${tagOf(s.tag).label}**${s.note ? `: ${s.note}` : ''} (${new Date(s.at || s.savedAt).toLocaleString()})`);
        lines.push(...s.text.split('\n').map((l) => `  > ${l}`));
        if (s.remindAt) lines.push(`  Reminder: ${new Date(s.remindAt).toLocaleString()}`);
        lines.push('');
      }
    }
    try { const path = await hooks.exportFile(lines.join('\n')); if (path) hooks.toast('Exported.'); } catch (err) { hooks.toast(`Couldn't export: ${err?.message || err}`); }
  });
  addEventListener('resize', () => { if (savedOpen()) layoutSaved(); });
  // Reminders: a gentle desktop notification when one comes due.
  const check = () => {
    const now = Date.now();
    let changed = false;
    for (const s of saved) {
      if (!s.done && s.remindAt && !s.reminded && s.remindAt <= now) {
        s.reminded = true; changed = true;
        hooks.notify(s.note || 'A message you saved', `You saved this ${whenLabel(s.savedAt).toLowerCase().replace(/^today, .*/, 'earlier today')}: "${clip(s.text, 90)}"`);
      }
    }
    if (changed) persist();
  };
  check();
  setInterval(check, 30000);
}

// ---- gentle motivation --------------------------------------------------------------

const LINES = [
  'One small thing is still a thing.',
  "You don't have to do it all today.",
  'Hand me the boring bits.',
  'Back again? Nice to see you.',
  'Done is better than perfect.',
  "Take a breath. I've got the list.",
];
function greeting(d = new Date()) {
  const h = d.getHours();
  if (lateNight(d)) return { mood: 'yawn', title: "Still up? Let's keep it short.", sub: 'Tomorrow is a fine time too.', calm: true };
  if (h < 12) return { mood: 'wave', title: "Morning! What's first today?", sub: "I'm here whenever you're ready." };
  if (h < 17) return { mood: 'idle', title: "Afternoon. How's it going?", sub: 'Hand me something off your list.' };
  return { mood: 'look', title: 'Evening. Anything to wrap up?', sub: 'I can keep it safe for tomorrow.' };
}
function kindLine() {
  const last = store.get('chicory.lastLine', -1);
  let i = Math.floor(Math.random() * LINES.length);
  if (i === last) i = (i + 1) % LINES.length;
  store.set('chicory.lastLine', i);
  return LINES[i];
}

const mounted = new WeakMap();
function mountOnce(canvas, mood) {
  if (!canvas || mounted.has(canvas)) return;
  requestAnimationFrame(() => mounted.set(canvas, mount(canvas, { mood, framing: 'full' })));
}

// Messages seen, for the Today card.
const today = { list: [] };
export function track(list) {
  for (const m of list) if (m && m.at && ['user', 'assistant'].includes(m.kind)) today.list.push({ kind: m.kind, at: m.at, text: m.content || '' });
}
function handledToday() {
  const start = new Date().setHours(0, 0, 0, 0);
  const items = today.list.filter((m) => m.at >= start).sort((a, b) => a.at - b.at);
  const out = [];
  for (let i = 0; i < items.length; i++) {
    if (items[i].kind !== 'user' || !oneLine(items[i].text)) continue;
    const answered = items.slice(i + 1).some((m) => m.kind === 'assistant');
    out.push({ text: clip(items[i].text, 64), done: answered });
  }
  return out;
}

// Shown once each time the app opens, at the end of the chat. It goes away as soon
// as you write, so it never sits in the middle of a conversation.
export function showGreeting(messages, opts = {}) {
  clearGreeting();
  const wrap = document.createElement('div');
  wrap.className = 'greet-wrap';
  const lastSeen = store.get('chicory.lastSeen', 0);
  const away = Date.now() - lastSeen > 3 * 3600000;
  const hiddenToday = store.get('chicory.todayHidden', '') === new Date().toDateString();
  const handled = handledToday();
  if (prefs.today && away && !hiddenToday && handled.some((h) => h.done)) wrap.appendChild(todayCard(handled));
  if (prefs.greet || opts.empty) {
    const g = greeting();
    const el = document.createElement('div');
    el.className = 'greet';
    el.innerHTML = `<canvas class="greet-chicory" aria-hidden="true"${prefs.show ? '' : ' hidden'}></canvas>
      <div class="greet-title">${esc(prefs.greet ? g.title : 'Nothing here yet')}</div>
      <div class="greet-sub">${esc(prefs.greet ? g.sub : 'Write a message below to start the conversation.')}</div>
      ${prefs.greet && !g.calm ? `<div class="greet-line">${esc(kindLine())}</div>` : ''}`;
    wrap.appendChild(el);
    mountOnce(el.querySelector('canvas'), g.mood);
  }
  if (wrap.childElementCount) messages.appendChild(wrap);
  store.set('chicory.lastSeen', Date.now());
}
export function clearGreeting() { document.querySelectorAll('.greet-wrap').forEach((g) => g.remove()); }

function todayCard(handled) {
  const card = document.createElement('section');
  card.className = 'today';
  card.setAttribute('aria-label', 'Today');
  const done = handled.filter((h) => h.done);
  const rows = [...done.slice(-4), ...handled.filter((h) => !h.done).slice(-1)];
  card.innerHTML = `
    <div class="today-head"><div class="today-title">Today with ${esc(companionName())}</div>
      <div class="today-date">${esc(new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }))}</div></div>
    <ul class="today-list">${rows.map((r) => `<li class="${r.done ? 'done' : 'waiting'}"><span class="today-dot" aria-hidden="true"></span>${esc(r.text)}${r.done ? '' : ' <span class="today-wait">(waiting on a reply)</span>'}</li>`).join('')}</ul>
    <div class="today-foot"><span>Nice going: ${done.length === 1 ? '1 thing' : `${done.length} things`} off your plate.</span>
      <button type="button" class="link-btn" data-hide>Hide for today</button></div>`;
  card.querySelector('[data-hide]').onclick = () => { store.set('chicory.todayHidden', new Date().toDateString()); card.remove(); };
  return card;
}

// Milestones: totals that only ever go up. Each shows once, never late at night or mid-reply.
const MILESTONES = [10, 25, 50, 100, 250];
function countHandled() {
  store.set('chicory.handled', store.get('chicory.handled', 0) + 1);
  maybeMilestone();
}
function maybeMilestone() {
  if (!prefs.milestones) return;
  const n = store.get('chicory.handled', 0);
  const shown = store.get('chicory.milestones', []);
  const due = MILESTONES.filter((m) => n >= m && !shown.includes(m)).pop();
  if (!due) return;
  if (lateNight() || hooks.isWorking()) { setTimeout(maybeMilestone, 10000); return; }
  store.set('chicory.milestones', [...shown, ...MILESTONES.filter((m) => m <= due && !shown.includes(m))]);
  const next = MILESTONES.find((m) => m > due);
  const el = document.createElement('section');
  el.className = 'milestone';
  el.innerHTML = `<canvas class="greet-chicory" aria-hidden="true"${prefs.show ? '' : ' hidden'}></canvas>
    <div class="milestone-title">${due} things handled together</div>
    <div class="milestone-sub">That's a lot of time back. ${next ? `Here's to the next ${next - due}.` : "Here's to many more."}</div>
    <button type="button" class="chipbtn solidpick on">Thanks, ${esc(companionName())}</button>`;
  el.querySelector('button').onclick = () => { el.remove(); flashMood('reply', 2400); };
  hooks.appendToLog(el);
  mountOnce(el.querySelector('canvas'), 'reply');
}

// ---- the menu: new switches -------------------------------------------------------

function setupMenu() {
  const bind = (id, key, after) => {
    const box = $(id);
    box.checked = !!prefs[key];
    box.addEventListener('change', () => { prefs[key] = box.checked; savePrefs(); after?.(); });
  };
  bind('greetToggle', 'greet', () => { if (!prefs.greet) clearGreeting(); });
  bind('todayToggle', 'today');
  bind('milestoneToggle', 'milestones');
  const item = $('nameItem');
  item.addEventListener('click', (e) => {
    e.stopPropagation();
    if (item.querySelector('input')) return;
    const input = document.createElement('input');
    input.className = 'name-input';
    input.value = companionName();
    input.maxLength = 24;
    input.setAttribute('aria-label', "Companion's name");
    $('nameVal').replaceWith(input);
    input.focus(); input.select();
    const done = (keep) => {
      if (keep) { prefs.name = oneLine(input.value) || 'Chicory'; savePrefs(); }
      const span = document.createElement('span');
      span.className = 'menu-val'; span.id = 'nameVal';
      input.replaceWith(span);
      applyName();
    };
    input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
    input.addEventListener('blur', () => done(true));
  });
}

// ---- start ----------------------------------------------------------------------------

export function initCompanion(h) {
  hooks = { ...hooks, ...h };
  bar.el = $('chicory');
  bar.inst = mount(bar.el, { mood: 'idle', framing: 'face' });
  const gate = $('gateChicory');
  if (gate) mountOnce(gate, 'wave');
  applyShow();
  applyName();
  setupPop();
  setupSaved();
  setupMenu();
  renderSaved();
  scheduleQuirk();
  // Coming back to the window after a while gets a little wave.
  addEventListener('focus', () => { if (Date.now() - bar.lastFocus > 10 * 60000 && bar.base === 'idle') flashMood('wave', 3000); bar.lastFocus = Date.now(); });
  addEventListener('blur', () => { bar.lastFocus = Date.now(); store.set('chicory.lastSeen', Date.now()); });
  addEventListener('beforeunload', () => store.set('chicory.lastSeen', Date.now()));
}
