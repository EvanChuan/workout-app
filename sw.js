// 離線支援。程式：有網路用最新版，沒網路或訊號差（超過 2.5 秒）用手機裡的版本。
// 字型：用過就留在手機。GitHub API 一律不快取
const CACHE = 'workout-v1', FONTS = 'workout-fonts-v1';
const FILES = ['./', 'app.css', 'manifest.webmanifest', 'data/catalog.json', 'fonts/fonts.css', 'icons/180.png', 'icons/192.png',
  ...['app', 'catalog', 'core', 'csv', 'db', 'dom', 'main', 'store', 'sync', 'workout', 'xlsx'].map(f => `js/${f}.js`)];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('workout-') && k !== CACHE && k !== FONTS).map(k => caches.delete(k)))).then(() => self.clients.claim())));

async function font(r) {
  const c = await caches.open(FONTS), hit = await c.match(r);
  if (hit) return hit;
  const res = await fetch(r);
  if (res.ok) await c.put(r, res.clone());
  return res;
}
async function shell(r) {
  const c = await caches.open(CACHE);
  const net = fetch(r, { cache: 'no-cache' }).then(res => { if (res.ok) c.put(r, res.clone()); return res; });
  net.catch(() => {});
  const hit = await c.match(r, { ignoreSearch: true }) || (r.mode === 'navigate' && await c.match('./'));
  if (!hit) return net;
  return Promise.race([net.catch(() => hit), new Promise(ok => setTimeout(ok, 2500, hit))]);
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(u.pathname.endsWith('.woff2') ? font(e.request) : shell(e.request));
});
