'use strict';
// Every page and picture is stored encrypted. This worker opens them on the reader's own device.
const base = new URL('.', self.location).pathname, store = 'family-history-1';
const csp = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'";
let key, map, seen = 0;
const keys = (mode, f) => new Promise((ok, no) => { const r = indexedDB.open('family-history', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onerror = () => no(r.error);
  r.onsuccess = () => { const t = r.result.transaction('k', mode), q = f(t.objectStore('k')); t.oncomplete = () => { r.result.close(); ok(q.result); }; t.onerror = t.onabort = () => { r.result.close(); no(t.error); }; }; });
const open = b => crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12));
async function index(check) {
  if (!key) key = await keys('readonly', s => s.get('key')); if (!key) return null;
  if (map && !(check && Date.now() - seen > 60e3)) return map;
  const c = await caches.open(store); let b, live = false;
  try { const r = await fetch(base + 'm.bin', { cache: 'no-cache' }); if (!r.ok) throw new Error('index'); b = await r.arrayBuffer(); live = true; } catch { if (map) return map; const r = await c.match(base + 'm.bin'); if (!r) return null; b = await r.arrayBuffer(); }
  try { map = JSON.parse(new TextDecoder().decode(await open(b))); } catch { key = map = undefined; await keys('readwrite', s => s.delete('key')); return null; }
  if (live) { seen = Date.now(); await c.put(base + 'm.bin', new Response(b)); const keep = new Set(Object.values(map).map(e => base + 'x/' + e[0]).concat(base + 'm.bin')); for (const q of await c.keys()) if (!keep.has(new URL(q.url).pathname)) await c.delete(q); }
  return map;
}
// GitHub sometimes says it is busy. Wait a little and ask again.
async function pull(url) { let r; for (const ms of [0, 400, 1200, 3000]) { if (ms) await new Promise(ok => setTimeout(ok, ms)); r = await fetch(url).catch(() => null); if (r && (r.ok || r.status === 404)) return r; } return r || new Response('', { status: 504 }); }
async function answer(req, path, nav, again) {
  const m = await index(nav); if (!m) return fetch(req);
  if (nav && path.length > 1) path = path.replace(/\/$/, ''); if (path === '/index.html') path = '/';
  const hit = Object.prototype.hasOwnProperty.call(m, path), e = hit ? m[path] : nav ? m['/404'] : null; if (!e) return new Response('', { status: 404 });
  const c = await caches.open(store), url = base + 'x/' + e[0]; let r = await c.match(url);
  if (!r) { r = await pull(url); if (!r.ok) { if (again) return new Response('', { status: 502 }); seen = 0; map = undefined; return answer(req, path, nav, true); } await c.put(url, r.clone()).catch(() => {}); }
  const headers = { 'content-type': e[1] }; if (e[1].startsWith('text/html')) headers['content-security-policy'] = csp;
  return new Response(await open(await r.arrayBuffer()), { status: hit ? 200 : 404, headers });
}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => {
  if (e.data === 'fresh') { key = map = undefined; seen = 0; e.waitUntil(self.clients.claim()); }
  if (e.data === 'lock') e.waitUntil((async () => { key = map = undefined; await keys('readwrite', s => s.delete('key')); await caches.delete(store); if (e.ports[0]) e.ports[0].postMessage('ok'); })());
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== self.location.origin || !u.pathname.startsWith(base)) return;
  const path = u.pathname.slice(base.length - 1); if (/^\/(x\/|m\.bin$|sw\.js$|lock\.js$)/.test(path)) return;
  e.respondWith(answer(e.request, path, e.request.mode === 'navigate'));
});
