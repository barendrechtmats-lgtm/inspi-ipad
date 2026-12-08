// INSPI for iPad — the same library as the Mac app, read from and saved to GitHub directly.
// The library is branch `marketing` of the private repo INKO: data/<library>/<folders…>/<item>/item.json.
// This page never runs on a server of its own: it talks to api.github.com with a token kept on the iPad,
// and sw.js keeps the app and every file it has shown, so it opens offline too.
import { I, KIND } from './icons.js';
import { art, ORIGINS, docIcon, folderIcon } from './art.js';

const DEFAULTS = { owner: 'barendrechtmats-lgtm', repo: 'INKO', branch: 'marketing', who: 'Mats', role: 'mats' };
const ROLES = {
  mats: { label: 'Mats — everything except Marketing', canEdit: (lib) => lib !== 'Marketing' },
  marketing: { label: 'Marketing — only the Marketing library', canEdit: (lib) => lib === 'Marketing' },
  viewer: { label: 'View only — change nothing', canEdit: () => false },
};
const LIB_TINT = { animations: '#d97757', skills: '#6a9bcc', inspiration: '#788c5d', marketing: '#c46686' };
const MAX_FILE = 95 * 1024 * 1024;
const TEXT_EXT = /\.(md|txt|js|mjs|ts|json|css|swift|py|sh|yml|yaml|csv|xml|html?)$/i;
const S = { cfg: null, snap: null, libs: [], nodes: new Map(), items: [], byKey: new Map(), sync: { at: null, ok: null, note: '', busy: false }, view: 'folders', list: [], limit: 120 };

// ---------- small helpers ----------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const encPath = (p) => String(p).split('/').map(encodeURIComponent).join('/');
const blobUrl = (sha, name) => `b/${sha}/${encodeURIComponent(name || 'file')}`;
const commitUrl = (path) => `v/${S.snap.commit}/${encPath(path)}`;
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kindOf = (k) => KIND[k] || KIND.file;
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u || ''; } };
const canEditLib = (lib) => !!S.cfg && (ROLES[S.cfg.role] || ROLES.viewer).canEdit(lib);
const libOf = (key) => String(key || '').split('/')[0];
function timeAgo(iso) {
  if (!iso) return 'never';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
function fmtBytes(n) { if (!n) return '—'; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return `${n.toFixed(n < 10 && i ? 1 : 0)} ${u[i]}`; }
function fmtDur(s) { if (!s) return ''; s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function greeting() { const x = new Date().getHours(); return x < 5 ? 'Good evening' : x < 12 ? 'Good morning' : x < 18 ? 'Good afternoon' : 'Good evening'; }
async function pool(list, n, fn) {
  const out = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); } }));
  return out;
}

// ---------- storage on this iPad (IndexedDB; sw.js reads "cfg" from the same place) ----------
let dbp = null;
function db() {
  dbp = dbp || new Promise((res, rej) => {
    const r = indexedDB.open('inspi', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function kvGet(k) {
  try { const d = await db(); return await new Promise((res) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }); } catch { return undefined; }
}
async function kvSet(k, v) {
  const d = await db();
  await new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); v === undefined ? t.objectStore('kv').delete(k) : t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); });
}
async function saveCfg(cfg) {
  S.cfg = cfg;
  await kvSet('cfg', cfg || undefined);
  navigator.serviceWorker?.controller?.postMessage({ type: 'cfg', cfg });
}

