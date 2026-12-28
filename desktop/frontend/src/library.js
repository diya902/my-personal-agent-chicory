// The Library: one index of every document in the chat. Files Instinct makes,
// and Google Docs, Sheets, Slides, Drive and other document links that anyone
// shares, each with its link, a line on what it's about and where it came from.
// Entries can be sorted into collections (Trips, Work…) that fill themselves.
// Everything is kept on this computer, in localStorage; nothing is sent anywhere
// except link-preview look-ups Instinct already offers for links in the chat.
import { mount } from './chicory.js';

const $ = (id) => document.getElementById(id);
const KEY = 'chicory.library';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => { const t = oneLine(s); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let hooks = {
  name: () => 'Chicory', files: async () => [], scan: async () => ({ messages: [], cursor: '' }), topics: async () => [],
  topicMessages: async () => [], preview: async () => null, open: () => {}, flash: () => false, openTopicAt: () => {},
  toast: () => {}, send: () => false, exportFile: async () => '', beforeOpen: () => {}, errText: (e) => String(e?.message || e),
};

// ---- what is kept ----------------------------------------------------------------

function load() {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(KEY)); } catch { v = null; }
  v = v && typeof v === 'object' ? v : {};
  return {
    items: v.items && typeof v.items === 'object' ? v.items : {},
    collections: Array.isArray(v.collections) ? v.collections : [],
    collapsed: v.collapsed && typeof v.collapsed === 'object' ? v.collapsed : {},
    hosts: Array.isArray(v.hosts) ? v.hosts : [],
    v: Number(v.v) || 1,
    naming: v.naming && Array.isArray(v.naming.keys) ? v.naming : null,
    scan: Object.assign({ started: false, cursor: '', mainDone: false, topicsDone: false, topicsSeen: [], oldestAt: 0 }, v.scan || {}),
  };
}
let lib = load();
if (!Object.keys(lib.items).length) lib.v = 3;
// Version 2 reads the messages around each link: look back once more so entries
// found before get their context. Renames, notes, collections and removals stay.
function upgrade() {
  if ((lib.v || 1) >= 3) return;
  lib.v = 3;
  lib.scan = { started: true, cursor: '', mainDone: false, topicsDone: false, topicsSeen: [], oldestAt: lib.scan.oldestAt || 0 };
  for (const e of Object.values(lib.items)) if (e.generic) e.previewTried = false;
}
// Links an earlier version kept that no longer count: ones you shared, web pages, sign-in pages.
function prune() {
  for (const [k, e] of Object.entries(lib.items)) {
    if (e.kind === 'made') continue;
    const c = classify(e.url);
    if (!c || !c.doc || e.who === 'you') delete lib.items[k];
  }
}
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(lib)); } catch { /* full: keep going in memory */ }
  }, 150);
}

// ---- kinds of document -------------------------------------------------------------

const GLYPH = {
  made: 'M8 1.8l1.5 4.1 4.2 1.6-4.2 1.6L8 13.2 6.5 9.1 2.3 7.5l4.2-1.6z',
  doc: 'M4.5 2h5l2.5 2.5V14h-7.5zM6.5 7.5h3.5M6.5 10h3.5',
  sheet: 'M3 3h10v10H3zM3 6.5h10M3 10h10M7 3v10',
  slides: 'M2.5 3.5h11v7.5h-11zM8 11v2.5M5.5 13.5h5',
  other: 'M6.8 9.2a2.5 2.5 0 0 0 3.5 0l2-2a2.5 2.5 0 0 0-3.5-3.5l-.8.8M9.2 6.8a2.5 2.5 0 0 0-3.5 0l-2 2a2.5 2.5 0 0 0 3.5 3.5l.8-.8',
};
const svg = (d, size = 16) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON = {
  open: 'M9 3h4v4M13 3L7.5 8.5M11 9.5V13H3V5h3.5',
  jump: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z',
  copy: 'M5.5 5.5h7v7h-7zM3.5 10.5v-7h7',
  done: 'M3.5 8.5l3 3 6-7',
  chevron: 'M6 4l4 4-4 4',
  plus: 'M8 3.5v9M3.5 8h9',
};
const KINDS = ['made', 'doc', 'sheet', 'slides', 'other'];
const kindChip = (k) => ({ made: `Made by ${hooks.name()}`, doc: 'Docs', sheet: 'Sheets', slides: 'Slides', other: 'Other' }[k]);

// Hosts whose links are documents, wherever they appear in the chat.
const DOC_HOSTS = [
  [/(^|\.)notion\.(so|site)$/, 'Notion'], [/(^|\.)figma\.com$/, 'Figma'], [/(^|\.)dropbox\.com$/, 'Dropbox'],
  [/(^|\.)(sharepoint\.com|onedrive\.live\.com|1drv\.ms)$/, 'OneDrive'], [/(^|\.)airtable\.com$/, 'Airtable'],
  [/(^|\.)canva\.com$/, 'Canva'], [/(^|\.)miro\.com$/, 'Miro'], [/(^|\.)coda\.io$/, 'Coda'], [/(^|\.)box\.com$/, 'Box'],
  [/(^|\.)quip\.com$/, 'Quip'], [/(^|\.)docs\.zoho\.(com|in|eu)$/, 'Zoho'], [/(^|\.)loom\.com$/, 'Loom'],
  [/(^|\.)basecamp\.com$/, 'Basecamp'], [/(^|\.)clickup\.com$/, 'ClickUp'], [/(^|\.)trello\.com$/, 'Trello'],
  [/(^|\.)linear\.app$/, 'Linear'], [/(^|\.)github\.com$/, 'GitHub'], [/(^|\.)gamma\.app$/, 'Gamma'],
];
// Links that are never documents: places, calls, the app itself.
const SKIP = [/(^|\.)instinct\.com$/, /^meet\.google\.com$/, /^calendar\.google\.com$/, /^maps\.app\.goo\.gl$/, /^goo\.gl$/, /^(www\.)?google\.[a-z.]+$/];

