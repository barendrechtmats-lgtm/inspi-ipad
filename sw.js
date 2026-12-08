// INSPI for iPad: the service worker.
// 1. Keeps the app itself offline (the shell: index.html, app.js, app.css, icons).
// 2. Serves the library's files from GitHub with the token saved on this iPad, and keeps them:
//      ./b/<blob sha>/<name>        one file by its git blob id (never changes, so it is cached forever)
//      ./v/<commit sha>/<repo path> a file as it was in one commit; an HTML item's own scripts, styles and
//                                   pictures load the same way through their relative links
// Nothing here is sent anywhere but api.github.com.
const SHELL_CACHE = 'inspi-shell-v1';
const FILES_CACHE = 'inspi-files-v1';
const SHELL = ['./', './index.html', './app.css', './app.js', './art.js', './icons.js', './manifest.webmanifest', './icon-180.png', './icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('inspi-shell-') && k !== SHELL_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// ---------- settings (written by the page into IndexedDB) ----------
let cfg = null;
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('inspi', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function readCfg() {
  if (cfg) return cfg;
  const db = await idb();
  cfg = await new Promise((res) => {
    const q = db.transaction('kv').objectStore('kv').get('cfg');
    q.onsuccess = () => res(q.result || null);
    q.onerror = () => res(null);
  });
  return cfg;
}
self.addEventListener('message', (e) => { if (e.data && e.data.type === 'cfg') cfg = e.data.cfg || null; });

// ---------- file types ----------
const TYPES = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8',
  md: 'text/plain; charset=utf-8', txt: 'text/plain; charset=utf-8', svg: 'image/svg+xml', png: 'image/png',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav',
  m4a: 'audio/mp4', ogg: 'audio/ogg', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  wasm: 'application/wasm', glb: 'model/gltf-binary', gltf: 'model/gltf+json', pdf: 'application/pdf', swift: 'text/plain; charset=utf-8',
  py: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', xml: 'application/xml',
};
const typeOf = (name) => TYPES[(String(name).split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

// ---------- requests ----------
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  const base = new URL(self.registration.scope).pathname;
  const rest = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : null;
  if (rest == null) return;
  const m = rest.match(/^([bv])\/([0-9a-f]{40})\/(.+)$/);
  if (m) { e.respondWith(serveFile(e.request, m[1], m[2], decodeURIComponent(m[3]))); return; }
  e.respondWith(serveShell(e.request));
});

// The app: the newest copy when online, the kept copy otherwise (and kept up to date in the background).
async function serveShell(req) {
  const cache = await caches.open(SHELL_CACHE);
  const key = req.mode === 'navigate' ? './index.html' : req;
  const hit = await cache.match(key, { ignoreSearch: true });
  const net = fetch(req.mode === 'navigate' ? './index.html' : req, { cache: 'no-cache' }).then((r) => {
    if (r.ok) cache.put(key, r.clone());
    return r;
  });
  if (hit) { net.catch(() => {}); return hit; }
  return net.catch(() => new Response('Offline, and this part of INSPI was never opened online.', { status: 503 }));
}

async function serveFile(req, mode, sha, path) {
  const cache = await caches.open(FILES_CACHE);
  const key = new URL(req.url); key.search = '';
  let res = await cache.match(key.href);
  if (!res) {
    const c = await readCfg();
    if (!c || !c.token) return new Response('INSPI is not connected to GitHub on this iPad yet.', { status: 401 });
    const api = `${c.api || 'https://api.github.com'}/repos/${c.owner}/${c.repo}`;
    const url = mode === 'b' ? `${api}/git/blobs/${sha}` : `${api}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${sha}`;
    let gh;
    try {
      gh = await fetch(url, { headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28' } });
    } catch {
      return new Response('Offline: this file was not kept on the iPad yet.', { status: 503 });
    }
    if (!gh.ok) return new Response(`GitHub answered ${gh.status} for ${path}`, { status: gh.status });
    const body = await gh.arrayBuffer();
    res = new Response(body, { headers: { 'Content-Type': typeOf(path), 'Content-Length': String(body.byteLength) } });
    // Big videos are kept too: they are what one wants offline. The iPad clears this cache itself if it runs short.
    try { await cache.put(key.href, res.clone()); } catch {}
  }
  return withRange(req, res);
}

// Safari plays video only from answers that honour Range.
async function withRange(req, res) {
  const range = req.headers.get('Range');
  if (!range) return res;
  const buf = await res.arrayBuffer();
  const m = range.match(/bytes=(\d*)-(\d*)/);
  const size = buf.byteLength;
  let start = m && m[1] ? Number(m[1]) : 0;
  let end = m && m[2] ? Number(m[2]) : size - 1;
  if (m && !m[1] && m[2]) { start = Math.max(0, size - Number(m[2])); end = size - 1; }
  end = Math.min(end, size - 1);
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}
