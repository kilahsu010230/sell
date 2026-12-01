/**
 * sw.js — PWA Service Worker
 *  - 網站檔案（HTML/CSS/JS）：網路優先，離線時用快取（可離線瀏覽看過的頁面）
 *  - 商品資料（JSON / Apps Script / Google Sheet）：一律走網路（資料由 core.js 自行快取）
 *  - 圖片：快取優先，最多保留 300 張
 *
 *  大改版時可把 VERSION 數字 +1，強制清除買家手機上的舊快取。
 */
const VERSION = "v1";
const STATIC_CACHE = "static-" + VERSION;
const IMG_CACHE = "img-" + VERSION;
const IMG_LIMIT = 300;

const PRECACHE = [
  "./",
  "index.html",
  "product.html",
  "cart.html",
  "favorites.html",
  "assets/css/style.css",
  "assets/js/config.js",
  "assets/js/core.js",
  "assets/js/pages/home.js",
  "assets/js/pages/product.js",
  "assets/js/pages/cart.js",
  "assets/js/pages/favorites.js",
  "assets/img/icon.svg",
  "assets/img/no-image.svg",
  "manifest.webmanifest",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(STATIC_CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => ![STATIC_CACHE, IMG_CACHE].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function trimCache(name, max) {
  const c = await caches.open(name);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // 商品資料、後台、Apps Script：不經過 SW 快取
  if (
    url.pathname.endsWith(".json") && !url.pathname.endsWith("manifest.webmanifest") ||
    url.hostname.includes("script.google") ||
    url.hostname.includes("docs.google") ||
    url.pathname.endsWith("admin.html") ||
    url.pathname.includes("/assets/js/pages/admin")
  ) {
    return;
  }

  // 圖片：快取優先
  if (req.destination === "image") {
    e.respondWith(
      caches.open(IMG_CACHE).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          if (res.ok || res.type === "opaque") {
            c.put(req, res.clone());
            trimCache(IMG_CACHE, IMG_LIMIT);
          }
          return res;
        } catch (err) {
          return caches.match("assets/img/no-image.svg");
        }
      })
    );
    return;
  }

  // 同網域的網站檔案：網路優先（拿到最新版），網路太慢（3 秒）或離線時改用快取
  if (url.origin === location.origin) {
    e.respondWith(
      caches.open(STATIC_CACHE).then(async (c) => {
        const key = req.mode === "navigate" ? new Request(url.pathname) : req;
        const net = fetch(req).then((res) => {
          if (res.ok) c.put(key, res.clone());
          return res;
        });
        const timeout = new Promise((r) => setTimeout(r, 3000));
        try {
          const res = await Promise.race([net, timeout]);
          if (res) return res;
        } catch (err) {}
        const hit = await c.match(key, { ignoreSearch: req.mode === "navigate" });
        return hit || net;
      })
    );
  }
});
