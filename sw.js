const CACHE = "dar-hafs-v87";
const CORE = [
  "./",
  "./index.html",
  "./app.js",
  "./app.css",
  "./avatars.js",
  "./motion.js",
  "./sync.js",
  "./learning-data.js",
  "./content-workbook-v2-final.json",
  "./content-book-v2-final.json",
  "./manifest.webmanifest",
  "./logo.png",
  "./icon-192.png",
  "./icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.allSettled(
          CORE.map((url) =>
            fetch(url, { cache: "reload" }).then((res) => {
              if (res && res.ok) return cache.put(url, res);
              return null;
            })
          )
        )
      )
      .catch(() => null)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() =>
        self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
          clients.forEach((client) => {
            try {
              client.postMessage({ type: "dar-hafs-updated", cache: CACHE });
            } catch {
              /* تجاهل */
            }
          });
        })
      )
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) {
      cache.put("./index.html", res.clone());
    }
    return res;
  } catch {
    const cached = (await cache.match("./index.html")) || (await cache.match("./"));
    if (cached && cached.status === 200) return cached;
    return new Response(
      `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>دار حفص</title>
       <body style="font-family:system-ui;padding:24px;text-align:center">
       <h2>لا يوجد اتصال بالإنترنت</h2>
       <p>افتح التطبيق مرة واحدة مع اتصال حتى يعمل بعدها بدون إنترنت.</p>
       <button onclick="location.reload()" style="padding:10px 18px;border-radius:10px;border:1px solid #3F6B3F;background:#3F6B3F;color:#fff">إعادة المحاولة</button>
       </body></html>`,
      { headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res && res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => null);
  if (cached && cached.status === 200) return cached;
  const res = await network;
  if (res) return res;
  return new Response("", { status: 504 });
}

async function networkFirstAsset(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch {
    const hit = await cache.match(request);
    return hit || new Response("", { status: 504 });
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(networkFirst(req));
    return;
  }

  if (/\.(js|css)$/.test(url.pathname)) {
    event.respondWith(networkFirstAsset(req));
    return;
  }
  event.respondWith(staleWhileRevalidate(req));
});
