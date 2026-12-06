// sw.js v1.2 - always load the NEWEST app files (network first), fall back to the stored copy when the net is slow/off
// ---------------------------------------------------------------------------
// Why: GitHub Pages tells the phone it may keep files for 10 minutes, and iOS keeps home-screen apps even longer.
// This service worker asks GitHub for every app file each time the app opens (a cheap "has it changed?" check,
// so unchanged files cost almost no data), and only uses the stored copy if the net is off or very slow.
// After uploading new files to GitHub you only have to close the app and open it again.
//
// It does NOT touch: the guitar sound files (sounds/ - sound.js stores those itself), Firebase, Google Fonts
// or anything else that is not on this site.
// This file itself is always fetched fresh by the browser, so a new version of it is picked up automatically.
// ---------------------------------------------------------------------------
const CACHE          = 'guitar-app-v1';       // stored copies of the app files (the sound files have their own storage)
const CACHE_PREFIX   = 'guitar-app-';
const NET_TIMEOUT_MS = 6000;                  // slow net: use the stored copy after this long
const CORE = ['./', 'index.html', 'style.css', 'landscape.css', 'app.js', 'sound.js', 'shared.js', 'pitch.js', 'quiz.js', 'chordquiz.js',
              'earnote.js', 'earchord.js', 'metronome.js', 'tuner.js', 'manifest.json', 'icon.png', 'hand.jpg'];

const scopeUrl = () => self.registration.scope;

self.addEventListener('install', event => {
  self.skipWaiting();                         // take over right away
  event.waitUntil(precache());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // remove stored copies from older versions of this file (never the sound files: they have another name)
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith(CACHE_PREFIX) && n !== CACHE).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

// Store a copy of the core files so the app can also start without net. One missing file does not matter.
async function precache() {
  const cache = await caches.open(CACHE);
  await Promise.allSettled(CORE.map(async p => {
    const url  = new URL(p, scopeUrl()).href;
    const resp = await fetch(url, { cache: 'reload' });
    if (resp.ok) await cache.put(url, resp);
  }));
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;                          // Firebase, fonts ...
  if (!url.pathname.startsWith(new URL(scopeUrl()).pathname)) return;      // only this app
  if (url.pathname.includes('/sounds/')) return;                            // guitar samples: handled by sound.js
  event.respondWith(networkFirst(req));
});

async function findStored(req) {
  const cache = await caches.open(CACHE);
  let hit = await cache.match(req.url, { ignoreVary: true });
  if (!hit && req.mode === 'navigate') hit = await cache.match(new URL('index.html', scopeUrl()).href, { ignoreVary: true });
  return hit;
}

function networkFirst(req) {
  return new Promise(resolve => {
    let settled = false;
    const done = resp => { if (!settled) { settled = true; resolve(resp); } };

    // very slow net: if we have a stored copy, use it (the fresh one is still fetched and stored for next time)
    const timer = setTimeout(async () => {
      try { const hit = await findStored(req); if (hit) done(hit); } catch (e) {}
    }, NET_TIMEOUT_MS);

    fetch(req.url, { cache: 'no-cache' })      // 'no-cache' = always ask GitHub if the file changed
      .then(async resp => {
        clearTimeout(timer);
        // a page that was redirected cannot be handed to the browser as it is: pack it as a plain answer
        if (resp.redirected) resp = new Response(await resp.blob(), { status: resp.status, statusText: resp.statusText, headers: resp.headers });
        if (resp.ok && resp.type === 'basic') {
          try { const cache = await caches.open(CACHE); await cache.put(req.url, resp.clone()); } catch (e) {}
        }
        done(resp);
      })
      .catch(async () => {                     // no net
        clearTimeout(timer);
        let hit = null;
        try { hit = await findStored(req); } catch (e) {}
        done(hit || Response.error());
      });
  });
}
