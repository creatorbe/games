const CACHE_PREFIX = "be-readr-";
const CACHE_VERSION = "v1";
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/style.css",
  "./js/app.js",
  "./js/data.js",
  "./js/reader.js",
  "./js/share.js",
  "./i18n/id.json",
  "./i18n/en.json",
  "./favicon.svg",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png"
];

const CRITICAL_URLS = [
  "./",
  "./index.html",
  "./css/style.css",
  "./js/app.js",
  "./js/data.js",
  "./js/reader.js",
  "./js/share.js",
  "./i18n/id.json",
  "./i18n/en.json"
];

const OFFLINE_DOCUMENT = new URL("./index.html", self.location.href).href;
const OFFLINE_ROOT = new URL("./", self.location.href).href;
const APP_ROOT = new URL("./", self.location.href).pathname;

function cacheable(response) {
  return Boolean(response) && response.status === 200 && response.type !== "opaque";
}

function isAppDocument(pathname) {
  if (!pathname.startsWith(APP_ROOT)) {
    return false;
  }
  const rest = pathname.slice(APP_ROOT.length);
  return rest === "" || rest === "index.html";
}

async function cacheAsset(cache, url) {
  const response = await fetch(new Request(url, { cache: "reload" }));
  if (!cacheable(response)) {
    throw new Error("aset tidak tersimpan: " + url);
  }
  await cache.put(url, response);
}

async function precache() {
  const cache = await caches.open(CACHE_NAME);
  const critical = PRECACHE_URLS.filter((url) => CRITICAL_URLS.includes(url));
  const optional = PRECACHE_URLS.filter((url) => !CRITICAL_URLS.includes(url));
  await Promise.all(critical.map((url) => cacheAsset(cache, url)));
  const results = await Promise.allSettled(optional.map((url) => cacheAsset(cache, url)));
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.warn("Aset opsional gagal di-cache:", optional[index], result.reason);
    }
  });
}

async function dropOldCaches() {
  const keys = await caches.keys();
  await Promise.all(
    keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key))
  );
}

async function offlineFallback(cache, request) {
  const exact = await cache.match(request.url);
  if (exact) {
    return exact;
  }
  const loose = await cache.match(request.url, { ignoreSearch: true });
  if (loose) {
    return loose;
  }
  if (isAppDocument(new URL(request.url).pathname)) {
    const document = await cache.match(OFFLINE_DOCUMENT);
    if (document) {
      return document;
    }
    const root = await cache.match(OFFLINE_ROOT);
    if (root) {
      return root;
    }
  }
  return new Response("Not Found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" }
  });
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    const url = new URL(request.url);
    if (cacheable(response) && !url.search) {
      await cache.put(request.url, response.clone());
    }
    return response;
  } catch {
    return offlineFallback(cache, request);
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  try {
    const response = await fetch(request);
    if (cacheable(response)) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    console.warn("Gagal memuat aset:", request.url, error);
    return new Response("Offline", {
      status: 504,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    self.clients.claim().then(() => dropOldCaches())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") {
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
    return;
  }
  event.respondWith(cacheFirst(request));
});
