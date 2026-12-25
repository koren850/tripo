// The seconds of a deploy, when Cloudflare answers with files of the old and of the new version in turns (test/cloud/rollout.mjs
// sees that happen). A phone that opens the site just then must start by itself, and the next time too.
//   test/local.sh mixed-files                                            dist/, and an older version made from it
//   node test/mixed-files.mjs <folder of a build> [<folder of an older build>]
// With a small file server of its own: no Worker, no trip.
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const NEW = process.argv[2] || fileURLToPath(new URL("../dist", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "mixed-"));
const OLD = process.argv[3] || older();
/** The same app as an older version: every code file has another name, in the page, the list and the code itself. */
function older() {
  const dir = join(temp, "old");
  cpSync(NEW, dir, { recursive: true });
  const code = readdirSync(join(dir, "assets")).filter((f) => f.endsWith(".js"));
  const { version } = JSON.parse(readFileSync(join(dir, "precache.json"), "utf8"));
  const names = new RegExp(code.map((f) => f.replaceAll(".", "\\.")).join("|"), "g");
  const change = (/** @type {string} */ file) =>
    writeFileSync(
      file,
      readFileSync(file, "utf8")
        .replace(names, (f) => f.replace(/\.js$/, "0.js"))
        .replaceAll(version, [...version].reverse().join("")),
    );
  for (const f of ["index.html", "precache.json", "sw.js", ...code.map((x) => `assets/${x}`)]) change(join(dir, f));
  for (const f of code) renameSync(join(dir, "assets", f), join(dir, "assets", f.replace(/\.js$/, "0.js")));
  return dir;
}
const TYPES = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};
/** deploying: both versions are there. Files that are answered from the old version (also the page), and files that are not there yet. */
let deploying = false;
let fromOld = /** @type {(path: string) => boolean} */ (() => false);
let missing = /** @type {(path: string) => boolean} */ (() => false);
let fails = 0;
const ok = (name, yes) => {
  console.log(`${yes ? "  ✓" : "  ✗"} ${name}`);
  if (!yes) fails++;
};
const server = http.createServer((req, res) => {
  const p = new URL(req.url || "/", "http://localhost").pathname;
  if (p.startsWith("/api/")) {
    const mine = p === "/api/me/trips";
    res
      .writeHead(mine ? 200 : 401, { "content-type": "application/json" })
      .end(mine ? '{"trips":[]}' : '{"error":"unauthorized"}');
    return;
  }
  const from = !deploying ? [NEW] : fromOld(p) ? [OLD, NEW] : [NEW, OLD];
  const file = p !== "/" && !missing(p) && from.map((d) => join(d, p)).find((f) => existsSync(f)); // (a file that isn't there: the page, as on Cloudflare)
  res
    .writeHead(200, {
      "content-type": file ? TYPES[extname(p)] || "application/octet-stream" : "text/html",
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
    })
    .end(readFileSync(file || join(deploying && fromOld("/") ? OLD : NEW, "index.html")));
});
await new Promise((r) => {
  server.listen(0, "127.0.0.1", () => r(0));
});
const base = `http://localhost:${/** @type {any} */ (server.address()).port}/`;
const browser = await chromium.launch();
const phone = async () => (await browser.newContext()).newPage();
const started = (page, ms = 10_000) =>
  page.waitForSelector(".getin", { timeout: ms }).then(
    () => true,
    () => false,
  );
const starts = async (page) => {
  await page.goto(base);
  return started(page);
};
/** Either it installed (and then must be whole) or it refused the mixed files: both are fine, what counts is the next start. */
const settled = (page) =>
  Promise.race([
    page.evaluate(() => navigator.serviceWorker.ready.then(() => 1)),
    new Promise((r) => setTimeout(r, 5000)),
  ]);