// ---------- GitHub ----------
class Offline extends Error {}
async function gh(path, { method = 'GET', body, raw = false, cfg = S.cfg } = {}) {
  let r;
  try {
    r = await fetch(`${cfg.api || 'https://api.github.com'}/repos/${cfg.owner}/${cfg.repo}${path ? '/' + path : ''}`, {
      method,
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new Offline('No connection to GitHub.'); }
  if (!r.ok) {
    let msg = '';
    try { msg = (await r.json()).message || ''; } catch {}
    const e = new Error(r.status === 401 ? 'GitHub refused the token: it may have expired. Connect again in Settings.'
      : r.status === 403 || r.status === 404 ? `GitHub said no (${r.status}${msg ? ': ' + msg : ''}). Check that the token can ${method === 'GET' ? 'read' : 'write'} ${cfg.repo}'s contents.`
      : `GitHub answered ${r.status}${msg ? ': ' + msg : ''}`);
    e.status = r.status;
    throw e;
  }
  return raw ? r.text() : r.json();
}
async function treeOf(commitSha) {
  const c = await gh(`git/commits/${commitSha}`);
  const t = await gh(`git/trees/${c.tree.sha}?recursive=1`);
  if (t.truncated) throw new Error('The library is too big for one GitHub tree request.');
  return { tree: c.tree.sha, files: t.tree.filter((e) => e.type === 'blob' && e.path.startsWith('data/')).map((e) => [e.path, e.sha, e.size || 0]) };
}
const isMetaFile = (p) => /(^|\/)(item|folder|library)\.json$/.test(p);

// Bring the library up to date: one request when nothing changed, then only the JSON files that did.
async function pull() {
  const ref = await gh(`git/ref/heads/${S.cfg.branch}`);
  const head = ref.object.sha;
  if (S.snap && S.snap.commit === head) return false;
  const { files } = await treeOf(head);
  const old = S.snap?.metas || {};
  const metas = {};
  const need = [];
  for (const [p, sha] of files) if (isMetaFile(p)) { if (old[sha] !== undefined) metas[sha] = old[sha]; else need.push(sha); }
  await pool([...new Set(need)], 8, async (sha) => {
    try { metas[sha] = JSON.parse(await gh(`git/blobs/${sha}`, { raw: true })); } catch (e) { if (e instanceof Offline) throw e; metas[sha] = null; }
  });
  S.snap = { commit: head, files, metas, at: new Date().toISOString() };
  await kvSet('snap', S.snap);
  buildModel();
  return true;
}

// ---------- saving: one commit per change, made with the Git Data API ----------
function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const textBytes = (t) => new TextEncoder().encode(t);
const jsonText = (obj) => JSON.stringify(obj, null, 2) + '\n';
// changes: [{ path, b64 }] to write, [{ path, del: true }] to remove, [{ dir, delDir: true }] to remove a folder.
async function commitChanges(changes, message) {
  const blobs = {};
  for (const c of changes) if (c.b64 != null && !blobs[c.path]) blobs[c.path] = (await gh('git/blobs', { method: 'POST', body: { content: c.b64, encoding: 'base64' } })).sha;
  for (let attempt = 0; attempt < 5; attempt++) {
    const head = (await gh(`git/ref/heads/${S.cfg.branch}`)).object.sha;
    const { tree, files } = head === S.snap?.commit ? { tree: (await gh(`git/commits/${head}`)).tree.sha, files: S.snap.files } : await treeOf(head);
    const have = new Set(files.map((f) => f[0]));
    const entries = [];
    for (const c of changes) {
      if (c.b64 != null) entries.push({ path: c.path, mode: '100644', type: 'blob', sha: blobs[c.path] });
      else if (c.del && have.has(c.path)) entries.push({ path: c.path, mode: '100644', type: 'blob', sha: null });
      else if (c.delDir) for (const p of have) if (p.startsWith(c.dir + '/')) entries.push({ path: p, mode: '100644', type: 'blob', sha: null });
    }
    if (!entries.length) return null;
    const t = await gh('git/trees', { method: 'POST', body: { base_tree: tree, tree: entries } });
    const c = await gh('git/commits', { method: 'POST', body: { message, tree: t.sha, parents: [head] } });
    try {
      await gh(`git/refs/heads/${S.cfg.branch}`, { method: 'PATCH', body: { sha: c.sha, force: false } });
      return c.sha;
    } catch (e) {
      if (e.status !== 422) throw e; // someone else pushed meanwhile: build the commit again on top of theirs
      await sleep(600 * (attempt + 1));
    }
  }
  throw new Error('The library kept changing on GitHub while saving. Try again.');
}
// Saves now, or keeps the change on the iPad and sends it at the next sync when offline.
async function save(changes, message, { quiet = false } = {}) {
  try {
    await commitChanges(changes, message);
    await pullAndRender();
    if (!quiet) toast('Saved and synced');
    return true;
  } catch (e) {
    if (e instanceof Offline) {
      const pending = (await kvGet('pending')) || [];
      pending.push({ changes, message, at: new Date().toISOString() });
      await kvSet('pending', pending);
      toast('Offline: saved on this iPad, it will sync when GitHub is reachable');
      updateSyncRow();
      return true;
    }
    toast(e.message, { bad: true });
    return false;
  }
}
async function sendPending() {
  let pending = (await kvGet('pending')) || [];
  while (pending.length) {
    await commitChanges(pending[0].changes, pending[0].message);
    pending = pending.slice(1);
    await kvSet('pending', pending);
  }
}
let syncing = null;
function sync({ quiet = true } = {}) {
  if (!S.cfg?.token) return Promise.resolve();
  if (syncing) return syncing;
  S.sync.busy = true; updateSyncRow();
  syncing = (async () => {
    try {
      await sendPending();
      const changed = await pull();
      Object.assign(S.sync, { at: new Date().toISOString(), ok: true, note: '' });
      if (changed) render({ soft: true });
      if (!quiet) toast(changed ? 'Synced: the library is up to date' : 'Already up to date');
    } catch (e) {
      Object.assign(S.sync, { at: new Date().toISOString(), ok: false, note: e.message });
      if (!quiet) toast(e.message, { bad: true });
    } finally {
      S.sync.busy = false; syncing = null; updateSyncRow();
    }
  })();
  return syncing;
}
async function pullAndRender() { if (await pull()) render({ soft: true }); Object.assign(S.sync, { at: new Date().toISOString(), ok: true, note: '' }); updateSyncRow(); }

// ---------- the model: folders and items from the file list ----------
function buildModel() {
  const { files, metas } = S.snap;
  const hidden = (p) => p.split('/').some((s) => s.startsWith('.') || s.startsWith('_'));
  const meta = (p) => { const f = byPath.get(p); return f ? metas[f[1]] || {} : {}; };
  const byPath = new Map(files.map((f) => [f[0], f]));
  const itemDirs = new Set(files.filter((f) => f[0].endsWith('/item.json') && !hidden(f[0].slice(5))).map((f) => f[0].slice(0, -10)));
  const nodes = new Map();
  const node = (lib, rel) => {
    const key = rel ? `${lib}/${rel}` : lib;
    let n = nodes.get(key);
    if (!n) {
      n = { name: rel ? rel.split('/').pop() : lib, lib, path: rel, key, folders: [], items: [], meta: meta(`data/${key}/folder.json`), count: 0 };
      nodes.set(key, n);
      if (rel) node(lib, rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '').folders.push(n);
    }
    return n;
  };
  const items = new Map();
  for (const dir of [...itemDirs].sort()) {
    const key = dir.slice(5);
    const lib = libOf(key);
    const rel = key.slice(lib.length + 1);
    if (!rel) continue;
    const m = meta(`${dir}/item.json`);
    if (!m || typeof m !== 'object') continue;
    const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    const it = { ...m, key, lib, path: rel, folder, dir, name: m.name || rel.split('/').pop(), files: [], thumb: null, preview: null, sha: byPath.get(`${dir}/item.json`)[1] };
    items.set(dir, it);
    node(lib, folder).items.push(it);
  }
  for (const [p, sha, size] of files) {
    const rest = p.slice(5);
    if (hidden(rest)) continue;
    const parts = rest.split('/');
    if (parts.length < 2) continue;
    let owner = null;
    for (let i = 2; i < parts.length; i++) { const d = 'data/' + parts.slice(0, i).join('/'); if (itemDirs.has(d)) { owner = items.get(d); break; } }
    if (owner) {
      const name = p.slice(owner.dir.length + 1);
      if (name === 'thumb.jpg') owner.thumb = sha;
      else if (name === 'preview.jpg') owner.preview = sha;
      else if (name !== 'item.json') owner.files.push({ name, sha, size });
    } else {
      node(parts[0], parts.slice(1, -1).join('/'));
    }
  }
  const order = (n) => {
    const o = n.meta.order || [];
    const rank = (x) => { const i = o.indexOf(x); return i === -1 ? 1e6 : i; };
    n.folders.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    n.items.sort((a, b) => String(b.added || '').localeCompare(String(a.added || '')));
    n.folders.forEach(order);
    n.count = n.items.length + n.folders.reduce((s, f) => s + f.count, 0);
  };
  S.libs = [...nodes.values()].filter((n) => !n.path).map((root) => {
    const lm = meta(`data/${root.lib}/library.json`);
    order(root);
    return { id: root.lib, title: lm.title || root.lib, kind: lm.kind || 'gallery', description: lm.description || '', art: lm.art || 'default', order: lm.order ?? 99, root };
  }).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  S.nodes = nodes;
  S.items = [...items.values()];
  S.byKey = new Map(S.items.map((it) => [it.key, it]));
}
const libById = (id) => S.libs.find((l) => l.id === id);
const allItems = (n) => [...n.items, ...n.folders.flatMap(allItems)];

// ---------- routing ----------
function route() {
  const hsh = decodeURIComponent(location.hash.slice(1));
  if (hsh.startsWith('/l/')) return { page: 'folder', path: hsh.slice(3) };
  if (hsh === '/search') return { page: 'search' };
  return { page: 'home' };
}
const go = (path) => { location.hash = path ? '#/l/' + encPath(path) : '#/'; };

// ---------- rendering ----------
function render({ soft = false } = {}) {
  if (!S.snap) return;
  const r = route();
  S.route = r;
  renderSidebar();
  renderTopbar();
  const view = $('view');
  const top = view.scrollTop;
  if (r.page === 'search') renderSearch();
  else if (r.page === 'folder' && S.nodes.has(r.path)) renderFolder(r.path);
  else renderHome();
  if (soft) view.scrollTop = top;
}

function syncText() {
  if (S.sync.busy) return ['Syncing…', 'Talking to GitHub'];
  if (S.sync.ok === false) return ['Sync failed — tap to retry', S.sync.note];
  return [`Synced ${timeAgo(S.sync.at || S.snap?.at)}`, `${S.cfg?.who || ''} · ${S.cfg?.repo || ''}/${S.cfg?.branch || ''}`];
}
async function updateSyncRow() {
  const row = document.querySelector('.sync-row');
  if (!row) return;
  const [a, b] = syncText();
  const pending = ((await kvGet('pending')) || []).length;
  row.className = 'sync-row' + (S.sync.busy ? ' busy' : '') + (S.sync.ok === false ? ' bad' : '');
  row.querySelector('.sync-main').textContent = a;
  row.querySelector('.sync-sub').textContent = pending ? `${pending} change${pending === 1 ? '' : 's'} waiting to be sent` : b;
}

function renderSidebar() {
  const r = S.route;
  const cur = r.page === 'folder' ? r.path : '';
  const tree = (n, depth) => {
    if (!n.folders.length || depth > 4) return '';
    return `<div class="nav-sub">${n.folders.map((f) => `
      <button class="nav-row${cur === f.key ? ' on' : ''}" data-go="${esc(f.key)}">${folderIcon(18)}<span>${esc(f.name)}</span><span class="count">${f.count}</span></button>
      ${cur === f.key || cur.startsWith(f.key + '/') ? tree(f, depth + 1) : ''}`).join('')}</div>`;
  };
  $('sidebar').innerHTML = `
    <div class="brand"><span class="brand-mark">${I.spark}</span>INSPI</div>
    <nav class="nav">
      <button class="nav-row${r.page === 'home' ? ' on' : ''}" data-go="">${I.home}<span>Home</span></button>
      <button class="nav-row${r.page === 'search' ? ' on' : ''}" data-search>${I.search}<span>Search</span></button>
      <div class="nav-label">Libraries</div>
      ${S.libs.map((l) => `
        <button class="nav-row${cur === l.id ? ' on' : ''}" data-go="${esc(l.id)}">
          <span class="lib-dot" style="background:${LIB_TINT[l.art] || 'var(--text-3)'}"></span><span>${esc(l.title)}</span>
          ${canEditLib(l.id) ? '' : `<span class="lock" title="View only on this iPad">${lockSvg}</span>`}
          <span class="count">${l.root.count}</span></button>
        ${cur === l.id || cur.startsWith(l.id + '/') ? tree(l.root, 0) : ''}`).join('')}
    </nav>
    <div class="side-foot">
      <button class="sync-row" data-sync>${I.refresh}<span><div class="sync-main"></div><div class="sync-sub"></div></span></button>
      <button class="nav-row" data-settings>${I.info}<span>Settings</span></button>
    </div>`;
  updateSyncRow();
}
const lockSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>';

function renderTopbar() {
  const r = S.route;
  let crumbs = '<span class="crumb">Home</span>';
  let right = '';
  if (r.page === 'search') crumbs = '<span class="crumb">Search</span>';
  if (r.page === 'folder' && S.nodes.has(r.path)) {
    const parts = r.path.split('/');
    crumbs = parts.map((p, i) => {
      const key = parts.slice(0, i + 1).join('/');
      const label = i === 0 ? libById(p)?.title || p : p;
      return `${i ? `<span class="crumb-sep">${I.chevR}</span>` : ''}<button class="crumb" data-go="${esc(key)}">${esc(label)}</button>`;
    }).join('');
    const n = S.nodes.get(r.path);
    if (n.folders.length) right += `<div class="seg"><button class="${S.view === 'folders' ? 'on' : ''}" data-view="folders">Folders</button><button class="${S.view === 'all' ? 'on' : ''}" data-view="all">Everything</button></div>`;
    if (canEditLib(libOf(r.path))) right += `<button class="btn primary" data-add>${I.plus}<span>Add</span></button>`;
  }
  $('topbar').innerHTML = `
    <button class="icon-btn only-narrow" data-menu aria-label="Libraries">${I.sidebar}</button>
    <div class="crumbs">${crumbs}</div>${right}
    <button class="icon-btn" data-sync aria-label="Sync now">${I.refresh}</button>`;
}

function renderHome() {
  const total = S.items.length;
  const recent = S.items.filter((it) => it.kind !== 'skill').sort((a, b) => String(b.added || '').localeCompare(String(a.added || ''))).slice(0, 12);
  S.list = recent;
  $('view').innerHTML = `
    <h1 class="hello">${greeting()}, ${esc(S.cfg.who)}</h1>
    <p class="lede">${total} things in ${S.libs.length} libraries, straight from GitHub.</p>
    <div class="libs">${S.libs.map((l) => `
      <button class="lib-card" data-go="${esc(l.id)}">
        <div class="lib-art">${art(l.art)}</div>
        <div class="lib-body">
          <div class="lib-title">${esc(l.title)}${canEditLib(l.id) ? '' : `<span class="lock">${lockSvg}</span>`}<span class="n">${l.root.count}</span></div>
          <div class="lib-desc">${esc(l.description)}</div>
        </div>
      </button>`).join('')}</div>
    ${recent.length ? `<div class="section-title">${I.clock}Recently added</div><div class="grid">${recent.map((it) => card(it, true)).join('')}</div>` : ''}`;
}

function card(it, showWhere = false) {
  const k = kindOf(it.kind);
  const meta = it.kind === 'website' ? host(it.url) : it.kind === 'video' && it.duration ? `Video · ${fmtDur(it.duration)}` : k.label;
  const where = showWhere ? ` · ${it.folder ? it.folder.split('/').pop() : libById(it.lib)?.title || it.lib}` : '';
  const pic = it.thumb || it.preview;
  return `<button class="card" data-open="${esc(it.key)}">
    <div class="card-media">${pic ? `<img loading="lazy" decoding="async" alt="" src="${blobUrl(pic, 'thumb.jpg')}">` : `<div class="card-ph"><div>${k.icon}${esc(it.kind === 'website' ? host(it.url) : 'No preview yet')}</div></div>`}
      <span class="card-badge">${k.icon}${esc(k.label)}</span></div>
    <div class="card-title">${esc(it.name)}</div>
    <div class="card-meta">${esc(meta + where)}</div>
  </button>`;
}
function fileRow(it, showWhere) {
  return `<button class="file-row" data-open="${esc(it.key)}">
    ${docIcon(it.origin, 32, it.installed === false)}
    <span><div class="name">${esc(it.name)}</div><div class="sub">${esc(it.summary || it.description || '')}</div>
    ${showWhere ? `<div class="where">${esc(it.folder || libById(it.lib)?.title || '')}</div>` : ''}</span>
  </button>`;
}
function folderTile(f) {
  return `<button class="folder-tile" data-go="${esc(f.key)}">${folderIcon(30, 'var(--clay)')}<span><div class="name">${esc(f.name)}</div><div class="sub">${f.count} item${f.count === 1 ? '' : 's'}</div></span></button>`;
}

function renderFolder(path) {
  const n = S.nodes.get(path);
  const lib = libById(n.lib);
  const everything = S.view === 'all' && n.folders.length;
  const items = everything ? allItems(n).sort((a, b) => String(b.added || '').localeCompare(String(a.added || ''))) : n.items;
  S.list = items;
  const isFiles = lib?.kind === 'files';
  const shown = items.slice(0, S.limit);
  let legend = '';
  if (isFiles) {
    const counts = {};
    for (const it of allItems(n)) counts[it.origin || 'community'] = (counts[it.origin || 'community'] || 0) + 1;
    legend = `<div class="origins">${Object.entries(ORIGINS).map(([k, o]) => `<span><i style="background:${o.color}"></i>${o.label} ${counts[k] || 0}</span>`).join('')}<span><i style="border:1.5px dashed var(--text-3)"></i>Dashed = not installed</span></div>`;
  }
  $('view').innerHTML = `
    ${!n.path ? `<h1 class="hello">${esc(lib?.title || n.name)}</h1><p class="lede">${esc(lib?.description || '')}${canEditLib(n.lib) ? '' : ' View only on this iPad.'}</p>` : ''}
    ${legend}
    ${!everything && n.folders.length ? `<div class="folders">${n.folders.map(folderTile).join('')}</div>` : ''}
    ${items.length ? (isFiles ? `<div class="files">${shown.map((it) => fileRow(it, everything)).join('')}</div>` : `<div class="grid">${shown.map((it) => card(it, everything)).join('')}</div>`)
      : !n.folders.length ? `<div class="empty">Nothing here yet.${canEditLib(n.lib) ? ' Tap <b>Add</b> to put a link, photo or file here.' : ''}</div>` : ''}
    ${items.length > shown.length ? `<button class="btn more-btn" data-more>Show ${Math.min(120, items.length - shown.length)} more</button>` : ''}`;
}

function renderSearch() {
  const prev = document.querySelector('#q')?.value || S.q || '';
  $('view').innerHTML = `<label class="search-box">${I.search}<input id="q" type="search" placeholder="Search names, descriptions, tags, links" value="${esc(prev)}" autocomplete="off" autocapitalize="off"></label><div id="results"></div>`;
  const input = $('q');
  const run = () => {
    S.q = input.value;
    const words = S.q.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = (it) => [it.name, it.description, it.summary, it.url, it.skillName, it.folder, ...(Array.isArray(it.tags) ? it.tags : [])].join(' ').toLowerCase();
    const hits = words.length ? S.items.filter((it) => { const t = hay(it); return words.every((w) => t.includes(w)); }) : [];
    S.list = hits;
    const skills = hits.filter((it) => it.kind === 'skill');
    const rest = hits.filter((it) => it.kind !== 'skill');
    $('results').innerHTML = !words.length ? '<p class="lede">Type to search every library.</p>' : !hits.length ? '<div class="empty">Nothing matches.</div>'
      : `${rest.length ? `<div class="grid">${rest.slice(0, 120).map((it) => card(it, true)).join('')}</div>` : ''}
         ${skills.length ? `<div class="section-title">Skills</div><div class="files">${skills.slice(0, 120).map((it) => fileRow(it, true)).join('')}</div>` : ''}`;
  };
  input.addEventListener('input', run);
  run();
  if (!prev) setTimeout(() => input.focus(), 50);
}

// ---------- the item sheet ----------
let current = null;
function openItem(key) {
  const it = S.byKey.get(key);
  if (!it) return;
  current = { key, dirty: {}, timer: null };
  const k = kindOf(it.kind);
  const editable = canEditLib(it.lib);
  const entry = it.files.find((f) => f.name === it.entry);
  const ro = editable ? '' : 'readonly';
  const idx = S.list.findIndex((x) => x.key === key);
  const modal = h(`<div class="modal"><div class="sheet">
    <div class="stage"><div class="stage-media" id="stage"></div><div class="stage-bar" id="stage-bar"></div></div>
    <div class="side">
      <div class="side-head">
        <span class="kind">${k.icon}${esc(k.label)}</span>
        ${S.list.length > 1 && idx !== -1 ? `<button class="icon-btn" data-step="-1" aria-label="Previous">${I.chevL}</button><button class="icon-btn" data-step="1" aria-label="Next">${I.chevR}</button>` : ''}
        <button class="icon-btn" data-close aria-label="Close">${I.x}</button>
      </div>
      <div class="field"><textarea class="title-input" rows="2" data-f="name" ${ro} aria-label="Name">${esc(it.name)}</textarea></div>
      <div class="field"><label>Description</label><textarea data-f="description" ${ro} placeholder="${editable ? 'What it is, for what, when.' : ''}">${esc(it.description || '')}</textarea></div>
      <div class="field"><label>Tags</label><input data-f="tags" ${ro} value="${esc((Array.isArray(it.tags) ? it.tags : []).join(', '))}" placeholder="${editable ? 'ad, instagram, inko' : ''}" autocapitalize="off"></div>
      ${it.kind === 'website' ? `<div class="field"><label>Link</label><input data-f="url" ${ro} value="${esc(it.url || '')}" autocapitalize="off" inputmode="url"></div>` : ''}
      <dl class="facts">
        <dt>Where</dt><dd>${esc([libById(it.lib)?.title || it.lib, ...it.folder.split('/').filter(Boolean)].join(' › '))}</dd>
        <dt>Added</dt><dd>${fmtDate(it.added)}</dd>
        ${it.kind === 'skill' ? `<dt>Origin</dt><dd>${esc((ORIGINS[it.origin] || {}).label || it.origin || '—')}${it.author ? ' · ' + esc(it.author) : ''}</dd><dt>Installed</dt><dd>${it.installed ? esc(it.scope || 'yes') : 'no'}</dd>` : ''}
        ${it.duration ? `<dt>Length</dt><dd>${fmtDur(it.duration)}</dd>` : ''}
        ${entry ? `<dt>Size</dt><dd>${fmtBytes(entry.size)}</dd>` : ''}
      </dl>
      ${it.files.length > 1 || (it.files.length && !entry) ? `<div class="field"><label>Files</label><div class="files-list">${it.files.slice(0, 60).map((f) => `<button data-file="${esc(f.name)}">${I.file}<span>${esc(f.name)}</span><span>${fmtBytes(f.size)}</span></button>`).join('')}</div></div>` : ''}
      <p class="note">${editable ? 'Changes save and sync by themselves a moment after you stop typing.' : `View only: ${esc(libById(it.lib)?.title || it.lib)} is changed from ${it.lib === 'Marketing' ? 'the Windows laptop' : "Mats's Mac"}.`}</p>
      ${editable ? `<div class="dlg-actions" style="justify-content:flex-start"><button class="btn danger" data-delete>${I.trash}<span>Delete</span></button></div>` : ''}
    </div></div></div>`);
  showModal(modal);
  showStage(it);
  modal.addEventListener('input', (e) => {
    const f = e.target.dataset.f;
    if (!f || !editable) return;
    current.dirty[f] = e.target.value;
    clearTimeout(current.timer);
    current.timer = setTimeout(flushEdits, 1500);
  });
  modal.addEventListener('click', async (e) => {
    if (e.target === modal || e.target.closest('[data-close]')) return closeModal();
    const step = e.target.closest('[data-step]');
    if (step) { const next = S.list[(idx + Number(step.dataset.step) + S.list.length) % S.list.length]; await flushEdits(); closeModal(true); openItem(next.key); return; }
    const file = e.target.closest('[data-file]');
    if (file) return showFile(it, it.files.find((f) => f.name === file.dataset.file));
    if (e.target.closest('[data-delete]')) return deleteItem(it);
  });
}
function showModal(el) { $('layer-modal').replaceChildren(el); document.addEventListener('keydown', escClose); }
function escClose(e) { if (e.key === 'Escape') closeModal(); }
async function closeModal(instant) {
  document.removeEventListener('keydown', escClose);
  if (current) await flushEdits();
  current = null;
  $('layer-modal').replaceChildren();
  document.querySelector('.full')?.remove();
}
async function flushEdits() {
  if (!current || !Object.keys(current.dirty).length) return;
  clearTimeout(current.timer);
  const it = S.byKey.get(current.key);
  const patch = current.dirty;
  current.dirty = {};
  if (!it) return;
  const m = { ...(S.snap.metas[it.sha] || {}) };
  if ('name' in patch) { m.name = patch.name.replace(/\s*\n\s*/g, ' ').trim() || it.name; delete m.autoName; }
  if ('description' in patch) m.description = patch.description.trim();
  if ('tags' in patch) m.tags = patch.tags.split(',').map((t) => t.trim()).filter(Boolean);
  if ('url' in patch) m.url = patch.url.trim();
  Object.assign(it, m);
  await save([{ path: `${it.dir}/item.json`, b64: toB64(textBytes(jsonText(m))) }], `INSPI (${S.cfg.who}, iPad): edit ${it.name}`, { quiet: true });
}

function stageBar(buttons) { $('stage-bar').innerHTML = buttons.join(''); $('stage-bar').hidden = !buttons.length; }
function picture(it) {
  const pic = it.preview || it.thumb;
  return pic ? `<img alt="" src="${blobUrl(pic, it.preview ? 'preview.jpg' : 'thumb.jpg')}">` : `<div class="stage-ph">${kindOf(it.kind).icon}<div>No preview yet${it.kind === 'website' ? ' — the Mac makes one the next time INSPI opens there' : ''}</div></div>`;
}
function showStage(it) {
  const stage = $('stage');
  const entry = it.files.find((f) => f.name === it.entry);
  const btn = (attr, icon, label, primary) => `<button class="btn${primary ? ' primary' : ''}" ${attr}>${icon}<span>${label}</span></button>`;
  if (it.kind === 'video' && entry) {
    const poster = it.preview || it.thumb;
    stage.innerHTML = `<video controls playsinline preload="metadata" ${poster ? `poster="${blobUrl(poster, 'preview.jpg')}"` : ''} src="${blobUrl(entry.sha, entry.name)}"></video>`;
    stageBar([`<span class="note" style="align-self:center">${fmtBytes(entry.size)} · the first play downloads it, then it stays on this iPad</span>`]);
    return;
  }
  if ((it.kind === 'image' || it.kind === 'gif') && entry) { stage.innerHTML = `<img alt="" src="${blobUrl(entry.sha, entry.name)}">`; stageBar([]); return; }
  if (it.kind === 'skill' || it.kind === 'note') {
    const doc = it.files.find((f) => /^SKILL\.md$/i.test(f.name)) || it.files.find((f) => f.name === it.entry) || it.files.find((f) => /\.md$/i.test(f.name));
    if (doc) return showFile(it, doc);
    stage.innerHTML = `<div class="doc"><h1>${esc(it.name)}</h1><p>${esc(it.description || it.summary || '')}</p><p class="note">${esc(it.scope || '')}${it.source ? ' · ' + esc(it.source) : ''}</p></div>`;
    stageBar([]);
    return;
  }
  stage.innerHTML = picture(it);
  const bar = [];
  if (it.kind === 'website' && it.url) bar.push(`<a class="btn primary" href="${esc(it.url)}" target="_blank" rel="noopener">${I.ext}<span>Open ${esc(host(it.url))}</span></a>`);
  if (it.kind === 'html' && entry) bar.push(btn('data-play', I.play, 'Play', true), btn('data-full', I.max, 'Full screen'));
  if ((it.kind === 'project' || it.kind === 'swiftui') && entry) bar.push(btn('data-code', I.code, `Show ${esc(entry.name)}`));
  stageBar(bar);
  $('stage-bar').onclick = (e) => {
    if (e.target.closest('[data-play]')) stage.innerHTML = `<iframe src="${commitUrl(`${it.dir}/${entry.name}`)}" allow="autoplay; fullscreen" title="${esc(it.name)}"></iframe>`;
    if (e.target.closest('[data-full]')) fullScreen(`<iframe src="${commitUrl(`${it.dir}/${entry.name}`)}" allow="autoplay; fullscreen" title="${esc(it.name)}"></iframe>`);
    if (e.target.closest('[data-code]')) showFile(it, entry);
  };
}
async function showFile(it, f) {
  if (!f) return;
  const stage = $('stage');
  const url = blobUrl(f.sha, f.name.split('/').pop());
  if (/\.(png|jpe?g|gif|webp|svg)$/i.test(f.name)) { stage.innerHTML = `<img alt="" src="${url}">`; stageBar([]); return; }
  if (/\.(mp4|mov|m4v|webm)$/i.test(f.name)) { stage.innerHTML = `<video controls playsinline src="${url}"></video>`; stageBar([]); return; }
  if (/\.html?$/i.test(f.name)) { stage.innerHTML = `<iframe src="${commitUrl(`${it.dir}/${f.name}`)}" title="${esc(f.name)}"></iframe>`; stageBar([`<button class="btn" data-full2>${I.max}<span>Full screen</span></button>`]); $('stage-bar').onclick = () => fullScreen(`<iframe src="${commitUrl(`${it.dir}/${f.name}`)}"></iframe>`); return; }
  if (!TEXT_EXT.test(f.name)) { stage.innerHTML = `<div class="stage-ph">${I.file}<div>${esc(f.name)} · ${fmtBytes(f.size)}<br>This kind of file can't be shown on the iPad.</div></div>`; stageBar([]); return; }
  stage.innerHTML = '<div class="stage-ph">Loading…</div>';
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(await r.text());
    const text = await r.text();
    if (!stage.isConnected) return;
    stage.innerHTML = /\.md$/i.test(f.name) ? `<div class="doc">${md(text)}</div>` : `<pre class="code">${esc(text.slice(0, 400000))}</pre>`;
    stageBar([]);
  } catch (e) { stage.innerHTML = `<div class="stage-ph">Couldn't load ${esc(f.name)}: ${esc(e.message)}</div>`; }
}
function fullScreen(inner) {
  const el = h(`<div class="full">${inner}<button class="icon-btn" aria-label="Close">${I.x}</button></div>`);
  el.querySelector('.icon-btn').onclick = () => el.remove();
  document.body.append(el);
}
function md(src) {
  let text = String(src).replace(/\r/g, '');
  text = text.replace(/^---\n[\s\S]*?\n---\n/, '');
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  let out = '', code = null, list = null, para = [];
  const flush = () => { if (para.length) out += `<p>${inline(para.join(' '))}</p>`; para = []; if (list) { out += `</${list}>`; list = null; } };
  for (const line of text.split('\n')) {
    if (code !== null) { if (/^```/.test(line)) { out += `<pre><code>${esc(code)}</code></pre>`; code = null; } else code += line + '\n'; continue; }
    if (/^```/.test(line)) { flush(); code = ''; continue; }
    const hd = line.match(/^(#{1,4})\s+(.*)/);
    if (hd) { flush(); out += `<h${hd[1].length}>${inline(hd[2])}</h${hd[1].length}>`; continue; }
    const li = line.match(/^\s*([-*+]|\d+\.)\s+(.*)/);
    if (li) { if (para.length) { out += `<p>${inline(para.join(' '))}</p>`; para = []; } const want = /\d/.test(li[1]) ? 'ol' : 'ul'; if (list !== want) { if (list) out += `</${list}>`; out += `<${want}>`; list = want; } out += `<li>${inline(li[2])}</li>`; continue; }
    if (!line.trim()) { flush(); continue; }
    if (list) { out += `</${list}>`; list = null; }
    para.push(line.trim());
  }
  if (code !== null) out += `<pre><code>${esc(code)}</code></pre>`;
  flush();
  return out;
}

// ---------- adding ----------
function safeName(name) {
  let s = String(name || 'Untitled').replace(/[\/\\:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
  s = s.replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s)) s = '_' + s;
  return s || 'Untitled';
}
const prettyName = (stem) => String(stem).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\w/, (c) => c.toUpperCase());
function normalizeUrl(input) {
  let s = String(input || '').trim().replace(/[),.;]+$/, '');
  if (!/^[a-z]+:\/\//i.test(s)) s = 'https://' + s;
  const u = new URL(s);
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (/^(clicks?|slide|page|utm_.*|ref|fbclid|gclid|mc_[a-z]+|si)$/i.test(k)) u.searchParams.delete(k);
  const segs = u.pathname.split('/');
  const last = segs.length - 1 - (segs[segs.length - 1] === '' ? 1 : 0);
  if (last > 0 && /^\d{1,3}$/.test(segs[last]) && segs[last] !== '1') segs[last] = '1';
  u.pathname = segs.join('/');
  return u.toString();
}
function guessSiteName(url) {
  try {
    const u = new URL(url);
    const hst = u.hostname.replace(/^www\./, '');
    const segs = u.pathname.split('/').filter(Boolean).filter((s) => !/^\d+$/.test(s));
    const base = hst.split('.').slice(0, -1).join('.') || hst;
    const title = (s) => s.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return segs.length ? `${title(segs[segs.length - 1])} — ${hst}` : title(base);
  } catch { return url; }
}
function freeDir(parent, base, taken) {
  const used = (d) => taken.has(d) || S.snap.files.some((f) => f[0].startsWith(d + '/'));
  let d = `${parent}/${base}`;
  for (let i = 2; used(d); i++) d = `${parent}/${base} ${i}`;
  taken.add(d);
  return d;
}
function kindOfName(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (['mp4', 'mov', 'webm', 'm4v'].includes(ext)) return 'video';
  if (ext === 'gif') return 'gif';
  if (['png', 'jpg', 'jpeg', 'webp', 'heic', 'svg'].includes(ext)) return 'image';
  if (['html', 'htm'].includes(ext)) return 'html';
  if (['md', 'txt'].includes(ext)) return 'note';
  return 'file';
}
async function thumbFor(file, kind) {
  const draw = (src, w, ht) => {
    const k = Math.min(1, 760 / Math.max(w, ht));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(ht * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8));
  };
  try {
    if (kind === 'image' || kind === 'gif') { const bmp = await createImageBitmap(file); return draw(bmp, bmp.width, bmp.height); }
    if (kind === 'video') {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = URL.createObjectURL(file);
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; setTimeout(rej, 8000); });
      v.currentTime = Math.min(1, (v.duration || 2) / 3);
      await new Promise((res) => { v.onseeked = res; setTimeout(res, 3000); });
      const b = await draw(v, v.videoWidth, v.videoHeight);
      URL.revokeObjectURL(v.src);
      return { blob: b, duration: v.duration, size: [v.videoWidth, v.videoHeight] };
    }
  } catch {}
  return null;
}
function folderChoices(lib, selected) {
  const out = [];
  const walk = (n, depth) => { out.push(`<option value="${esc(n.key)}"${n.key === selected ? ' selected' : ''}>${'  '.repeat(depth)}${esc(depth ? n.name : libById(n.lib)?.title || n.lib)}</option>`); n.folders.forEach((f) => walk(f, depth + 1)); };
  for (const l of S.libs) if (!lib || l.id === lib) if (canEditLib(l.id)) walk(l.root, 0);
  return out.join('');
}
function addDialog() {
  const here = S.route.page === 'folder' && canEditLib(libOf(S.route.path)) ? S.route.path : S.libs.find((l) => canEditLib(l.id))?.id;
  if (!here) return toast('Nothing can be added from this iPad (it is set to view only).', { bad: true });
  const modal = h(`<div class="modal"><div class="sheet narrow"><div class="dlg">
    <h2>Add to INSPI</h2>
    <div class="field"><label>Into</label><select id="add-to">${folderChoices(null, here)}</select></div>
    <div class="field"><label>Links (one per line)</label><textarea id="add-links" rows="3" placeholder="https://…" autocapitalize="off" inputmode="url"></textarea></div>
    <label class="drop">${I.upload}<span>Photos, videos or files from this iPad</span><input id="add-files" type="file" multiple hidden><span class="picked" id="picked">Tap to choose</span></label>
    <div class="field"><label>New folder here (optional)</label><input id="add-folder" placeholder="Folder name"></div>
    <div class="err" id="add-err"></div>
    <div class="dlg-actions"><button class="btn" data-close>Cancel</button><button class="btn primary" id="add-go">${I.plus}<span>Add and sync</span></button></div>
  </div></div></div>`);
  showModal(modal);
  const files = modal.querySelector('#add-files');
  files.onchange = () => { modal.querySelector('#picked').textContent = files.files.length ? `${files.files.length} chosen: ${[...files.files].map((f) => f.name).join(', ')}` : 'Tap to choose'; };
  modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('[data-close]')) closeModal(); });
  modal.querySelector('#add-go').onclick = async (e) => {
    const btn = e.currentTarget;
    const err = modal.querySelector('#add-err');
    err.textContent = '';
    let folderKey = modal.querySelector('#add-to').value;
    const links = modal.querySelector('#add-links').value.split(/\s+/).filter(Boolean);
    const picked = [...files.files];
    const newFolder = modal.querySelector('#add-folder').value.trim();
    if (!links.length && !picked.length && !newFolder) { err.textContent = 'Paste a link, choose a file or name a folder.'; return; }
    const big = picked.find((f) => f.size > MAX_FILE);
    if (big) { err.textContent = `${big.name} is over 95 MB: GitHub can't keep it. Add it from the Mac instead.`; return; }
    btn.disabled = true; btn.querySelector('span').textContent = 'Adding…';
    const changes = [];
    const taken = new Set();
    const added = [];
    try {
      if (newFolder) {
        const d = freeDir(`data/${folderKey}`, safeName(newFolder), taken);
        changes.push({ path: `${d}/folder.json`, b64: toB64(textBytes('{}\n')) });
        folderKey = d.slice(5);
      }
      const lib = libOf(folderKey);
      for (const raw of links) {
        let url;
        try { url = normalizeUrl(raw); } catch { err.textContent = `Not a link: ${raw}`; btn.disabled = false; btn.querySelector('span').textContent = 'Add and sync'; return; }
        const dup = S.items.find((it) => it.lib === lib && it.url === url);
        if (dup) { toast(`Already in INSPI: ${dup.name}`); continue; }
        const label = guessSiteName(url);
        const d = freeDir(`data/${folderKey}`, safeName(label), taken);
        const meta = { name: label, description: '', kind: 'website', url, addedFrom: 'iPad', ...(url !== raw.trim() ? { sourceUrl: raw.trim() } : {}), added: new Date().toISOString(), tags: [], autoName: true };
        changes.push({ path: `${d}/item.json`, b64: toB64(textBytes(jsonText(meta))) });
        added.push(label);
      }
      for (const f of picked) {
        const stem = f.name.replace(/\.[^.]+$/, '');
        const d = freeDir(`data/${folderKey}`, safeName(prettyName(stem)), taken);
        const kind = kindOfName(f.name);
        const entry = safeName(f.name) === 'item.json' ? 'file.json' : safeName(f.name);
        changes.push({ path: `${d}/${entry}`, b64: toB64(new Uint8Array(await f.arrayBuffer())) });
        const th = await thumbFor(f, kind);
        const thumb = th?.blob || (th instanceof Blob ? th : null);
        if (thumb) changes.push({ path: `${d}/thumb.jpg`, b64: toB64(new Uint8Array(await thumb.arrayBuffer())) });
        const meta = { name: prettyName(stem), description: '', kind, entry, addedFrom: 'iPad', added: new Date().toISOString(), tags: [], ...(th?.duration ? { duration: Math.round(th.duration * 10) / 10, size: th.size } : {}) };
        changes.push({ path: `${d}/item.json`, b64: toB64(textBytes(jsonText(meta))) });
        added.push(meta.name);
      }
      if (!changes.length) { closeModal(); return; }
      const what = added.length ? `add ${added.length === 1 ? added[0] : `${added.length} items`}` : `new folder ${newFolder}`;
      if (await save(changes, `INSPI (${S.cfg.who}, iPad): ${what} in ${folderKey}`)) { closeModal(); go(folderKey); }
      else { btn.disabled = false; btn.querySelector('span').textContent = 'Add and sync'; }
    } catch (x) { err.textContent = x.message; btn.disabled = false; btn.querySelector('span').textContent = 'Add and sync'; }
  };
}
function deleteItem(it) {
  const modal = h(`<div class="modal"><div class="sheet narrow"><div class="dlg">
    <h2>Delete “${esc(it.name)}”?</h2>
    <p>It leaves INSPI on every computer at the next sync. GitHub keeps the old version in the branch's history, so it can be brought back from the Mac.</p>
    <div class="dlg-actions"><button class="btn" data-close>Keep it</button><button class="btn danger" data-yes>${I.trash}<span>Delete</span></button></div>
  </div></div></div>`);
  current = null;
  showModal(modal);
  modal.addEventListener('click', async (e) => {
    if (e.target === modal || e.target.closest('[data-close]')) return closeModal();
    if (e.target.closest('[data-yes]')) {
      e.target.closest('[data-yes]').disabled = true;
      if (await save([{ dir: it.dir, delDir: true }], `INSPI (${S.cfg.who}, iPad): delete ${it.name}`, { quiet: true })) { toast(`Deleted ${it.name}`); closeModal(); }
    }
  });
}

