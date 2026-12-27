'use strict';
// The password never leaves this device. It is turned into a key, and the key is tried on the encrypted index.
(async () => {
  const me = document.currentScript, base = new URL('.', me.src).pathname, $ = id => document.getElementById(id);
  const form = $('f'), pw = $('pw'), go = $('go'), say = t => { $('say').textContent = t; };
  const stuck = 'This window can’t open the site. Please open the link in a normal Safari, Chrome, Edge or Firefox window, not a private one.';
  const show = t => { form.hidden = false; go.disabled = false; say(t || ''); };
  if (!('serviceWorker' in navigator) || !window.crypto || !crypto.subtle || !window.indexedDB) return say(stuck);
  const keys = (mode, f) => new Promise((ok, no) => { const r = indexedDB.open('family-history', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onerror = () => no(r.error);
    r.onsuccess = () => { const t = r.result.transaction('k', mode), q = f(t.objectStore('k')); t.oncomplete = () => { r.result.close(); ok(q.result); }; t.onerror = t.onabort = () => { r.result.close(); no(t.error); }; }; });
  const derive = async word => { const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(word), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Uint8Array.from(me.dataset.salt.match(/../g), h => parseInt(h, 16)), iterations: +me.dataset.rounds }, raw, 256);
    const hk = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('files') }, hk, { name: 'AES-GCM', length: 256 }, false, ['decrypt']); };
  const opens = async key => { const r = await fetch(base + 'm.bin', { cache: 'no-cache' }); if (!r.ok) throw new Error('index'); const b = await r.arrayBuffer();
    try { await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12)); return true; } catch { return false; } };
  const enter = async () => { await navigator.serviceWorker.register(base + 'sw.js', { scope: base, updateViaCache: 'none' }); const reg = await navigator.serviceWorker.ready; reg.active.postMessage('fresh'); sessionStorage.setItem('in', Date.now()); location.reload(); };

  form.addEventListener('submit', async e => {
    e.preventDefault(); if (go.disabled) return; go.disabled = true; say('Opening…');
    let key; try { key = await derive(pw.value.trim()); if (!await opens(key)) { show('That is not the password. Please try again.'); pw.select(); return; } } catch { return show('The site could not be reached. Please check your connection and try again.'); }
    try { await keys('readwrite', s => s.put(key, 'key')); await enter(); } catch { show(stuck); }
  });
  try {
    const key = await keys('readonly', s => s.get('key'));
    if (key && Date.now() - (+sessionStorage.getItem('in') || 0) > 8000 && await opens(key)) { say('Opening…'); return await enter(); }
  } catch { /* fall through to the form */ }
  show(); pw.focus();
})();
