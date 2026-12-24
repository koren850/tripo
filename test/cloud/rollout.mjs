// The first minutes after a deploy: for how long Cloudflare answers with files of the old and of the new version in turns,
// and whether a phone that opens the site for the first time just then ends up with an app that starts.
//   BASE=https://… DEPLOY=<command that deploys a build with other code> node test/cloud/rollout.mjs
// Looks at static files only, and at the page a stranger sees: next to no requests to the Worker. PHONES (8), one every EVERY
// (5) seconds; SECONDS (150) of looking.
import { spawn } from "node:child_process";
import { BASE, device, done, ok, sleep } from "../helpers.mjs";

const ask = async (path) => {
  const r = await fetch(BASE + path, { cache: "no-store" });
  return { type: r.headers.get("content-type") || "", text: await r.text() };
};
const scriptOf = (html) => /src="(\/assets\/index-[^"]+)"/.exec(html)?.[1];
const oldScript = scriptOf((await ask("/")).text);
const oldVersion = JSON.parse((await ask("/precache.json")).text).version;
const t0 = Date.now();
let deployed = 0;
let code = /** @type {number | null} */ (null);
spawn(process.env.DEPLOY || "false", { shell: true, stdio: "ignore" }).on("close", (c) => {
  deployed = Date.now();
  code = c;
});

/* ---------- what the site answers, twice a second ---------- */
const seen = /** @type {{at: number, page: string, list: string, mixed: boolean}[]} */ ([]);
let looking = true;
const look = (async () => {
  while (looking) {
    const at = Date.now();
    try {
      const page = scriptOf((await ask("/")).text);
      const script = await ask(page);
      const list = JSON.parse((await ask("/precache.json")).text).version;
      seen.push({
        at,
        page: page === oldScript ? "old" : "new",
        list: list === oldVersion ? "old" : "new",
        mixed: !script.type.includes("javascript"),
      });
    } catch {
      /* asked again */
    }
    await sleep(Math.max(0, 500 - (Date.now() - at)));
  }
})();
for (let i = 0; i < 1200 && !seen.some((s) => s.page === "new" || s.list === "new" || s.mixed) && code !== 1; i++)
  await sleep(100);

/* ---------- phones that open the site for the first time meanwhile ---------- */
const phones = [];
for (let i = 0; i < Number(process.env.PHONES || 8); i++) {
  const from = Date.now();
  const d = await device({ who: `phone ${i + 1}`, worker: true });
  await d.p.goto(`${BASE}/`);
  const opened = await d.has(".getin", 15_000);
  await d.until(() => navigator.serviceWorker.ready.then(() => true), undefined, 8000);
  phones.push({ d, opened, at: from });
  await sleep(Math.max(0, Number(process.env.EVERY || 5) * 1000 - (Date.now() - from)));
}
await sleep(Math.max(0, Number(process.env.SECONDS || 150) * 1000 - (Date.now() - (deployed || Date.now()))));
looking = false;
await look;
ok("deployed", code === 0);
const first = seen.find((s) => s.page === "new" || s.list === "new")?.at || 0;
const after = seen.filter((s) => s.at >= first);
const odd = after.filter((s) => s.page === "old" || s.list === "old" || s.mixed);
const sec = (t) => `${((t - deployed) / 1000).toFixed(0)} s`;
console.log(
  `  the new version was first seen ${sec(first)} after the command had ended; the last answer of the old one ${odd.length ? sec(odd.at(-1).at) : "never"} after it`,
);
console.log(
  `  of ${after.length} looks since then: ${after.filter((s) => s.page === "old").length} old pages, ${after.filter((s) => s.list === "old").length} old file lists, ${after.filter((s) => s.page !== s.list).length} page and list of different versions, ${after.filter((s) => s.mixed).length} pages whose code was not there`,
);

/* ---------- and now that all is calm ---------- */
const now = scriptOf((await ask("/")).text);
for (const { d, opened, at } of phones) {
  const kept = await d.p
    .evaluate(async () => {
      const out = [];
      for (const k of (await caches.keys()).filter((x) => x.startsWith("tm-shell-"))) {
        const c = await caches.open(k);
        const page = await (await c.match("/"))?.text();
        const script = /src="(\/assets\/index-[^"]+)"/.exec(page || "")?.[1];
        const list = await (await c.match("/precache.json"))?.json();
        out.push({
          version: k.slice(9),
          list: list?.version,
          page: !!page,
          script,
          whole: !!script && !!(await c.match(script)),
        });
      }
      return out;
    })
    .catch(() => []);
  // Starts like any later day: twice, so that a newer service worker had its chance.
  d.errors.length = 0;
  let starts = false;
  for (let i = 0; i < 2; i++) {
    await d.p.goto(`${BASE}/`);
    starts = await d.has(".getin", 15_000);
  }
  const has = await d.p.evaluate(() => {
    const s = /** @type {any} */ (document.querySelector('script[type="module"][src]'));
    return s ? new URL(s.src).pathname : "";
  });
  ok(
    `${d.who}, opened ${sec(at)} after the deploy: the app starts afterwards`,
    starts,
    `${opened ? "opened" : "did not open"} at first; keeps ${kept.map((k) => `${k.version} (list ${k.list}, its page's code ${k.whole ? "kept" : "MISSING"})`).join(", ") || "nothing"}`,
  );
  ok(
    `${d.who}, opened ${sec(at)} after the deploy: the app has the version that is online`,
    has === now,
    `${has} / ${now}`,
  );
}
console.log(`(${Math.round((Date.now() - t0) / 1000)} s)`);
await done();