function classify(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  if (lib.hosts.includes(host)) return { kind: 'made', label: `Made by ${hooks.name()}`, doc: true, u };
  if (host === 'docs.google.com') {
    if (u.pathname.startsWith('/spreadsheets')) return { kind: 'sheet', label: 'Google Sheet', doc: true, u };
    if (u.pathname.startsWith('/presentation')) return { kind: 'slides', label: 'Google Slides', doc: true, u };
    if (u.pathname.startsWith('/forms')) return { kind: 'other', label: 'Google Form', doc: true, u };
    return { kind: 'doc', label: 'Google Doc', doc: true, u };
  }
  if (host === 'sheets.google.com') return { kind: 'sheet', label: 'Google Sheet', doc: true, u };
  if (host === 'slides.google.com') return { kind: 'slides', label: 'Google Slides', doc: true, u };
  if (host === 'drive.google.com') return { kind: 'other', label: 'Google Drive', doc: true, u };
  if (host === 'www.icloud.com' && /^\/(pages|numbers|keynote|iclouddrive)\//.test(u.pathname)) return { kind: 'other', label: 'iCloud', doc: true, u };
  for (const [re, label] of DOC_HOSTS) if (re.test(host)) return { kind: 'other', label, doc: true, u };
  if (SKIP.some((re) => re.test(host))) return null;
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/.test(host) || /\.(local|test)$/.test(host)) return null;
  if (/\/(wp-admin|wp-login\.php|login|log-in|signin|sign-in|signup|sign-up|auth|oauth|account|admin)(\/|$|\?)/i.test(u.pathname + u.search)) return null;
  if (/\.(png|jpe?g|gif|webp|svg|mp4|mov|mp3|m4a)$/i.test(u.pathname)) return null;
  return { kind: 'other', label: host.replace(/^www\./, ''), doc: false, u };
}

// One key per document, however its link was written.
function keyOf(u) {
  const host = u.hostname.toLowerCase();
  if (host === 'docs.google.com' || host === 'drive.google.com') {
    const m = u.pathname.match(/^\/((?:document|spreadsheets|presentation|forms|file)(?:\/u\/\d+)?\/d\/(?:e\/)?[\w-]+)/);
    if (m) return `${host}/${m[1]}`;
    const id = u.searchParams.get('id');
    if (id) return `${host}/id/${id}`;
  }
  return `${host}${u.pathname.replace(/\/+$/, '')}${u.search}`;
}

// A name from the link itself, where it carries one (Notion, Figma and the like).
function nameFromPath(u) {
  if (/(^|\.)google\.com$/.test(u.hostname)) return ''; // ids, never names
  const segs = u.pathname.split('/').filter(Boolean);
  if (/figma\.com$/.test(u.hostname) && segs.length >= 3) return pretty(segs[2]);
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = pretty(segs[i].replace(/-?[0-9a-f]{32}$/i, ''));
    if (s && /[a-z]{3}/i.test(s) && !/^(edit|view|d|file|u|preview|share|index|home|s)$/i.test(s) && s.length <= 80) return s;
  }
  return '';
}
function pretty(s) {
  let t = '';
  try { t = decodeURIComponent(s); } catch { t = s; }
  t = t.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[-_+]+/g, ' ').trim();
  if (!t || /^[\w]{20,}$/.test(t.replace(/\s/g, '')) && !/\s/.test(t)) return '';
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const GENERIC = /^(google (docs?|sheets?|slides|drive|forms?)|untitled.*|sign[ -]?in.*|notion|figma|dropbox|onedrive|log ?in.*|.* - google (docs|sheets|slides|drive))$/i;

// ---- reading messages ----------------------------------------------------------------