for (const [what, old] of /** @type {[string, (p: string) => boolean][]} */ ([
  ["the old page, everything else new", (p) => p === "/"],
  ["the new service worker, the old list", (p) => p === "/precache.json"],
])) {
  fromOld = old;
  deploying = true;
  const a = await phone();
  ok(`${what}: the app starts`, await starts(a));
  await settled(a);
  deploying = false;
  for (const n of ["the next time", "and the time after"]) {
    ok(`${what}: ${n} it starts too`, await starts(a));
    await a.waitForTimeout(2000);
  }
  ok(
    `${what}: a service worker looks after the page in the end`,
    await until(() => a.evaluate(() => !!navigator.serviceWorker.controller)),
  );
  await a.context().setOffline(true);
  const opened = await a
    .reload()
    .then(() => a.waitForSelector(".homepage .btn", { timeout: 10_000 }))
    .then(
      () => true,
      () => false,
    );
  ok(`${what}: the app then works without a connection`, opened);
  await a.context().close();
}
{
  // Two tabs, and a new version comes: the tab that is in use keeps its own version, also for screens it hasn't opened yet.
  fromOld = () => true;
  deploying = true;
  const a = await phone();
  const code = (page) =>
    page.evaluate(
      () => new URL(/** @type {any} */ (document.querySelector('script[type="module"][src]')).src).pathname,
    );
  ok(
    "the older version starts",
    (await starts(a)) && (await until(() => a.evaluate(() => !!navigator.serviceWorker.controller))),
  );
  await a.reload();
  await started(a);
  await a.mouse.click(5, 5);
  await a.evaluate(() => {
    /** @type {any} */ (window).same = true;
  });
  const old = await code(a);
  const part = readdirSync(join(OLD, "assets")).find((f) => /^PlaceForm-.*\.js$/.test(f));
  deploying = false;
  const b = await a.context().newPage();
  await b.addInitScript(() => {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      /** @type {any} */ (window).changed = true;
    });
  });
  await starts(b);
  // (Loading it again and again would only put off the browser's look for a new version.)
  ok("a second tab brings the new version", await until(() => b.evaluate(() => /** @type {any} */ (window).changed)));
  await b.waitForTimeout(1000);
  ok(
    "but never loads itself again in front of the person, not even when it was just opened",
    (await b.evaluate(() => /** @type {any} */ (window).changed === true)) && (await code(b)) === old,
  );
  await starts(b);
  ok("opened the next time, it is the new version", (await code(b)) !== old);
  await a.context().setOffline(true);
  ok(
    "the first one is not loaded again, and gets its own files, also without a connection",
    await a.evaluate(
      (f) =>
        /** @type {any} */ (window).same &&
        import(`/assets/${f}`).then(
          () => true,
          () => false,
        ),
      part,
    ),
  );
  await a
    .evaluate(() => {
      Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    })
    .catch(() => {});
  ok(
    "put away, it changes over, and starts",
    (await until(async () => (await code(a)) !== old)) &&
      (await a.waitForSelector(".homepage .btn", { timeout: 10_000 }).then(
        () => true,
        () => false,
      )),
  );
  await a.context().close();
}
for (const [what, gone] of /** @type {[string, RegExp][]} */ ([
  ["the page's own code isn't there yet", /\/assets\/index-[^/]+\.js$/],
  ["a later part isn't there yet", /\/assets\/Home-[^/]+\.js$/],
])) {
  let asked = 0;
  missing = (p) => gone.test(p) && ++asked <= 2;
  const b = await phone();
  await b.goto(base);
  ok(
    `${what}: the page says so, with a way to load it again`,
    await b.waitForSelector("#starting a", { timeout: 10_000 }).then(
      () => true,
      () => false,
    ),
  );
  ok(`${what}: the page starts by itself as soon as it is`, await started(b, 30_000));
  await b.context().close();
}
missing = (p) => /\/assets\/index-[^/]+\.js$/.test(p);
const c = await phone();
let loads = 0;
c.on("domcontentloaded", () => {
  loads++;
});
await c.addInitScript(() => {
  const wait = window.setTimeout;
  /** @type {any} */ (window).setTimeout = (f, ms, ...x) => wait(f, ms / 100, ...x);
}); // the pauses between the tries
await c.goto(base);
await c.waitForTimeout(3000);
ok(
  "code that never comes: it tries a few times and then leaves it to the person",
  loads === 5 && /didn’t load/.test((await c.textContent("#starting")) || ""),
);

async function until(fn, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 200)))
    if (await fn().catch(() => false)) return true;
  return false;
}
await browser.close();
server.close();
rmSync(temp, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
