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
/** Where the bare app page comes from: an address that no trip can have (lib/schema.js, RESERVED_SLUGS). At "/" the Worker
 *  adds words for strangers and search engines, which must not flash up in a trip that opens from here. */
const PAGE = "/home";
const inflight = new Map(); // photos being fetched right now

/* ---------- a new version: saved whole, or not at all ---------- */
/** The list of this version's files, made by the build. */
const manifest = () =>
  fetch(`/precache.json?v=${VERSION}`, { cache: "no-store" }).then((r) => {
    if (!r.ok) throw new Error("manifest");
    return r.json();
  });
const isHtml = (res) => (res.headers.get("content-type") || "").includes("text/html");
/** Throws when this isn't the app's page, or is that of another version. files: those of this version. */
function checkPage(html, files) {
  const code = [...html.matchAll(/["'](\/assets\/[^"']+)["']/g)].map((match) => match[1]);
  const other = code.filter((path) => !files.includes(path));
  if (!code.length) throw new Error("not the app's page"); // a hotel's sign-in page: kept, it would be the app from then on
  if (other.length) throw new Error(`the page is of another version: ${other[0]}`);
}
/** Save the page and all its code as one version, or nothing. */
async function saveShell() {
  // In the seconds of a deploy, Cloudflare answers with files of the old and of the new version in turns. A mix must not be
  // kept: an old page under the new version would ask for code that is gone, at every start, until the next release. So
  // this fails, the version before stays, and the browser tries again at the next visit.
  const list = await manifest();
  if (list.version !== VERSION) throw new Error(`the list is of version ${list.version}`);
  const cache = await caches.open(SHELL);
  await Promise.all(
    list.shell.map(async (path) => {
      // no-cache: the server is asked about every file, but what the page has just loaded doesn't come a second time.
      const res = await fetch(path === "/" ? PAGE : path, { cache: "no-cache" });
      // A file that isn't there is answered with the app page: that must not be kept under its name.
      if (!res.ok || (path !== "/" && isHtml(res))) throw new Error(`missing: ${path}`);
      if (path === "/") checkPage(await res.clone().text(), list.shell);
      await cache.put(path, res);
    }),
  );
  await cache.put("/precache.json", new Response(JSON.stringify(list)));
  await self.skipWaiting();
}
self.addEventListener("install", (e) => {
  e.waitUntil(saveShell());
});

/** Whether a version was saved to the end: its list is written last. */
const isWhole = async (shell) => !!(await (await caches.open(shell)).match("/precache.json"));
/** Keep the previous shell for one version, so a page that is still open can lazy-load its chunks. */
async function dropOldShells() {
  const isOld = (name) => name.startsWith(SHELL_NAME) && name !== SHELL;
  const old = (await caches.keys()).filter(isOld);
  const whole = await Promise.all(old.map(isWhole));
  const previous = old.filter((_, i) => whole[i]).at(-1);
  for (const name of await caches.keys()) if (isOld(name) && name !== previous) await caches.delete(name);
}
self.addEventListener("activate", (e) => {
  e.waitUntil(dropOldShells().then(() => self.clients.claim()));
});

/* ---------- requests ---------- */
/** From this version's files, else from those of the one before. */
async function fromShell(req) {
  const cache = await caches.open(SHELL);
  return (await cache.match(req, { ignoreSearch: true })) || caches.match(req, { ignoreSearch: true });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const path = url.pathname;
  const photoOf = PHOTO.exec(path);
  if (photoOf && req.mode !== "navigate") {
    e.respondWith(photo(req, path, `tm-media-${photoOf[1]}`));
    return;
  }
  if (WORKER.test(path) || PACK.test(path) || path === "/sw.js") return;

  if (req.mode === "navigate") {
    // Instant start from the saved shell; the network is only needed the very first time.
    e.respondWith((async () => (await fromShell("/")) || fetch(req))());
    return;
  }
  // Hashed build files, fonts, icons, manifest.
  e.respondWith((async () => (await fromShell(req)) || fetch(req))());
});

/** A photo from the trip's cache, else from the server, and then kept there. */
async function photo(req, path, cacheName) {
  const saved = await caches.match(path, { cacheName });
  if (saved) return saved;
  // The list and the map may ask for the same photo at once: one request, shared.
  let job = inflight.get(path);
  if (!job) {
    job = fetch(req).then(async (res) => {
      // Kept only while the app has a cache for this trip: signing out removes it, and a late photo must not bring it back.
      // And only a picture: a hotel's sign-in page also answers 200, and would stand in the photo's place for good.
      const isPicture = res.status === 200 && (res.headers.get("content-type") || "").startsWith("image/");
      if (isPicture && (await caches.has(cacheName)))
        await (await caches.open(cacheName)).put(path, res.clone()).catch(() => {});
      return res;
    });
    inflight.set(path, job);
    job.finally(() => inflight.delete(path)).catch(() => {});
  }
  return (await job).clone();
}
