const TILE_CACHE = "map-tiles-v5";
const MAX_TILES = 2500;
let writesSinceTrim = 0;

const TILE_HOSTS = [
  "server.arcgisonline.com",
  "tiles.maps.eox.at",
  "tile.openstreetmap.org",
];

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith("map-tiles-") && k !== TILE_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

async function trimCache(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_TILES) return;
  const excess = keys.length - MAX_TILES;
  await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (!TILE_HOSTS.includes(url.hostname)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(TILE_CACHE);
      const cached = await cache.match(req);
      if (cached) return cached;

      const res = await fetch(req);
      if (res && res.ok) {
        // Esri returns a tiny gray/white "Map data not yet available" JPEG (~2.5 KB) with 200 OK.
        // Returning 404 for zoom >= 15 lets Cesium keep the real satellite tile from the zoom below!
        const contentLen = Number(res.headers.get("content-length") || 0);
        const isEsriHighZoom = url.hostname === "server.arcgisonline.com" && /\/tile\/(1[5-9])\//.test(url.pathname);
        if (isEsriHighZoom && contentLen > 0 && contentLen < 3200) {
          return new Response(null, { status: 404, statusText: "Placeholder tile filtered" });
        }

        cache.put(req, res.clone()).then(() => {
          writesSinceTrim += 1;
          if (writesSinceTrim >= 100) {
            writesSinceTrim = 0;
            trimCache(cache).catch(() => {});
          }
        }).catch(() => {});
        return res;
      }

      if (res && res.type === "opaque") {
        cache.put(req, res.clone()).then(() => {
          writesSinceTrim += 1;
          if (writesSinceTrim >= 100) {
            writesSinceTrim = 0;
            trimCache(cache).catch(() => {});
          }
        }).catch(() => {});
      }
      return res;
    })()
  );
});
