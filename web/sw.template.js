// Service worker (generated at build from web/sw.template.js; __VERSION__ changes on every build so phones pick up updates).
// - App shell (HTML + hashed JS/CSS/fonts, listed in precache.json): saved at install, served from cache first, so the app
//   starts instantly, even on slow internet or none.
// - The trip's map tiles and photos (listed by the app, from its copy of the trip): downloaded once in the background,
//   in packs of many files per request (/api/pack), then served from cache.
//   Their addresses never change (a new photo gets a new id), so a saved copy is always right; files the trip no longer
//   has are deleted.
// - Live data (/api) is never cached here; the app keeps its own offline copy in IndexedDB.
const VERSION = "__VERSION__";
const SHELL = `pt-shell-${VERSION}`, MEDIA = "pt-media-v2", INDEX = "/__media-index";
const MEDIA_RE = /^\/(tiles|_blob)\//;
const inflight = new Map(); // tiles and photos being fetched right now

const manifest = () => fetch(`/precache.json?v=${VERSION}`, { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("manifest"); return r.json(); });
// What to keep offline: the app works it out from its own copy of the trip and sends it with "sync-media" (no request).
// /api/media is the fallback (an app that didn't send one).
const mediaList = async () => {
  const api = await fetch("/api/media", { cache: "no-store", credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!api) throw new Error("media list"); // offline or signed out: try again later, don't drop what we have
  return api.media;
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
      // The map often asks for the same tile twice at once: one request, shared.
      let job = inflight.get(p);
      if (!job) {
        job = fetch(req).then(async (res) => { if (res.ok && res.status === 200) await c.put(p, res.clone()).catch(() => {}); return res; });
        inflight.set(p, job);
        job.finally(() => inflight.delete(p)).catch(() => {});
      }
      return (await job).clone();
    })());
    return;
  }
  // Hashed build files, fonts, icons, manifest.
  e.respondWith((async () => (await fromShell(req)) || fetch(req))());
});

/* ---------- background download of tiles + photos ---------- */
// In packs (/api/pack: ~40 files or ~1 MB per request), two at a time. Files a pack doesn't have (a tile never drawn yet)
// are fetched one by one. Anything that fails stays on the list for next time (bad internet: just carry on later).
const PACK = 40;
let syncing = null;
async function syncMedia(given) {
  const want = given && typeof given === "object" ? given : await mediaList().catch(() => null); // { url: version }
  if (!want) return { fetched: 0 };
  // An empty list (a copy of the trip not loaded yet) never means "delete everything this phone saved".
  if (!Object.keys(want).length) return { fetched: 0 };
  const c = await caches.open(MEDIA);
  const idxRes = await c.match(INDEX);
  let idx = {};
  try { idx = idxRes ? await idxRes.json() : {}; } catch { idx = {}; } // a damaged index just means "check everything again"
  // Tiles and photos never change under the same address (version "1"): a copy we already have is kept as it is,
  // whatever version it was saved with (phones upgrading from the first version keep their tiles).
  for (const u of Object.keys(idx)) if (want[u] === "1") idx[u] = "1";
  // Drop files that are gone or changed.
  // A file the server doesn't have (404) is tried again a day later, not on every start.
  const missing = (u) => typeof idx[u] === "string" && idx[u].startsWith("miss:") && Date.now() - Number(idx[u].slice(5)) < 86_400_000 && u in want;
  for (const u of Object.keys(idx)) if (want[u] !== idx[u] && !missing(u)) { await c.delete(u); delete idx[u]; }
  const todo = Object.keys(want).filter((u) => idx[u] !== want[u] && !missing(u));
  const total = todo.length;
  let fetched = 0, done = 0, lastSaved = 0, packs = true, offline = false;
  const saved = async (u) => {
    idx[u] = want[u]; fetched++; done++;
    if (done - lastSaved >= 40) { lastSaved = done; await c.put(INDEX, new Response(JSON.stringify(idx))); post({ type: "media-progress", done, total, final: false }); }
  };
  const one = async (u) => {
    const r = await fetch(u, { cache: "reload" });
    if (r.ok && r.status === 200) { await c.put(u, r); await saved(u); return; }
    done++;
    if (r.status === 404) idx[u] = `miss:${Date.now()}`;
  };
  const worker = async () => {
    while (todo.length && !offline) {
      const urls = todo.splice(0, packs ? PACK : 1);
      try {
        if (!packs) { await one(urls[0]); continue; }
        const r = await fetch("/api/pack", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ urls }) });
        if (!r.ok) { if (r.status === 404 || r.status === 405) { packs = false; todo.unshift(...urls); } else offline = true; continue; }
        const buf = await r.arrayBuffer(), n = new DataView(buf).getUint32(0);
        const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
        let o = 4 + n;
        const got = new Set();
        for (const f of head) {
          got.add(f.u);
          if (f.n < 0) { await one(f.u).catch(() => {}); continue; } // not stored yet: its own address draws it
          await c.put(f.u, new Response(buf.slice(o, o + f.n), { headers: { "content-type": f.type, "Cache-Control": "private, max-age=31536000, immutable" } }));
          o += f.n;
          await saved(f.u);
        }
        if (!got.size) { offline = true; continue; } // an answer about none of them (not our server): stop, try next time
        todo.unshift(...urls.filter((u) => !got.has(u))); // didn't fit in this answer: next pack
      } catch { offline = true; } // offline or the connection dropped: try next time
    }
  };
  await Promise.all([worker(), worker()]);
  await c.put(INDEX, new Response(JSON.stringify(idx)));
  post({ type: "media-progress", fetched, total: Object.keys(want).length, final: true });
  return { fetched };
}
async function post(msg) { for (const cl of await self.clients.matchAll()) cl.postMessage(msg); }

self.addEventListener("message", (e) => {
  if (e.data?.type !== "sync-media") return;
  syncing ??= syncMedia(e.data.media).finally(() => { syncing = null; });
  e.waitUntil(syncing);
});
