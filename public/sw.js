const CACHE = "flowhf-shell-v4";
const SHELL = ["/", "/manifest.webmanifest", "/flowhf-app-icon-v3.svg", "/flowhf-app-icon-192-v3.png", "/flowhf-app-icon-512-v3.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key.startsWith("flowhf-") && key !== CACHE).map((key) => caches.delete(key))),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname.startsWith("/@") || url.pathname.includes("node_modules")) return;
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then((cache) => cache.match("/")).then((cached) => cached || new Response("FlowHF is offline. Reconnect and retry.", {status:503,headers:{"content-type":"text/plain","cache-control":"no-store"}}))));
    return;
  }
  // Only explicitly named public assets; never user media or arbitrary responses.
  if (SHELL.includes(url.pathname) && url.pathname !== "/" && !url.search) {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(request)).then((cached) => cached || fetch(request).then((response) => {
      if (!response.ok || response.type === "opaque" || /private|no-store/i.test(response.headers.get("cache-control") || "")) return response;
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
      return response;
    })));
  }
});