const MD_LINK = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/g;
const BARE = /\bhttps?:\/\/[^\s<>()[\]"'`]+[^\s<>()[\]"'`.,;:!?*_]/g;

function linksIn(m) {
  const out = [];
  const text = String(m.content || '');
  const seen = new Set();
  for (const x of text.matchAll(MD_LINK)) { seen.add(x[2]); out.push({ url: x[2], text: x[1] }); }
  const bare = text.replace(MD_LINK, ' ');
  for (const x of bare.matchAll(BARE)) if (!seen.has(x[0])) { seen.add(x[0]); out.push({ url: x[0], text: '' }); }
  if (m.link?.url && !seen.has(m.link.url)) out.push({ url: m.link.url, text: m.link.title || '' });
  return out;
}

// "Guest list: https://…": the few words just before a link often name it.
function leadName(content, url) {
  const line = String(content || '').split(/\n+/).find((l) => l.includes(url)) || '';
  const before = line.slice(0, line.indexOf(url)).replace(MD_LINK, '$1').replace(/[*_#>`]+/g, ' ');
  const m = before.match(/(?:^|[.!?]\s+)([^.!?:]{2,40}):\s*$/);
  if (!m) return '';
  const w = oneLine(m[1]).replace(/^(here'?s|here is|my|your|the|this is)\s+/i, '').replace(/\s+(is|are)\s+(ready|here|done|attached|below|up)$/i, '');
  return w.split(' ').length <= 5 && /[a-z]{3}/i.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : '';
}

// The line of the message the link sits in, as plain words.
function aboutFor(content, url) {
  const plain = (s) => oneLine(String(s).replace(MD_LINK, '$1').replace(BARE, '').replace(/[*_#>`|]+/g, ' ')).replace(/^(\d+[.)]|[-•])\s+/, '').replace(/\s*[:·–-]\s*$/, '');
  const lines = String(content || '').split(/\n+/);
  const line = lines.find((l) => l.includes(url)) || '';
  let about = plain(line);
  if (about.length < 18) about = plain(lines.find((l) => plain(l).length >= 18) || about);
  return clip(about, 170);
}

// A bare reply ("YES", "ok go ahead") says nothing about the document.
const weakAsk = (t) => /^(yes|yeah|yep|ok(ay)?|sure|do it|go ahead|please|pls|great|perfect|done|for my library)\b/i.test(String(t || '').trim());

// Plain words of a whole message, links taken out.
function textOf(m) {
  return oneLine(String(m?.content || '').replace(MD_LINK, '$1').replace(BARE, '').replace(/[*_#>`|]+/g, ' ')).replace(/\s*[:·–-]\s*$/, '');
}
// "the claims audit sheet", "your Q1 budget tracker": a document named in passing.
const NAMED = /\b(?:the|a|an|your|this|new|my)\s+((?:[\w'’&+-]+\s+){0,5}?(?:sheet|spreadsheet|doc|document|deck|slides|tracker|report|table|brief|draft|summary|audit|inventory|plan|checklist|calendar|template|proposal|analysis|list))\b/i;
function nameIn(text) {
  const m = String(text || '').match(NAMED);
  if (!m) return '';
  const n = oneLine(m[1]);
  if (/^(sheet|spreadsheet|doc|document|deck|slides|list|table|draft|plan)$/i.test(n)) return '';
  return n.charAt(0).toUpperCase() + n.slice(1);
}
// What surrounds a link in the chat: the same speaker's messages just before and
// after it (Instinct often sends a link on its own), and the request that led to it.
function contextFor(list, i) {
  const m = list[i];
  const at = Number(m.at) || 0;
  const near = [];
  for (const j of [i - 1, i + 1, i - 2]) {
    const o = list[j];
    if (!o || o.kind !== m.kind || Math.abs((Number(o.at) || 0) - at) > 5 * 60000) continue;
    const t = textOf(o);
    if (t.length >= 20) near.push(t);
  }
  let ask = '';
  if (m.kind !== 'user') {
    for (let j = i - 1; j >= 0 && j >= i - 12; j--) {
      const o = list[j];
      if (o?.kind === 'user' && at - (Number(o.at) || 0) < 12 * 3600000) { ask = textOf(o); break; }
    }
  }
  return { near, ask: !weakAsk(ask) && ask.length >= 15 && /\s\S+\s/.test(ask) ? clip(ask, 160) : '' };
}

// The description, unless it only repeats the name.
function aboutBesides(content, url, name) {
  const about = aboutFor(content, url);
  return name && about.toLowerCase().replace(/^(my|your)\s+/, '') === String(name).toLowerCase() ? '' : about;
}

function ingest(input, ctx = {}) {
  let changed = false;
  const list = (input || []).filter((m) => m && ['user', 'assistant', 'draft', 'prompt'].includes(m.kind))
    .slice().sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (!m.content && !m.link) continue;
    const links = linksIn(m);
    if (!links.length) continue;
    let cx = null;
    const context = () => (cx ||= contextFor(list, i));
    for (const { url, text } of links) {
      const c = classify(url);
      if (!c) continue;
      // Only what Chicory made or sent: its own files and documents. Links you
      // paste, and web pages it cites, stay out.
      if (m.kind === 'user' || !c.doc) continue;
      const key = keyOf(c.u);
      const at = Number(m.at) || Date.now();
      const linkText = text && !/^https?:/i.test(text) ? oneLine(text).replace(/^./, (c) => c.toUpperCase()) : '';
      const topic = m.thread || ctx.topic || '';
      const topicId = m.threadId || ctx.topicId || '';
      let e = lib.items[key];
      if (!e) {
        const { near, ask } = context();
        let about = aboutBesides(m.content, url, linkText);
        if (about.length < 25 && near.length) about = clip(near[0], 170);
        const name = linkText || nameFromPath(c.u) || leadName(m.content, url) || nameIn(m.content) || nameIn(near.join(' ')) || nameIn(ask);
        e = lib.items[key] = {
          key, url, kind: c.kind, label: c.label, title: name || c.label, generic: !name,
          about, ask: ask && ask !== about ? ask : '', topic, topicId, who: c.kind === 'made' ? 'made' : 'bot',
          at, msgId: m.id || '', note: '', col: '', removed: false,
        };
        changed = true;
        continue;
      }
      // Seen again: keep the latest place it came up, fill anything missing.
      if (at >= (e.at || 0) && m.id) { e.at = at; e.msgId = m.id; if (topic) { e.topic = topic; e.topicId = topicId; } }
      if (!e.msgId && m.id) e.msgId = m.id;
      if (!e.named && (!e.about || e.about.length < 25 || !e.ask)) {
        const { near, ask } = context();
        let about = aboutBesides(m.content, url, e.title);
        if (about.length < 25 && near.length) about = clip(near[0], 170);
        if (about.length > (e.about || '').length) e.about = about;
        if (!e.ask && ask && ask !== e.about && e.who !== 'you') e.ask = ask;
      }
      if (e.generic && !e.renamed) {
        const { near, ask } = context();
        const n = linkText || leadName(m.content, url) || nameIn(m.content) || nameIn(near.join(' ')) || nameIn(ask);
        if (n) { e.title = n; e.generic = false; }
      }
      if (e.who === 'made' && !e.topic && topic) { e.topic = topic; e.topicId = topicId; }
      changed = true;
    }
  }
  if (changed) { save(); queueRender(); queuePreviews(); }
}

// Files Instinct made for us: the real titles, and the host they live on.
async function refreshFiles() {
  let files = [];
  try { files = await hooks.files(); } catch { return; }
  const hosts = new Set(lib.hosts);
  for (const f of files || []) {
    let u;
    try { u = new URL(f.url); } catch { continue; }
    hosts.add(u.hostname.toLowerCase());
    lib.hosts = [...hosts];
    const key = keyOf(u);
    const e = lib.items[key];
    if (e) {
      e.kind = 'made'; e.who = 'made'; e.label = `Made by ${hooks.name()}`;
      if (!e.renamed && f.title) { e.title = f.title; e.generic = false; }
      if (!e.at && f.at) e.at = f.at;
    } else {
      lib.items[key] = { key, url: f.url, kind: 'made', label: `Made by ${hooks.name()}`, title: f.title || 'Untitled file', generic: !f.title,
        about: '', topic: '', topicId: '', who: 'made', at: f.at || Date.now(), msgId: '', note: '', col: '', removed: false };
    }
  }
  // Links on those hosts seen before we knew them are files too.
  for (const e of Object.values(lib.items)) {
    try { if (hosts.has(new URL(e.url).hostname.toLowerCase()) && e.kind !== 'made') { e.kind = 'made'; e.who = 'made'; e.label = `Made by ${hooks.name()}`; } } catch { /* keep */ }
  }
  save();
  queueRender();
}

// Names for documents whose link says nothing: ask Instinct's link preview, gently.
const previewQ = [];
let previewing = false;
let previewBudget = 60;
function queuePreviews() {
  for (const e of Object.values(lib.items)) if (e.generic && !e.previewTried && !e.removed && !previewQ.includes(e.key)) previewQ.push(e.key);
  if (!previewing) runPreviews();
}
async function runPreviews() {
  previewing = true;
  while (previewQ.length && previewBudget > 0) {
    const e = lib.items[previewQ.shift()];
    if (!e || !e.generic || e.previewTried) continue;
    previewBudget--;
    e.previewTried = true;
    try {
      const p = await hooks.preview(e.url);
      const t = oneLine(p?.title || '').replace(/\s+-\s+Google (Docs|Sheets|Slides|Drive)$/i, '');
      if (t && !GENERIC.test(t) && t.length <= 140) { e.title = t; e.generic = false; queueRender(); }
      if (!e.about && p?.description) e.about = clip(p.description, 170);
    } catch { /* leave the plain name */ }
    save();
    await sleep(1200);
  }
  previewing = false;
}

// ---- collections, filled by words --------------------------------------------------------

const SYN = {
  trip: ['travel', 'flight', 'hotel', 'itinerary', 'holiday', 'vacation', 'visa', 'packing', 'airbnb', 'booking'],
  travel: ['trip', 'flight', 'hotel', 'itinerary', 'holiday', 'vacation', 'visa', 'packing'],
  money: ['budget', 'expense', 'finance', 'tax', 'invoice', 'bank', 'spending', 'salary'],
  finance: ['budget', 'expense', 'money', 'tax', 'invoice', 'bank', 'spending'],
  budget: ['expense', 'finance', 'money', 'spending'],
  home: ['flat', 'house', 'rent', 'landlord', 'kitchen', 'apartment', 'furniture'],
  health: ['doctor', 'dentist', 'fitness', 'workout', 'diet', 'sleep', 'skincare'],
  fitness: ['workout', 'gym', 'diet', 'exercise', 'run'],
  shopify: ['store', 'theme', 'product', 'checkout', 'liquid'],
  geo: ['seo', 'aeo', 'llm', 'citation', 'visibility'],
  seo: ['geo', 'keyword', 'schema', 'ranking'],
  work: ['meeting', 'client', 'project', 'proposal', 'deck', 'report'],
  wedding: ['guest', 'venue', 'speech', 'rsvp'],
  food: ['recipe', 'meal', 'restaurant', 'cooking'],
  reading: ['book', 'article', 'summary', 'paper'],
};
const STOP = new Set('the a an and or of for to in on at with my your our new from about this that plan plans planning notes note list lists draft update ideas idea help some more how what why when chat question questions things stuff misc general'.split(' '));
const stem = (w) => w.toLowerCase().replace(/ies$/, 'y').replace(/(ss)$/, '$1').replace(/([^s])s$/, '$1');
const words = (s) => String(s || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

function colWords(c) {
  const base = [...words(c.name), ...String(c.words || '').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean)];
  const out = new Set();
  for (const w of base) {
    out.add(w.includes(' ') ? w : stem(w));
    for (const s of SYN[stem(w)] || []) out.add(stem(s));
  }
  return [...out].filter((w) => w && !STOP.has(w));
}
function autoCol(e) {
  if (!lib.collections.length) return '';
  const text = `${nameOf(e)} ${e.topic} ${e.about} ${e.ask || ''} ${e.note}`.toLowerCase();
  const toks = new Set(words(text).map(stem));
  let best = '', bestN = 0;
  for (const c of lib.collections) {
    let n = 0;
    for (const w of colWords(c)) if (w.includes(' ') ? text.includes(w) : toks.has(w)) n++;
    if (n > bestN) { best = c.id; bestN = n; }
  }
  return best;
}
// The collection an entry sits in: one you chose, or the best word match.
function colOf(e) {
  if (e.col === 'none') return '';
  if (e.col && lib.collections.some((c) => c.id === e.col)) return e.col;
  return autoCol(e);
}
// Words that keep coming up in topics: offered as collections to start with.
function suggestions() {
  const have = new Set(lib.collections.flatMap(colWords));
  const count = new Map();
  for (const e of live().filter((x) => !colOf(x))) {
    for (const w of new Set(words(e.topic).filter((x) => x.length >= 3 && !STOP.has(x) && !/^\d+$/.test(x)))) {
      const s = stem(w);
      if (have.has(s)) continue;
      const c = count.get(s) || { n: 0, label: w };
      c.n++;
      count.set(s, c);
    }
  }
  return [...count.values()].filter((c) => c.n >= 2).sort((a, b) => b.n - a.n).slice(0, 4)
    .map((c) => c.label.charAt(0).toUpperCase() + c.label.slice(1));
}

// ---- the look back through older chats --------------------------------------------------

const scan = { running: false, paused: false, error: '', found: 0 };
async function runScan() {
  if (scan.running || (lib.scan.mainDone && lib.scan.topicsDone)) return;
  scan.running = true; scan.paused = false; scan.error = '';
  renderScan();
  const before = live().length;
  try {
    for (let page = 0; !lib.scan.mainDone && page < 500 && !scan.paused; page++) {
      const p = await hooks.scan(lib.scan.started ? lib.scan.cursor : '');
      lib.scan.started = true;
      const msgs = p?.messages || [];
      ingest(msgs);
      for (const m of msgs) if (m.at && (!lib.scan.oldestAt || m.at < lib.scan.oldestAt)) lib.scan.oldestAt = m.at;
      lib.scan.cursor = p?.cursor || '';
      if (!lib.scan.cursor) lib.scan.mainDone = true;
      save();
      scan.found = live().length - before;
      renderScan();
      await sleep(250);
    }
    if (lib.scan.mainDone && !lib.scan.topicsDone && !scan.paused) {
      const topics = await hooks.topics();
      for (const t of topics || []) {
        if (scan.paused) break;
        if (!t?.id || lib.scan.topicsSeen.includes(t.id)) continue;
        const msgs = await hooks.topicMessages(t.id);
        ingest((msgs || []).map((m) => ({ ...m, thread: m.thread || t.title || '', threadId: m.threadId || t.id })), { topic: t.title, topicId: t.id });
        lib.scan.topicsSeen.push(t.id);
        save();
        scan.found = live().length - before;
        renderScan();
        await sleep(250);
      }
      if (!scan.paused) lib.scan.topicsDone = true;
      save();
    }
  } catch (err) {
    scan.error = hooks.errText(err);
  } finally {
    scan.running = false;
    renderScan();
    queueRender();
  }
}

// ---- views --------------------------------------------------------------------------------

const view = { query: '', kind: 'all', col: 'all', sort: 'new', copied: '' };
const live = () => Object.values(lib.items).filter((e) => !e.removed);
// A document whose link carries no name is called by what it's about, or its topic.
function nameOf(e) {
  if (!e.generic || e.renamed) return e.title;
  const lead = oneLine(String(e.about || '').split(/[.:;!?(]/)[0]);
  if (lead.length >= 6 && lead.length <= 60) return lead;
  return e.topic ? `${e.label} · ${e.topic}` : e.title;
}
const whoLabel = (e) => (e.who === 'you' ? 'You shared it' : e.who === 'made' ? `${hooks.name()} made it` : `${hooks.name()} shared it`);
const kindLabel = (e) => (e.kind === 'made' ? `Made by ${hooks.name()}` : e.label);
function whenLabel(at) {
  if (!at) return '';
  const d = new Date(at), now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (diff === 0) return `Today, ${time}`;
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}
function matching() {
  const q = view.query.toLowerCase();
  return live().filter((e) => !q || `${nameOf(e)} ${e.title} ${e.about} ${e.ask || ''} ${e.topic} ${kindLabel(e)} ${e.note} ${colName(colOf(e))}`.toLowerCase().includes(q));
}
const colName = (id) => lib.collections.find((c) => c.id === id)?.name || '';
const sorted = (list) => (view.sort === 'az' ? list.slice().sort((a, b) => nameOf(a).localeCompare(nameOf(b))) : list.slice().sort((a, b) => (b.at || 0) - (a.at || 0)));

function kindChips(list, cls) {
  return [{ id: 'all', label: 'All' }, ...KINDS.map((k) => ({ id: k, label: kindChip(k) }))].map((f) => {
    const n = f.id === 'all' ? list.length : list.filter((e) => e.kind === f.id).length;
    if (f.id !== 'all' && !n && view.kind !== f.id) return '';
    const on = view.kind === f.id;
    return `<button type="button" class="chipbtn solidpick${on ? ' on' : ''} ${cls}" data-kind="${f.id}" aria-pressed="${on}">${esc(f.label)} <span class="chipcount">${n}</span></button>`;
  }).join('');
}

function card(e) {
  const name = nameOf(e);
  const topic = e.topic && !name.toLowerCase().includes(e.topic.toLowerCase()) ? e.topic : '';
  const meta = [topic, whoLabel(e), whenLabel(e.at)].filter(Boolean).join(' · ');
  const kind = e.kind === 'made' || name.startsWith(e.label) ? '' : `${e.label} · `;
  const copied = view.copied === e.key;
  return `
  <article class="lib-card" data-key="${esc(e.key)}">
    <div class="lib-row">
      <span class="lib-tile k-${e.kind}">${svg(GLYPH[e.kind], 17)}</span>
      <div class="lib-body">
        <div class="lib-title" title="${esc(nameOf(e))}">${esc(nameOf(e))}</div>
        ${e.about && e.about !== name ? `<div class="lib-about">${esc(e.about)}</div>` : ''}
        ${e.ask ? `<div class="lib-ask"><span>You asked</span> ${esc(e.ask)}</div>` : ''}
        <div class="lib-meta">${esc(kind + meta)}</div>
        ${e.note ? `<div class="lib-note">${esc(e.note)}</div>` : ''}
      </div>
    </div>
    <div class="lib-acts">
      <button type="button" class="lib-act" data-act="open">${svg(ICON.open, 13)}Open</button>
      ${e.msgId ? `<button type="button" class="lib-act" data-act="jump">${svg(ICON.jump, 13)}Jump to message</button>` : ''}
      <button type="button" class="lib-act${copied ? ' on' : ''}" data-act="copy">${svg(copied ? ICON.done : ICON.copy, 13)}${copied ? 'Copied' : 'Copy link'}</button>
    </div>
  </article>`;
}

let renderQueued = false;
function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}
function render() {
  const all = live();
  $('libraryTotal').textContent = all.length ? String(all.length) : '';
  if (!libraryOpen() && !fullOpen()) return;
  if (libraryOpen()) renderSide(all);
  if (fullOpen()) renderFull(all);
  renderScan();
}

function renderSide(all) {
  const list = matching();
  $('libFilters').innerHTML = kindChips(list, '');
  const shown = list.filter((e) => view.kind === 'all' || e.kind === view.kind);
  const body = $('libList');
  $('libEmpty').hidden = all.length > 0 || scan.running;
  const sugg = suggestions();
  $('libSort').innerHTML = all.length ? `
    <span class="lib-sort-label">${lib.collections.length ? 'Collections' : 'Sort into collections'}</span>
    ${sugg.map((s) => `<button type="button" class="chipbtn lib-sugg" data-sugg="${esc(s)}">${svg(ICON.plus, 12)}${esc(s)}</button>`).join('')}
    <button type="button" class="chipbtn lib-sugg" data-act="newcol">${svg(ICON.plus, 12)}New collection</button>` : '';
  if (!all.length) { body.innerHTML = ''; return; }
  if (!shown.length) { body.innerHTML = `<div class="saved-empty"><div class="saved-empty-sub">Nothing matches that. Try a topic, or another filter.</div></div>`; return; }
  if (!lib.collections.length) { body.innerHTML = sorted(shown).map(card).join(''); return; }
  const groups = [...lib.collections.map((c) => ({ id: c.id, name: c.name })), { id: '', name: 'Everything else' }]
    .map((g) => ({ ...g, items: sorted(shown.filter((e) => colOf(e) === g.id)) })).filter((g) => g.items.length);
  body.innerHTML = groups.map((g) => {
    const shut = !!lib.collapsed[g.id || '_'] && !view.query;
    return `<section class="lib-group${shut ? ' shut' : ''}" data-col="${esc(g.id)}">
      <button type="button" class="lib-group-head" data-act="toggle" aria-expanded="${!shut}">${svg(ICON.chevron, 12)}<span>${esc(g.name)}</span><span class="chipcount">${g.items.length}</span></button>
      ${shut ? '' : `<div class="lib-group-list">${g.items.map(card).join('')}</div>`}
    </section>`;
  }).join('');
}

function renderFull(all) {
  const list = matching();
  $('libFullCount').textContent = String(all.length);
  $('libFullKinds').innerHTML = kindChips(list.filter((e) => view.col === 'all' || colOf(e) === view.col), '');
  const byKind = list.filter((e) => view.kind === 'all' || e.kind === view.kind);
  const cols = lib.collections.length ? [{ id: 'all', name: 'All collections' }, ...lib.collections, { id: '', name: 'Everything else' }] : [];
  $('libFullCols').innerHTML = cols.map((c) => {
    const n = c.id === 'all' ? byKind.length : byKind.filter((e) => colOf(e) === c.id).length;
    const on = view.col === c.id;
    return `<button type="button" class="chipbtn${on ? ' on solidpick' : ''}" data-col="${esc(c.id)}" aria-pressed="${on}">${esc(c.name)} <span class="chipcount">${n}</span></button>`;
  }).join('');
  $('libFullCols').hidden = !cols.length;
  const shown = sorted(byKind.filter((e) => view.col === 'all' || colOf(e) === view.col));
  document.querySelectorAll('#libFull .lib-sortbtn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sort === view.sort)));
  $('libFullRows').innerHTML = shown.map((e) => {
    const copied = view.copied === e.key;
    return `<tr data-key="${esc(e.key)}">
      <th scope="row"><div class="lib-cell-name"><span class="lib-tile k-${e.kind}">${svg(GLYPH[e.kind], 16)}</span><span class="lib-cell-text"><span class="lib-title">${esc(nameOf(e))}</span><span class="lib-about one">${esc(e.about || (e.ask ? `You asked: ${e.ask}` : '') || e.note || '')}</span></span></div></th>
      <td><span class="lib-kind k-${e.kind}">${esc(kindLabel(e))}</span></td>
      <td class="c-col">${esc(colName(colOf(e)) || '')}</td>
      <td class="c-topic">${esc(e.topic || '')}</td>
      <td class="c-who">${esc(whoLabel(e))}</td>
      <td class="c-when">${esc(whenLabel(e.at))}</td>
      <td class="c-acts"><div class="lib-iconacts">
        <button type="button" class="lib-iconact" data-act="open" aria-label="Open ${esc(nameOf(e))}" title="Open">${svg(ICON.open, 14)}</button>
        <button type="button" class="lib-iconact" data-act="jump" aria-label="Jump to the message" title="Jump to message"${e.msgId ? '' : ' disabled'}>${svg(ICON.jump, 14)}</button>
        <button type="button" class="lib-iconact${copied ? ' on' : ''}" data-act="copy" aria-label="${copied ? 'Link copied' : 'Copy link'}" title="${copied ? 'Copied' : 'Copy link'}">${svg(copied ? ICON.done : ICON.copy, 14)}</button>
      </div></td>
    </tr>`;
  }).join('');
  $('libFullNone').hidden = shown.length > 0;
  $('libFullNone').textContent = all.length ? 'Nothing matches that. Try a topic, or another filter.' : `Nothing here yet. Files and documents ${hooks.name()} makes for you will be listed here.`;
  const made = all.filter((e) => e.kind === 'made').length;
  $('libFullLine').textContent = shown.length === all.length ? `${all.length} documents · ${made} made by ${hooks.name()}` : `Showing ${shown.length} of ${all.length} documents`;
}

function renderScan() {
  renderNaming();
  const done = lib.scan.mainDone && lib.scan.topicsDone;
  const box = $('libScan');
  box.hidden = done && !scan.error;
  if (box.hidden) return;
  const oldest = lib.scan.oldestAt ? `, back to ${new Date(lib.scan.oldestAt).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}` : '';
  $('libScanTitle').textContent = scan.running ? 'Looking back through your chat' : scan.error ? "Couldn't finish looking back" : lib.scan.started ? 'Looking back is paused' : 'Find older documents';
  $('libScanText').textContent = scan.error ? scan.error
    : scan.running ? `${live().length} ${live().length === 1 ? 'document' : 'documents'} so far${oldest}. You can keep chatting meanwhile.`
      : lib.scan.started ? `Got as far as${oldest.replace(/^, back to/, '') || ' the start'}. Pick up where it stopped any time.`
        : 'Read back through your chat history and topics once, to add documents shared before the Library existed.';
  $('libScanBar').hidden = !scan.running;
  const b = $('libScanBtn');
  b.textContent = scan.running ? 'Pause' : lib.scan.started || scan.error ? 'Resume' : 'Start';
}

// ---- opening and closing ---------------------------------------------------------------

export const libraryOpen = () => !$('library').hidden;
export const fullOpen = () => !$('libFull').hidden;
export function openLibrary() {
  hooks.beforeOpen();
  $('library').hidden = false;
  document.body.classList.add('library-open');
  $('libraryBtn').setAttribute('aria-expanded', 'true');
  document.documentElement.style.setProperty('--bar-h', `${$('bar').offsetHeight}px`);
  document.body.classList.toggle('wide', innerWidth >= 980);
  render();
  maybeRefresh();
  if (!lib.scan.started) runScan();
  $('libSearch').focus();
}
export function closeLibrary() {
  $('library').hidden = true;
  document.body.classList.remove('library-open');
  $('libraryBtn').setAttribute('aria-expanded', 'false');
  closeMenu(); closePop();
}
function openFull() {
  closeLibrary();
  hooks.beforeOpen();
  $('libFull').hidden = false;
  $('libFullSearch').value = view.query;
  render();
  maybeRefresh();
  $('libFullSearch').focus();
}
export function closeFull() { $('libFull').hidden = true; closeMenu(); closePop(); }
let lastFiles = 0;
function maybeRefresh() { if (Date.now() - lastFiles > 10 * 60000) { lastFiles = Date.now(); refreshFiles(); } }

// Escape: the innermost thing first. Returns true when it closed something.
export function escape() {
  if (!$('libMenu').hidden) { closeMenu(); return true; }
  if (!$('libPop').hidden) { closePop(); return true; }
  if (fullOpen()) { closeFull(); return true; }
  if (libraryOpen()) { closeLibrary(); return true; }
  return false;
}

// ---- acting on entries -----------------------------------------------------------------

async function act(name, e, btn) {
  if (name === 'open') { hooks.open(e.url); return; }
  if (name === 'copy') {
    try { await navigator.clipboard.writeText(e.url); } catch { hooks.toast("Couldn't copy the link."); return; }
    view.copied = e.key;
    render();
    setTimeout(() => { if (view.copied === e.key) { view.copied = ''; render(); } }, 1600);
    return;
  }
  if (name === 'jump') {
    if (!e.msgId) return;
    if (fullOpen()) closeFull();
    if (hooks.flash(e.msgId)) return;
    if (e.topicId) { hooks.openTopicAt(e.topicId, e.topic, e.msgId); return; }
    hooks.toast('That message is further back. Load earlier messages to see it.');
  }
  void btn;
}

function closeMenu() { $('libMenu').hidden = true; $('libMenu').innerHTML = ''; }
function openMenu(x, y, items) {
  const m = $('libMenu');
  m.innerHTML = '';
  for (const it of items) {
    if (it === '-') { const s = document.createElement('div'); s.className = 'menu-sep'; m.appendChild(s); continue; }
    if (it.head) { const h = document.createElement('div'); h.className = 'lib-menu-head'; h.textContent = it.head; m.appendChild(h); continue; }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `menu-item${it.danger ? ' danger' : ''}${it.on ? ' on' : ''}`;
    b.setAttribute('role', 'menuitem');
    b.textContent = it.label;
    b.onclick = () => { closeMenu(); it.fn(); };
    m.appendChild(b);
  }
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
  m.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  m.querySelector('button')?.focus();
}
function entryMenu(e, x, y) {
  const cur = colOf(e);
  openMenu(x, y, [
    { label: 'Open', fn: () => hooks.open(e.url) },
    { label: 'Copy link', fn: () => act('copy', e) },
    { label: 'Rename…', fn: () => editEntry(e, 'title') },
    { label: e.note ? 'Edit note…' : 'Add a note…', fn: () => editEntry(e, 'note') },
    '-',
    { head: 'Move to' },
    ...lib.collections.map((c) => ({ label: c.name, on: cur === c.id, fn: () => { e.col = c.id; save(); render(); } })),
    { label: 'No collection', on: !cur, fn: () => { e.col = 'none'; save(); render(); } },
    { label: 'New collection…', fn: () => editCollection(null, e) },
    '-',
    { label: 'Remove from Library', danger: true, fn: () => { e.removed = true; save(); render(); hooks.toast('Removed from the Library. The document itself is untouched.'); } },
  ]);
}
function groupMenu(id, x, y) {
  const c = lib.collections.find((k) => k.id === id);
  if (!c) return;
  openMenu(x, y, [
    { label: 'Edit collection…', fn: () => editCollection(c) },
    { label: 'Delete collection', danger: true, fn: () => {
      lib.collections = lib.collections.filter((k) => k !== c);
      for (const e of Object.values(lib.items)) if (e.col === c.id) e.col = '';
      save(); render(); hooks.toast(`Deleted ${c.name}. Its documents are still in the Library.`);
    } },
  ]);
}

// A small sheet with one or two fields.
let popSave = null;
function closePop() { $('libPop').hidden = true; popSave = null; }
function openPop(title, fields, onSave, saveLabel = 'Save') {
  const p = $('libPop');
  p.innerHTML = `<div class="savepop-title">${esc(title)}</div>${fields.map((f) => `
    <label class="savepop-label" for="libPop_${f.id}">${esc(f.label)}</label>
    <input id="libPop_${f.id}" class="savepop-input" type="text" maxlength="${f.max || 140}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}" autocomplete="off"/>
    ${f.help ? `<div class="lib-pop-help">${esc(f.help)}</div>` : ''}`).join('')}
    <div class="savepop-actions"><button type="button" class="ask-option" data-pop="cancel">Cancel</button><button type="button" class="ask-option solid" data-pop="save">${esc(saveLabel)}</button></div>`;
  p.hidden = false;
  popSave = () => {
    const vals = Object.fromEntries(fields.map((f) => [f.id, oneLine($(`libPop_${f.id}`).value)]));
    if (onSave(vals) !== false) closePop();
  };
  const r = p.getBoundingClientRect();
  p.style.left = `${Math.max(10, (innerWidth - r.width) / 2)}px`;
  p.style.top = `${Math.max(10, innerHeight * 0.22)}px`;
  p.querySelector('input')?.focus();
  p.querySelector('input')?.select();
}
function editEntry(e, field) {
  if (field === 'title') {
    openPop('Rename', [{ id: 'v', label: 'Name', value: nameOf(e), max: 140 }], ({ v }) => {
      if (!v) return false;
      e.title = v; e.renamed = true; e.generic = false; save(); render();
    });
  } else {
    openPop(e.note ? 'Edit note' : 'Add a note', [{ id: 'v', label: 'Why this matters', value: e.note, placeholder: 'e.g. Share before Thursday', max: 160 }], ({ v }) => {
      e.note = v; save(); render();
    });
  }
}
function editCollection(c, entry) {
  openPop(c ? 'Edit collection' : 'New collection', [
    { id: 'name', label: 'Name', value: c?.name || '', placeholder: 'e.g. Trips, GEO, Shopify work', max: 40 },
    { id: 'words', label: 'Words that file things here (optional)', value: c?.words || '', placeholder: 'e.g. flight, hotel, Goa', max: 200,
      help: `${hooks.name()} files a document here when its name, topic or description has one of these words, or the collection's name.` },
  ], ({ name, words: w }) => {
    if (!name) return false;
    if (c) { c.name = name; c.words = w; } else {
      const id = `c${Date.now().toString(36)}`;
      lib.collections.push({ id, name, words: w });
      if (entry) entry.col = id;
    }
    save(); render();
    if (!c) {
      const n = live().filter((e) => colOf(e) === lib.collections[lib.collections.length - 1].id).length;
      hooks.toast(n ? `${name}: ${n} ${n === 1 ? 'document' : 'documents'} filed.` : `${name} is ready. Matching documents will be filed there.`);
    }
  }, c ? 'Save' : 'Create');
}

// ---- export -------------------------------------------------------------------------------

async function exportIndex() {
  const all = sorted(live());
  if (!all.length) { hooks.toast('Nothing in the Library to export yet.'); return; }
  const lines = [`# Library in ${hooks.name()}`, '', `${all.length} documents, exported ${new Date().toLocaleString()}.`, ''];
  const groups = [...lib.collections.map((c) => ({ id: c.id, name: c.name })), { id: '', name: lib.collections.length ? 'Everything else' : 'Documents' }];
  for (const g of groups) {
    const items = all.filter((e) => colOf(e) === g.id);
    if (!items.length) continue;
    lines.push(`## ${g.name}`, '');
    for (const e of items) {
      lines.push(`- [${nameOf(e).replace(/[[\]]/g, '')}](${e.url}) (${kindLabel(e)})`);
      if (e.about) lines.push(`  ${e.about}`);
      if (e.ask) lines.push(`  You asked: ${e.ask}`);
      lines.push(`  ${[e.topic && `Topic: ${e.topic}`, whoLabel(e), e.at && new Date(e.at).toLocaleDateString()].filter(Boolean).join(' · ')}`);
      if (e.note) lines.push(`  Note: ${e.note}`);
    }
    lines.push('');
  }
  try { const path = await hooks.exportFile(lines.join('\n')); if (path) hooks.toast('Exported.'); } catch (err) { hooks.toast(`Couldn't export: ${hooks.errText(err)}`); }
}

// ---- wiring -------------------------------------------------------------------------------

function entryFrom(target) {
  const k = target.closest('[data-key]')?.dataset.key;
  return k ? lib.items[k] : null;
}
function wireList(root) {
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]');
    if (b?.dataset.act === 'toggle') {
      const id = b.closest('[data-col]')?.dataset.col || '_';
      lib.collapsed[id] = !lib.collapsed[id]; save(); render(); return;
    }
    if (b?.dataset.act === 'newcol') { editCollection(null); return; }
    const s = ev.target.closest('[data-sugg]');
    if (s) { editCollection(null); $('libPop_name').value = s.dataset.sugg; return; }
    const kind = ev.target.closest('[data-kind]');
    if (kind) { view.kind = kind.dataset.kind; render(); return; }
    const col = ev.target.closest('#libFullCols [data-col]');
    if (col) { view.col = col.dataset.col; render(); return; }
    const sortb = ev.target.closest('[data-sort]');
    if (sortb) { view.sort = sortb.dataset.sort; render(); return; }
    if (!b) return;
    const e = entryFrom(b);
    if (e) act(b.dataset.act, e, b);
  });
  root.addEventListener('contextmenu', (ev) => {
    const head = ev.target.closest('.lib-group-head');
    if (head) { ev.preventDefault(); groupMenu(head.closest('[data-col]')?.dataset.col, ev.clientX, ev.clientY); return; }
    const e = entryFrom(ev.target);
    if (!e) return;
    ev.preventDefault();
    entryMenu(e, ev.clientX, ev.clientY);
  });
}

export function track(list, ctx) { ingest(list, ctx); readNames(list); }

// ---- real names, from Chicory ---------------------------------------------------------
// Google keeps private file names from link previews, and the app never sees the
// calls that made a document, so only Chicory can open each one and say what it
// is. One message asks; its reply ("3 | Title | what it's about") fills them in.

const NAMING_WINDOW = 45 * 60000;
const unnamed = () => live().filter((e) => e.kind !== 'made' && !e.renamed && !e.named);

function askForNames() {
  const list = unnamed().sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 30);
  if (!list.length) return;
  const text = 'For my Library: please open each of these files and reply with one line per file, ' +
    'in exactly this form and nothing else:\nnumber | the file\'s real title | what it\'s about, in one short sentence\n\n' +
    list.map((e, i) => `${i + 1}. ${e.url}`).join('\n');
  if (!hooks.send(text)) { hooks.toast("You're offline. Try again once Chicory is connected."); return; }
  lib.naming = { at: Date.now(), keys: list.map((e) => e.key), done: [] };
  save();
  render();
}

function readNames(list) {
  const n = lib.naming;
  if (!n) return;
  let changed = false;
  for (const m of list || []) {
    if (!m || m.kind !== 'assistant' || (Number(m.at) || 0) < n.at - 2000) continue;
    for (const raw of String(m.content || '').split(/\n+/)) {
      const line = raw.replace(/[*_`]/g, '').replace(/^\s*\|/, '').trim();
      const hit = line.match(/^(?:[-•]\s*)?(\d{1,3})[.)]?\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|?\s*$/);
      if (!hit) continue;
      const e = lib.items[n.keys[Number(hit[1]) - 1]];
      if (!e || e.renamed) continue;
      const title = clip(oneLine(hit[2]), 90);
      if (!title || /^(title|the file'?s real title)$/i.test(title)) continue;
      e.title = title; e.generic = false; e.named = true;
      e.about = clip(oneLine(hit[3]), 170);
      e.ask = '';
      if (!n.done.includes(e.key)) n.done.push(e.key);
      changed = true;
    }
  }
  if (n.done.length >= n.keys.length) lib.naming = null;
  if (changed) { save(); queueRender(); }
}

function renderNaming() {
  const box = $('libName');
  const n = lib.naming;
  if (n && Date.now() - n.at > NAMING_WINDOW) {
    lib.naming = null; save();
    if (n.done.length) hooks.toast(`${hooks.name()} named ${n.done.length} of ${n.keys.length} documents.`);
  }
  const left = unnamed().length;
  const scanning = !(lib.scan.mainDone && lib.scan.topicsDone);
  box.hidden = !lib.naming && (!left || scanning);
  if (box.hidden) return;
  const b = $('libNameBtn');
  if (lib.naming) {
    const { done, keys } = lib.naming;
    $('libNameTitle').textContent = `Waiting for ${hooks.name()}`;
    $('libNameText').textContent = done.length ? `${done.length} of ${keys.length} named so far.` : `${hooks.name()} is opening ${keys.length} ${keys.length === 1 ? 'file' : 'files'}. Names fill in here when it replies.`;
    b.textContent = 'Stop';
  } else {
    $('libNameTitle').textContent = 'Get the real names';
    $('libNameText').textContent = `${left} ${left === 1 ? 'document has' : 'documents have'} a guessed name. ${hooks.name()} can open ${left > 30 ? 'the newest 30' : left === 1 ? 'it' : 'them'} and send back each title and what it's about. This sends one message in your chat.`;
    b.textContent = `Ask ${hooks.name()}`;
  }
}

export function initLibrary(h) {
  hooks = { ...hooks, ...h };
  prune();
  upgrade();
  for (const e of Object.values(lib.items)) if (e.ask && weakAsk(e.ask)) e.ask = '';
  save();
  $('libraryBtn').addEventListener('click', (e) => { e.stopPropagation(); libraryOpen() ? closeLibrary() : openLibrary(); });
  $('libClose').addEventListener('click', closeLibrary);
  $('libExpand').addEventListener('click', openFull);
  $('libFullBack').addEventListener('click', closeFull);
  $('libSearch').addEventListener('input', (e) => { view.query = e.target.value.trim(); render(); });
  $('libFullSearch').addEventListener('input', (e) => { view.query = e.target.value.trim(); render(); });
  $('libExport').addEventListener('click', exportIndex);
  $('libFullExport').addEventListener('click', exportIndex);
  $('libScanBtn').addEventListener('click', () => { if (scan.running) { scan.paused = true; } else runScan(); });
  $('libNameBtn').addEventListener('click', () => {
    if (lib.naming) { lib.naming = null; save(); render(); } else askForNames();
  });
  wireList($('library'));
  wireList($('libFull'));
  $('libPop').addEventListener('click', (e) => { const b = e.target.closest('[data-pop]'); if (!b) return; if (b.dataset.pop === 'save') popSave?.(); else closePop(); });
  $('libPop').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); popSave?.(); } });
  document.addEventListener('mousedown', (e) => {
    if (!$('libMenu').hidden && !$('libMenu').contains(e.target)) closeMenu();
    if (!$('libPop').hidden && !$('libPop').contains(e.target) && !$('libMenu').contains(e.target)) closePop();
  });
  addEventListener('resize', () => { if (libraryOpen()) document.body.classList.toggle('wide', innerWidth >= 980); });
  requestAnimationFrame(() => {
    mount($('libScanChicory'), { mood: 'search', framing: 'full' });
    mount($('libEmptyChicory'), { mood: 'browse', framing: 'full' });
  });
  render();
}

// When the app connects: pick up the files Instinct made, and finish a look back left part-way.
export function onConnected() {
  lastFiles = Date.now();
  refreshFiles();
  if (lib.scan.started && !(lib.scan.mainDone && lib.scan.topicsDone)) setTimeout(runScan, 4000);
}
