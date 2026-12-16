// Opens the locked files. Everything the page asks for under app/ lies encrypted
// beside this file; with the key from the password page they are decrypted here,
// in the visitor's own browser. Nothing is ever sent anywhere: an upload is
// answered "no converter here" without leaving the computer.
const ROOT = new URL('./', self.location).pathname;
const APP = `${ROOT}app/`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const savedKey = () => new Promise((ok) => {
  const open = indexedDB.open('bonnierfy-las', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('nyckel');
  open.onerror = () => ok(null);
  open.onsuccess = () => {
    const get = open.result.transaction('nyckel').objectStore('nyckel').get('nyckel');
    get.onsuccess = () => { ok(get.result || null); open.result.close(); };
    get.onerror = () => ok(null);
  };
});

let opened = null; // { key, files }, kept while the worker is awake
async function unlock(again) {
  if (opened && !again) return opened;
  const key = await savedKey();
  if (!key) return null;
  const list = await read(key, 'lista.bin', 'no-cache');
  opened = { key, files: JSON.parse(new TextDecoder().decode(list)) };
  return opened;
}

async function read(key, name, cache) {
  const response = await fetch(ROOT + name, { cache });
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
}

const missing = () => new Response('Hittades inte', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });

async function answer(request, url) {
  const page = request.mode === 'navigate' || request.destination === 'document';
  try {
    const box = await unlock(page);
    if (!box) return page ? Response.redirect(ROOT, 302) : missing();
    let name = url.pathname.startsWith(APP) ? decodeURIComponent(url.pathname.slice(APP.length)) : url.pathname.slice(1);
    if (name === '' && !url.searchParams.has('deck')) return Response.redirect(`${APP}bonnierfy/`, 302);
    if (name === '' || name.endsWith('/')) name += 'index.html';
    const file = (url.searchParams.has('stor') && box.files[`${name}?stor`]) || box.files[name];
    if (!file) return missing();
    return new Response(await read(box.key, `f/${file.f}`, 'force-cache'), { headers: { 'content-type': file.t } });
  } catch {
    opened = null;
    return page ? Response.redirect(ROOT, 302) : missing();
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const api = url.pathname.startsWith('/api/');
  if (!api && !url.pathname.startsWith(APP)) return;
  event.respondWith(event.request.method === 'GET' ? answer(event.request, url) : missing());
});
