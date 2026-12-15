/* Read Aloud service worker: installable, works offline, opens instantly, updates in the background */
const SHELL = "ra-shell-v15", LIBS = "ra-libs-v1";
const FILES = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png", "./apple-touch-icon.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("ra-shell-") && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const CDN = /(^|\.)(cdn\.jsdelivr\.net|unpkg\.com|esm\.sh)$/;
const isPage = (req, url) => req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");
self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // Open instantly from the saved copy; fetch the newest version in the background and say so if it changed
    e.respondWith((async () => {
      const cache = await caches.open(SHELL);
      const page = isPage(req, url);
      const cached = (await cache.match(req, { ignoreSearch: true })) || (page ? await cache.match("./index.html") : null);
      const refresh = (async () => {
        try {
          const r = await fetch(req, { cache: "no-store" });
          if (!r.ok) return r;
          if (page) {
            const txt = await r.clone().text();
            const old = await cache.match("./index.html");
            const oldTxt = old ? await old.text() : null;
            const fresh = () => new Response(txt, { headers: { "Content-Type": "text/html; charset=utf-8" } });
            await cache.put("./index.html", fresh()); await cache.put("./", fresh());
            if (oldTxt !== null && oldTxt !== txt) (await self.clients.matchAll()).forEach(c => c.postMessage({ type: "update-ready" }));
          } else await cache.put(req, r.clone());
          return r;
        } catch { return null; }
      })();
      if (cached) { e.waitUntil(refresh); return cached; }
      return (await refresh) || (await cache.match("./index.html")) || Response.error();
    })());
  } else if (CDN.test(url.hostname)) {
    // Libraries (reader, scanner, voice engine): versions are pinned, so keep a copy forever → works offline
    e.respondWith(caches.open(LIBS).then(async c => {
      const hit = await c.match(req); if (hit) return hit;
      const r = await fetch(req); if (r.ok || r.type === "opaque") c.put(req, r.clone()).catch(() => {});
      return r;
    }));
  }
});
