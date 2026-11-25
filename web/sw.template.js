// Service worker (generated at build from web/sw.template.js; __VERSION__ changes on every build so phones pick up updates).
// - App shell (HTML + hashed JS/CSS/fonts, listed in precache.json): saved at install, served from cache first, so the app
//   starts instantly, even on slow internet or none.
// - The trip's map tiles and photos (listed by /api/media): downloaded once in the background, then served from cache.
//   Their addresses never change (a new photo gets a new id), so a saved copy is always right; files the trip no longer
//   has are deleted.
// - Live data (/api) is never cached here; the app keeps its own offline copy in IndexedDB.
const VERSION = "__VERSION__";
const SHELL = `pt-shell-${VERSION}`, MEDIA = "pt-media-v2", INDEX = "/__media-index";
const MEDIA_RE = /^\/(tiles|_blob)\//;

const manifest = () => fetch(`/precache.json?v=${VERSION}`, { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("manifest"); return r.json(); });
// What to keep offline comes from the trip's database (its map area and its photos): /api/media.
const mediaList = async () => {
  const api = await fetch("/api/media", { cache: "no-store", credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!api) throw new Error("media list"); // offline or signed out: try again later, don't drop what we have
  return api;
};

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const m = await manifest();
    const c = await caches.open(SHELL);
    await c.addAll(m.shell.map((u) => new Request(u, { cache: "reload" })));
    await c.put("/precache.json", new Response(JSON.stringify(m)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    // Keep the previous shell for one version, so a page that is still open can lazy-load its chunks.
    const shells = (await caches.keys()).filter((k) => k.startsWith("pt-shell-") && k !== SHELL);
    const keep = (await Promise.all(shells.map(async (k) => [k, (await (await caches.open(k)).match("/precache.json")) ? 1 : 0]))).filter(([, ok]) => ok).slice(-1).map(([k]) => k);
    for (const k of await caches.keys()) if (k.startsWith("pt-") && k !== SHELL && k !== MEDIA && !keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function fromShell(req) {
  const c = await caches.open(SHELL);
  return (await c.match(req, { ignoreSearch: true })) || caches.match(req, { ignoreSearch: true });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const p = url.pathname;
  if (p.startsWith("/api/") || p.startsWith("/join/") || p.startsWith("/mcp/") || p === "/sw.js") return;

  if (req.mode === "navigate") {
    // Instant start from the saved shell; the network is only needed the very first time.
    e.respondWith((async () => (await fromShell("/")) || fetch(req))());
    return;
  }
  if (MEDIA_RE.test(p)) {
    e.respondWith((async () => {
      const c = await caches.open(MEDIA);
      const hit = await c.match(p);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && res.status === 200) e.waitUntil(c.put(p, res.clone()).catch(() => {}));
      return res;
    })());
    return;
  }
  // Hashed build files, fonts, icons, manifest.
  e.respondWith((async () => (await fromShell(req)) || fetch(req))());
});

/* ---------- background download of tiles + photos ---------- */
let syncing = null;
async function syncMedia() {
  const m = await mediaList().catch(() => null);
  if (!m) return { fetched: 0 };
  const c = await caches.open(MEDIA);
  const idxRes = await c.match(INDEX);
  let idx = {};
  try { idx = idxRes ? await idxRes.json() : {}; } catch { idx = {}; } // a damaged index just means "check everything again"
  const want = m.media; // { url: version }
  // Tiles and photos never change under the same address (version "1"): a copy we already have is kept as it is,
  // whatever version it was saved with (phones upgrading from the first version keep their tiles).
  for (const u of Object.keys(idx)) if (want[u] === "1") idx[u] = "1";
  // Drop files that are gone or changed.
  for (const u of Object.keys(idx)) if (want[u] !== idx[u]) { await c.delete(u); delete idx[u]; }
  const todo = Object.keys(want).filter((u) => idx[u] !== want[u]);
  let fetched = 0, done = 0;
  const saveIdx = () => c.put(INDEX, new Response(JSON.stringify(idx)));
  const worker = async () => {
    while (todo.length) {
      const u = todo.shift();
      try {
        const r = await fetch(u, { cache: "reload" });
        if (r.ok && r.status === 200) { await c.put(u, r); idx[u] = want[u]; fetched++; }
      } catch { /* offline or slow: try next time */ }
      if (++done % 40 === 0) { await saveIdx(); post({ type: "media-progress", done, total: todo.length + done, final: false }); }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await saveIdx();
  post({ type: "media-progress", fetched, total: Object.keys(want).length, final: true });
  return { fetched };
}
async function post(msg) { for (const cl of await self.clients.matchAll()) cl.postMessage(msg); }

self.addEventListener("message", (e) => {
  if (e.data?.type !== "sync-media") return;
  syncing ??= syncMedia().finally(() => { syncing = null; });
  e.waitUntil(syncing);
});
