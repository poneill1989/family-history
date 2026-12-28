'use strict';
// The password never leaves this device. It is turned into a key, and the key is tried on the encrypted index.
// Then one of two ways in. Usually a service worker (sw.js) opens every page and picture. Where there is none, as in the
// browser inside another app or in some private windows, this script opens each page itself. Nobody has to know which.
(async () => {
  const me = document.currentScript, base = new URL('.', me.src).pathname, $ = id => document.getElementById(id), wait = ms => new Promise(ok => setTimeout(ok, ms));
  const form = $('f'), pw = $('pw'), go = $('go'), main = document.querySelector('main'), say = t => { $('say').textContent = t; };
  const show = t => { main.style.visibility = ''; form.hidden = false; go.disabled = false; say(t || ''); };
  const mem = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); return v; } catch { return null; } };
  if (!window.crypto || !crypto.subtle) return say('This browser is too old to open the site. Please try a newer phone or computer.');

  // ---- the key ----
  const keys = (mode, f) => new Promise((ok, no) => { const r = indexedDB.open('family-history', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onerror = () => no(r.error);
    r.onsuccess = () => { try { const t = r.result.transaction('k', mode), q = f(t.objectStore('k')); t.oncomplete = () => { r.result.close(); ok(q.result); }; t.onerror = t.onabort = () => { r.result.close(); no(t.error); }; } catch (e) { r.result.close(); no(e); } }; });
  const bytes = h => Uint8Array.from(h.match(/../g), x => parseInt(x, 16)), ready = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const derive = async word => { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(word), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(me.dataset.salt), iterations: +me.dataset.rounds }, k, 256);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('files') }, await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveBits']), 256)); };
  // Kept in the browser's own database. If that is switched off, kept only until this tab closes.
  const keep = async (key, raw) => { try { await Promise.race([keys('readwrite', s => s.put(key, 'key')), wait(3000).then(() => { throw new Error('slow'); })]); } catch { mem('k', Array.from(raw, x => x.toString(16).padStart(2, '0')).join('')); } };
  const kept = async () => { const h = mem('k'); if (h) return ready(bytes(h)); try { return await Promise.race([keys('readonly', s => s.get('key')), wait(3000)]); } catch { return null; } };

  // ---- the files ----
  const pull = async (url, how) => { let r; for (const ms of [0, 400, 1200, 3000]) { if (ms) await wait(ms); r = await fetch(url, how).catch(() => null); if (r && r.ok) return r.arrayBuffer(); if (r && r.status === 404) break; } throw new Error('unreachable'); };
  const open = (key, b) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12));
  const index = () => pull(base + 'm.bin', { cache: 'no-cache' }), list = async (key, b) => { try { return new Map(Object.entries(JSON.parse(new TextDecoder().decode(await open(key, b))))); } catch { return null; } };

  // ---- way in 1: the service worker, but only once it has shown that it can open a file ----
  const worker = async () => { let sw, late = false; try { sw = !mem('plain') && navigator.serviceWorker; } catch { /* forbidden */ } if (!sw) return false;
    const tryIt = async () => { await sw.register(base + 'sw.js', { scope: base, updateViaCache: 'none' }); const reg = await sw.ready; reg.active.postMessage('fresh'); while (!sw.controller) { if (late) return false; await wait(50); } return (await fetch(base + 'js/inside.js', { cache: 'no-store' })).ok; };
    try { return await Promise.race([tryIt(), wait(6000).then(() => { late = true; return false; })]); } catch { return false; } };

  // ---- way in 2: open this page here ----
  const own = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'), made = new Map();
  const read = async (key, map) => {
    const inside = u => { try { const x = new URL(u, location.href); if (x.origin !== location.origin || !x.pathname.startsWith(base)) return null; const p = decodeURIComponent(x.pathname.slice(base.length - 1)); return map.has(p) && !map.get(p)[1].startsWith('text/html') ? p : null; } catch { return null; } };
    const get = async p => open(key, await pull(base + 'x/' + map.get(p)[0]));
    const blob = p => { if (!made.has(p)) { const job = make(p); job.catch(() => made.delete(p)); made.set(p, job); } return made.get(p); };
    const swap = async (t, find, at) => { const hits = [...t.matchAll(find)], to = await Promise.all(hits.map(m => { const p = inside(at(m[2])); return p ? blob(p) : null; })); let out = '', i = 0; hits.forEach((m, n) => { out += t.slice(i, m.index) + (to[n] ? m[1] + to[n] + m[3] : m[0]); i = m.index + m[0].length; }); return out + t.slice(i); };
    const make = async p => { const type = map.get(p)[1]; let b = await get(p); if (type.startsWith('text/css')) b = await swap(new TextDecoder().decode(b), /(url\(['"]?)([^'")#][^'")]*)(['"]?\))/g, u => new URL(u, location.origin + base.slice(0, -1) + p).href); return URL.createObjectURL(new Blob([b], { type })); };

    const at = u => { let p = decodeURIComponent(u.pathname.slice(base.length - 1)); if (p.length > 1) p = p.replace(/\/$/, ''); return p === '/index.html' ? '/' : p; };
    let path = at(location); if (!map.has(path)) path = '/404';
    let html = new TextDecoder().decode(await get(path));
    html = await swap(html, /(<(?:link|script)\b[^>]*?\s(?:href|src)=")([^"]+)(")/g, u => u);
    const blank = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    html = html.replace(/(<img\b[^>]*?\s)src="([^"]+)"/g, (m, a, u) => inside(u) ? `${a}src="${blank}" data-lock="${inside(u)}"` : m);

    // Pictures that a page script asks for by address go the same way.
    const put = (img, p) => { img.dataset.lock = p; return blob(p).then(u => { if (img.dataset.lock === p) own.set.call(img, u); }, () => {}); };
    Object.defineProperty(HTMLImageElement.prototype, 'src', { ...own, set(v) { const p = inside(v); if (p) put(this, p); else own.set.call(this, v); } });
    window.familyFile = async u => { const p = inside(u); return p ? new Blob([await get(p)], { type: map.get(p)[1] }) : null; };
    window.familyLock = async () => { mem('k', null); mem('plain', null); mem('in', null); try { await keys('readwrite', s => s.delete('key')); } catch { /* nothing was kept */ } };
    mem('plain', '1');

    document.open(); document.write(html); document.close();
    const imgs = [...document.querySelectorAll('img[data-lock]')];
    if ('IntersectionObserver' in window) { const io = new IntersectionObserver(l => l.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); put(e.target, e.target.dataset.lock); } }), { rootMargin: '900px' }); imgs.forEach(i => io.observe(i)); } else imgs.forEach(i => put(i, i.dataset.lock));
    if (mem('plain') !== '1') turn(at, path, () => read(key, map));
    if (location.hash) addEventListener('load', () => { const e = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (e) e.scrollIntoView(); });
  };

  // A browser that saves nothing would ask for the password on every page. There, links are followed without leaving this one.
  const turn = (at, here, again) => {
    const go = url => again().then(() => { if (!location.hash) scrollTo(0, 0); }, () => { location.href = url; });
    document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[href]'); if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (a.getAttribute('target') || '_self') !== '_self') return;
      const u = new URL(a.getAttribute('href'), location.href); if (u.origin !== location.origin || !u.pathname.startsWith(base) || /\.pdf$/.test(u.pathname) || (at(u) === here && u.hash)) return;
      e.preventDefault(); history.pushState(null, '', u.href); go(u.href); });
    addEventListener('popstate', () => { if (at(location) !== here) go(location.href); });
  };

  const enter = async (key, map) => { const again = Date.now() - (+mem('in') || 0) < 15000; if (!again && await worker()) { mem('in', Date.now()); return location.reload(); } return read(key, map); };

  form.addEventListener('submit', async e => {
    e.preventDefault(); if (go.disabled) return; go.disabled = true; say('Opening…');
    let b; try { b = await index(); } catch { return show('The site could not be reached. Please check your connection and try again.'); }
    try {
      // Phones like to add a capital letter or a space, and a copied password can bring quote marks or a full stop. Try again without them.
      const typed = pw.value.trim(), small = typed.toLowerCase().replace(/\s+/g, '');
      for (const word of new Set([typed, small, small.replace(/[^a-z0-9]+/g, '')])) { if (!word) continue; const raw = await derive(word), key = await ready(raw), map = await list(key, b); if (map) { await keep(key, raw); return await enter(key, map); } }
      show('That is not the password. Please try again.'); pw.select();
    } catch { show('Something went wrong while opening the site. Please try again.'); }
  });
  const eye = $('eye'); if (eye) eye.addEventListener('change', () => { pw.type = eye.checked ? 'text' : 'password'; });
  if (mem('plain')) main.style.visibility = 'hidden';
  try { const key = await kept(); if (key) { const map = await list(key, await index()); if (map) { say('Opening…'); return await enter(key, map); } } } catch { /* fall through to the form */ }
  show(); pw.focus();
})();
