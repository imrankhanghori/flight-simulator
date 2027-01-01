const TILE_CACHE = "map-tiles-v4";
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
      if (res && (res.ok || res.type === "opaque")) {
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