// ---------- connecting and settings ----------
function connectDialog(err = '') {
  const c = S.cfg || DEFAULTS;
  const modal = h(`<div class="modal"><div class="sheet narrow"><div class="dlg">
    <h2>Connect INSPI to GitHub</h2>
    <p>INSPI lives on branch <b>${esc(c.branch || DEFAULTS.branch)}</b> of the private repo <b>${esc(c.owner)}/${esc(c.repo)}</b>. This iPad needs a GitHub token that can read and write that repo. It stays on this iPad.</p>
    <ol>
      <li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com › New fine-grained token</a>.</li>
      <li>Name it “INSPI iPad”, pick an expiration, and under <b>Repository access</b> choose <b>Only select repositories › ${esc(c.repo)}</b>.</li>
      <li>Under <b>Permissions › Repository › Contents</b> choose <b>Read and write</b>. Nothing else is needed.</li>
      <li>Generate it, copy it, and paste it here.</li>
    </ol>
    <div class="field"><label>Token</label><input id="c-token" type="password" placeholder="github_pat_…" autocomplete="off" autocapitalize="off" value="${esc(S.cfg?.token || '')}"></div>
    <div class="field"><label>Who uses this iPad</label><select id="c-role">${Object.entries(ROLES).map(([k, r]) => `<option value="${k}"${(c.role || 'mats') === k ? ' selected' : ''}>${esc(r.label)}</option>`).join('')}</select></div>
    <div class="field"><label>Name on synced changes</label><input id="c-who" value="${esc(c.who || 'Mats')}"></div>
    <details><summary class="note">Repository</summary><div class="field" style="margin-top:8px"><input id="c-repo" value="${esc(`${c.owner}/${c.repo}#${c.branch}`)}" autocapitalize="off"></div></details>
    <div class="err" id="c-err">${esc(err)}</div>
    <div class="dlg-actions">${S.cfg?.token ? '<button class="btn" data-close>Cancel</button>' : ''}<button class="btn primary" id="c-go">Connect</button></div>
  </div></div></div>`);
  showModal(modal);
  modal.addEventListener('click', (e) => { if (S.cfg?.token && (e.target === modal || e.target.closest('[data-close]'))) closeModal(); });
  modal.querySelector('#c-go').onclick = async (e) => {
    const btn = e.currentTarget;
    const errEl = modal.querySelector('#c-err');
    const [ownerRepo, branch = DEFAULTS.branch] = modal.querySelector('#c-repo').value.trim().split('#');
    const [owner, repo] = ownerRepo.split('/');
    const cfg = { ...(S.cfg?.api ? { api: S.cfg.api } : {}), token: modal.querySelector('#c-token').value.trim(), owner, repo, branch, role: modal.querySelector('#c-role').value, who: modal.querySelector('#c-who').value.trim() || 'Mats' };
    if (!cfg.token) { errEl.textContent = 'Paste the token first.'; return; }
    if (!owner || !repo) { errEl.textContent = 'The repository should look like owner/repo#branch.'; return; }
    btn.disabled = true; btn.textContent = 'Checking…'; errEl.textContent = '';
    try {
      const info = await gh('', { cfg });
      await gh(`git/ref/heads/${branch}`, { cfg });
      const changedRepo = !S.cfg || S.cfg.owner !== owner || S.cfg.repo !== repo || S.cfg.branch !== branch;
      await saveCfg(cfg);
      if (changedRepo) { S.snap = null; await kvSet('snap', undefined); }
      closeModal();
      if (info.permissions && !info.permissions.push && cfg.role !== 'viewer') toast('This token can only read: INSPI will be view only until it can write.', { bad: true });
      $('view').innerHTML = '<div class="boot">Loading the library…</div>';
      await sync();
      if (S.snap) render(); else connectDialog(S.sync.note);
    } catch (x) { errEl.textContent = x.message; btn.disabled = false; btn.textContent = 'Connect'; }
  };
}
async function settingsDialog() {
  let usage = '';
  try { const est = await navigator.storage?.estimate?.(); if (est) usage = `${fmtBytes(est.usage)} kept on this iPad`; } catch {}
  const pending = ((await kvGet('pending')) || []).length;
  const modal = h(`<div class="modal"><div class="sheet narrow"><div class="dlg">
    <h2>Settings</h2>
    <dl class="facts">
      <dt>Library</dt><dd>${esc(S.cfg.owner)}/${esc(S.cfg.repo)} · ${esc(S.cfg.branch)}</dd>
      <dt>This iPad</dt><dd>${esc((ROLES[S.cfg.role] || ROLES.viewer).label)}</dd>
      <dt>Last sync</dt><dd>${esc(syncText()[0])}${S.snap ? ` · commit ${S.snap.commit.slice(0, 7)}` : ''}</dd>
      <dt>Waiting</dt><dd>${pending ? `${pending} change${pending === 1 ? '' : 's'} not sent yet` : 'nothing'}</dd>
      <dt>Storage</dt><dd>${esc(usage || '—')}</dd>
    </dl>
    <p class="note">INSPI syncs when it opens, when you come back to it, every 10 minutes while it's open, and after every change. Everything you open stays on this iPad for offline use.</p>
    <div class="dlg-actions" style="justify-content:flex-start">
      <button class="btn" data-reconnect>Change token or role</button>
      <button class="btn" data-clear>Clear kept files</button>
      <button class="btn danger" data-out>Disconnect</button>
      <button class="btn primary" data-close style="margin-left:auto">Done</button>
    </div>
  </div></div></div>`);
  showModal(modal);
  modal.addEventListener('click', async (e) => {
    if (e.target === modal || e.target.closest('[data-close]')) return closeModal();
    if (e.target.closest('[data-reconnect]')) return connectDialog();
    if (e.target.closest('[data-clear]')) { await caches.delete('inspi-files-v1'); toast('Kept files cleared: they download again when opened'); return closeModal(); }
    if (e.target.closest('[data-out]')) {
      await saveCfg(null); await kvSet('snap', undefined); await kvSet('pending', undefined); await caches.delete('inspi-files-v1');
      S.snap = null; closeModal(); $('sidebar').innerHTML = ''; $('topbar').innerHTML = ''; $('view').innerHTML = '';
      connectDialog();
    }
  });
}

// ---------- toasts ----------
function toast(msg, { bad = false } = {}) {
  const el = h(`<div class="toast${bad ? ' bad' : ''}"><span></span></div>`);
  el.firstChild.textContent = msg;
  $('layer-toast').append(el);
  setTimeout(() => el.remove(), bad ? 7000 : 3200);
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  if (e.target.closest('.modal, .full')) return;
  const t = e.target.closest('[data-go],[data-open],[data-search],[data-sync],[data-settings],[data-add],[data-view],[data-more],[data-menu]');
  if (!t) { if (e.target.id === 'scrim') document.body.classList.remove('side-open'); return; }
  if (t.dataset.go !== undefined) { S.limit = 120; go(t.dataset.go); document.body.classList.remove('side-open'); }
  else if (t.dataset.open !== undefined) openItem(t.dataset.open);
  else if (t.hasAttribute('data-search')) { location.hash = '#/search'; document.body.classList.remove('side-open'); }
  else if (t.hasAttribute('data-sync')) sync({ quiet: false });
  else if (t.hasAttribute('data-settings')) { document.body.classList.remove('side-open'); settingsDialog(); }
  else if (t.hasAttribute('data-add')) addDialog();
  else if (t.dataset.view) { S.view = t.dataset.view; S.limit = 120; render(); }
  else if (t.hasAttribute('data-more')) { S.limit += 120; render({ soft: true }); }
  else if (t.hasAttribute('data-menu')) document.body.classList.add('side-open');
});
window.addEventListener('hashchange', () => { S.limit = 120; render(); $('view').scrollTop = 0; });
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); if (current) flushEdits(); return; }
  if (Date.now() - hiddenAt > 30000) sync();
});
setInterval(() => { if (!document.hidden) sync(); }, 10 * 60 * 1000);
setInterval(() => { if (!document.hidden && !S.sync.busy) updateSyncRow(); }, 30000);

// ---------- start ----------
async function boot() {
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('sw.js');
      if (!navigator.serviceWorker.controller) {
        await Promise.race([new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })), sleep(4000)]);
      }
    } catch {}
  }
  S.cfg = (await kvGet('cfg')) || null;
  if (S.cfg) navigator.serviceWorker?.controller?.postMessage({ type: 'cfg', cfg: S.cfg });
  if (!S.cfg?.token) { $('view').innerHTML = ''; connectDialog(); return; }
  S.snap = (await kvGet('snap')) || null;
  if (S.snap) { buildModel(); render(); }
  else $('view').innerHTML = '<div class="boot">Loading the library…</div>';
  await sync();
  if (!S.snap) { $('view').innerHTML = `<div class="empty" style="margin:40px">INSPI couldn't load the library: ${esc(S.sync.note)}<br><br><button class="btn" data-sync>Try again</button> <button class="btn" data-settings>Settings</button></div>`; }
}
boot();
