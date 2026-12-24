// Service worker (generated at build from web/sw.template.js; __VERSION__ changes on every build so phones pick up updates).
// One for the whole site: the home page and every trip.
// - App shell (HTML + hashed JS/CSS/fonts, listed in precache.json): saved at install, served from cache first, so the app
//   starts instantly, even on slow internet or none. Every page address (/, /<slug>/) is the same app page.
// - Photos: from the trip's own cache (tm-media-<trip id>), which the app fills (web/src/data/media.ts); one that isn't
//   there yet is fetched and kept. Their addresses never change (a new photo gets a new id), so a saved copy is always right.
// - Ready-made translations: the app keeps the one it needs itself (web/src/i18n/packs.ts), so its requests go to the network.
// - Live data and the Worker's own pages (/api, /t, /join, /setup, /mcp) are never answered from here.
const VERSION = "__VERSION__";
const SHELL_NAME = "tm-shell-";
const SHELL = SHELL_NAME + VERSION;
const WORKER = /^\/(api|t|join|setup|mcp)(\/|$)/;
const PACK = /^\/assets\/lang-[^/]+\.json$/;
const PHOTO = /^\/t\/([a-z0-9]+)\/api\/blob\/[0-9a-f]{32}(-s)?$/;
const inflight = new Map(); // photos being fetched right now

const manifest = () =>
  fetch(`/precache.json?v=${VERSION}`, { cache: "no-store" }).then((r) => {
    if (!r.ok) throw new Error("manifest");
    return r.json();
  });

self.addEventListener("install", (e) => {
  e.waitUntil(
    (async () => {
      // In the seconds of a deploy, Cloudflare answers with files of the old and of the new version in turns. A mix must not be
      // kept: an old page under the new version would ask for code that is gone, at every start, until the next release. So
      // this fails, the version before stays, and the browser tries again at the next visit.
      const m = await manifest();
      if (m.version !== VERSION) throw new Error(`the list is of version ${m.version}`);
      const c = await caches.open(SHELL);
      await Promise.all(
        m.shell.map(async (u) => {
          // no-cache: the server is asked about every file, but what the page has just loaded doesn't come a second time.
          const r = await fetch(u, { cache: "no-cache" });
          // A file that isn't there is answered with the app page: that must not be kept under its name.
          if (!r.ok || (u !== "/" && (r.headers.get("content-type") || "").includes("text/html")))
            throw new Error(`missing: ${u}`);
          if (u === "/") {
            const code = [...(await r.clone().text()).matchAll(/["'](\/assets\/[^"']+)["']/g)].map((x) => x[1]);
            const other = code.filter((x) => !m.shell.includes(x));
            if (!code.length) throw new Error("not the app's page"); // a hotel's sign-in page: kept, it would be the app from then on
            if (other.length) throw new Error(`the page is of another version: ${other[0]}`);
          }
          await c.put(u, r);
        }),
      );
      await c.put("/precache.json", new Response(JSON.stringify(m)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      // Keep the previous shell for one version, so a page that is still open can lazy-load its chunks.
      const shells = (await caches.keys()).filter((k) => k.startsWith(SHELL_NAME) && k !== SHELL);
      const keep = (
        await Promise.all(shells.map(async (k) => [k, (await (await caches.open(k)).match("/precache.json")) ? 1 : 0]))
      )
        .filter(([, ok]) => ok)
        .slice(-1)
        .map(([k]) => k);
      for (const k of await caches.keys())
        if (k.startsWith(SHELL_NAME) && k !== SHELL && !keep.includes(k)) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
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
  if (PHOTO.test(p) && req.mode !== "navigate") {
    e.respondWith(photo(req, p, `tm-media-${PHOTO.exec(p)[1]}`));
    return;
  }
  if (WORKER.test(p) || PACK.test(p) || p === "/sw.js") return;

  if (req.mode === "navigate") {
    // Instant start from the saved shell; the network is only needed the very first time.
    e.respondWith((async () => (await fromShell("/")) || fetch(req))());
    return;
  }
  // Hashed build files, fonts, icons, manifest.
  e.respondWith((async () => (await fromShell(req)) || fetch(req))());
});

async function photo(req, p, name) {
  const hit = await caches.match(p, { cacheName: name });
  if (hit) return hit;
  // The list and the map may ask for the same photo at once: one request, shared.
  let job = inflight.get(p);
  if (!job) {
    job = fetch(req).then(async (res) => {
      // Kept only while the app has a cache for this trip: signing out removes it, and a late photo must not bring it back.
      // And only a picture: a hotel's sign-in page also answers 200, and would stand in the photo's place for good.
      if (
        res.status === 200 &&
        (res.headers.get("content-type") || "").startsWith("image/") &&
        (await caches.has(name))
      )
        await (await caches.open(name)).put(p, res.clone()).catch(() => {});
      return res;
    });
    inflight.set(p, job);
    job.finally(() => inflight.delete(p)).catch(() => {});
  }
  return (await job).clone();
}
