// For the app's tests (test/*.mjs, run by test/local.sh): a trip of the test's own, phones signed in the way people do
// it, waiting instead of sleeping, and the outside map and search services answered here (test/stubs.mjs).
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join as path } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium, devices, webkit } from "playwright";
import sharp from "sharp";
import { importTrip, openArchive } from "../lib/archive.ts";
import { GEOCODER, TILE_HOST } from "../lib/geo.ts";
import { LIMITS } from "../lib/schema.ts";
import { BASE, addPerson, confirm, createPasskey, join, newHost, newTrip, ok as must, phone } from "./api/helpers.mjs";
import { keep, watch } from "./evidence.mjs";
import { sampleArchive } from "./fixtures/sample.mjs";
import { stubOutside, stubProxy } from "./stubs.mjs";

export { BASE, addPerson, must, phone };
const STATE = process.env.STATE || "";

/* ---------- checks ---------- */
let fails = 0;
let pictures = Promise.resolve();
/** One line per check; a failed one makes the test fail at done(). */
export const ok = (name, yes, info = "") => {
  console.log(`${yes ? "  ✓" : "  ✗"} ${name}${info !== "" ? ` — ${info}` : ""}`);
  if (!yes) {
    fails++;
    pictures = pictures.then(() => keep(name));
  }
};
/** Wait. To wait for something to happen, use until or d.until. */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A test that hangs or breaks off says so and fails, instead of holding up the others.
const broken = async (/** @type {string} */ why) => {
  console.log(`  ✗ ${why}`);
  await keep("broken-off");
  process.exit(1);
};
setTimeout(broken, 10 * 60_000, "not finished after 10 minutes").unref();
process.on("uncaughtException", (e) =>
  broken(`broken off: ${e?.stack || e}${e?.cause ? `\n${/** @type {any} */ (e.cause).stack || e.cause}` : ""}`),
);
/** Ask again until fn (may be async, may throw) answers something true. false after ms: the check that uses it fails. A
 *  question that gets no answer in 30 s is dropped and asked again. */
export async function until(fn, ms = 20_000) {
  for (const end = Date.now() + ms; ;) {
    let timer;
    const late = new Promise((r) => {
      timer = setTimeout(() => r(false), 30_000);
    });
    const r = await Promise.race([
      Promise.resolve()
        .then(fn)
        .catch(() => false),
      late,
    ]);
    clearTimeout(timer);
    if (r) return r;
    if (Date.now() > end) return false;
    await sleep(100);
  }
}

/* ---------- the browser ---------- */
// Whatever is not answered by the stubs must not get out either: in this browser only the site under test has an address
// (test/trip-config.mjs also runs against a real one).
// TEST_BROWSER=webkit: the engine of Safari, which has no such switch; there everything outside goes to a proxy of ours.
export const WEBKIT = process.env.TEST_BROWSER === "webkit";
// REAL_MAP=1 (Chromium; test/cloud/map.mjs): the real map and search services answer, for a look at the real thing. Never in the full run.
export const REAL_MAP = process.env.REAL_MAP === "1";
const HOST = new URL(BASE).hostname;
const DEPLOYED = HOST !== "localhost";
const proxy = WEBKIT ? await stubProxy() : null;
/** The one browser of this test. */
export const browser = proxy
  ? await webkit.launch({ proxy: { server: proxy.server, bypass: HOST } })
  : await chromium.launch({
      args: [
        `--host-resolver-rules=${["MAP * ~NOTFOUND", HOST, ...(REAL_MAP ? [TILE_HOST, GEOCODER.url].map((u) => new URL(u).hostname) : [])].join(", EXCLUDE ")}`,
        "--enable-unsafe-swiftshader",
      ],
    });
/** Requests of the browsers here that ran the Worker (wrangler.jsonc, run_worker_first): what counts toward the free plan. */
let ran = 0;
export const requestsSoFar = () => ran;
const opened = [];
/** Close, report, and end the process. Errors on a page and requests to unknown outside hosts count as failures. */
export async function done() {
  for (const d of opened) {
    if (d.errors.length) ok(`no errors on ${d.who}'s page`, false, d.errors.join(" | ").slice(0, 600));
    if (d.outside.escaped.length)
      ok("no request to a host the app doesn't need", false, [...new Set(d.outside.escaped)].join(" ").slice(0, 400));
  }
  if (proxy?.escaped.length)
    ok("no request to a host the app doesn't need", false, [...new Set(proxy.escaped)].join(" ").slice(0, 400));
  await pictures;
  await browser.close();
  if (DEPLOYED) console.log(`(${ran} requests of these browsers ran the Worker)`);
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
}

/** Shortcuts for one page. */
function pageOf(p, who) {
  const d = {
    p,
    who,
    /** Poll in the page. (waitForFunction needs eval, which the app's security policy forbids.) */
    until: (fn, arg, ms) => until(() => p.evaluate(fn, arg), ms),
    has: (sel, ms) => d.until((s) => !!document.querySelector(s), sel, ms),
    gone: (sel, ms) => d.until((s) => !document.querySelector(s), sel, ms),
    says: (sel, text, ms) =>
      d.until(([s, x]) => (document.querySelector(s)?.textContent || "").includes(x), [sel, text], ms),
    text: (sel) => p.evaluate((s) => document.querySelector(s)?.textContent || "", sel),
    texts: (sel) => p.evaluate((s) => [...document.querySelectorAll(s)].map((x) => (x.textContent || "").trim()), sel),
    count: (sel) => p.evaluate((s) => document.querySelectorAll(s).length, sel),
    /** A click by script, also on what the drawer covers. Waits for it to be there, and not greyed out. */
    async click(sel) {
      if (
        !(await d.until((s) => {
          const x = /** @type {any} */ (document.querySelector(s));
          if (!x || x.disabled) return false;
          x.click();
          return true;
        }, sel))
      )
        throw new Error(`${who}: no ${sel} to click at ${p.url()}`);
    },
    /** Click the one of these whose text fits. @param {string} sel @param {RegExp} re */
    async clickText(sel, re) {
      const hit = await d.until(
        ([s, r, f]) => {
          const x = [...document.querySelectorAll(s)].find(
            (e) => new RegExp(r, f).test((e.textContent || "").trim()) && !(/** @type {any} */ (e).disabled),
          );
          /** @type {any} */ (x)?.click();
          return !!x;
        },
        [sel, re.source, re.flags],
      );
      if (!hit) throw new Error(`${who}: no ${sel} saying ${re} at ${p.url()}`);
    },
    /** The ids of the places in the list, in order. */
    cards: () =>
      p.evaluate(() => [...document.querySelectorAll("#scroll .card")].map((x) => /** @type {any} */ (x).dataset.id)),
    /** Until the list has that many cards, and all of its portions are drawn (web/src/ui/list/Cards.tsx). */
    loaded: (n = 100, ms = 60_000) =>
      d.until(
        (n) => document.querySelectorAll("#scroll .card").length >= n && !document.querySelector("#scroll [data-gap]"),
        n,
        ms,
      ),
    /** After opening a trip's address: the list is there, or the place that the address names. */
    there: () =>
      d.until(() => document.querySelector(".dtitle") || document.querySelector("#scroll .card"), undefined, 30_000),
    live: () => d.has(".livedot.on", 30_000),
    /** From the list; a done place waits folded at its end. Found and pressed in one step: between two, a change that was
     *  made while the page was closed can arrive and fold the place away. */
    openPlace: async (id) => {
      const pressed = await d.until((s) => {
        const card = /** @type {any} */ (document.querySelector(s));
        const fold = /** @type {any} */ (document.querySelector('#doneFold[aria-expanded="false"]'));
        (card || fold)?.click();
        return !!card;
      }, `[data-id="${id}"]`);
      if (!pressed) throw new Error(`${who}: no ${id} in the list at ${p.url()}`);
      if (!(await d.has(".dtitle"))) throw new Error(`${who}: ${id} didn't open`);
    },
    back: () => p.evaluate(() => /** @type {any} */ (document.querySelector("#back"))?.click()),
    /** Leave whatever is open, back to the list. */
    async toList() {
      for (let i = 0; i < 5 && (await d.count("#back")); i++) {
        await d.back();
        await sleep(50);
      }
      await d.gone("#scroll [data-gap]", 10_000); // (what was on the screen is there at once, the rest a moment later)
    },
    toast: () => d.text("#toast"),
    /** Until a message with this text has been shown, also one that is gone again: they stay for 4 to 10 s. Each counts once. */
    toasted: (text, ms) =>
      d.until(
        (x) => {
          const all = /** @type {any} */ (window).__toasts || [];
          const i = all.findIndex((y) => y.includes(x));
          if (i >= 0) all.splice(0, i + 1);
          return i >= 0;
        },
        text,
        ms,
      ),
    /** The messages since the last one that toasted() found. */
    toasts: () => p.evaluate(() => /** @type {any} */ (window).__toasts || []),
  };
  return d;
}
/**
 * A new phone with nothing on it: {ctx, outside, errors} and the shortcuts for its page. worker: true lets the service
 * worker run (offline tests); otherwise it is blocked, which keeps tests light.
 */
export async function device({ model = "Pixel 7", worker = false, who = "a stranger", ...options } = {}) {
  const ctx = await browser.newContext({
    ...devices[model],
    serviceWorkers: worker ? "allow" : "block",
    ignoreHTTPSErrors: WEBKIT,
    ...options,
  });
  ctx.on("requestfinished", async (r) => {
    if (
      r.url().startsWith(`${BASE}/`) &&
      /^\/(api|t|join|setup|mcp)(\/|$)/.test(new URL(r.url()).pathname) &&
      !(await r.response().catch(() => null))?.fromServiceWorker()
    )
      ran++;
  });
  const close = ctx.close.bind(ctx);
  ctx.close = async (o) => {
    await pictures;
    return close(o);
  }; // not before the pictures of a failed check are taken
  const about = {
    ctx,
    outside: await stubOutside(ctx, BASE, REAL_MAP),
    errors: /** @type {string[]} */ ([]),
    trip: /** @type {any} */ (null),
    api: /** @type {any} */ (null),
  };
  opened.push({ who, ...about });
  return tab({ who, ...about });
}
let uses = 0;
/** A device with a passkey store (as Face ID, Windows Hello or a phone's screen lock). verified: the person's face or PIN. */
export async function keyDevice(who, { verified = true, ...o } = {}) {
  const d = await device({ who, ...o });
  const cdp = await d.ctx.newCDPSession(d.p);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: verified,
      automaticPresenceSimulation: true,
    },
  });
  return Object.assign(d, {
    verified: (yes) => cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: yes }),
    /** The device has no such passkey any more. */
    lose: (credential) =>
      cdp.send("WebAuthn.removeCredential", { authenticatorId, credentialId: credential.credentialId }),
    keys: async () => (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials,
    /** The same passkey on this device, as a password manager brings it along. Those don't count their uses, this one
     *  does, so it always starts above what the server has seen: a count that goes back is refused as a copied key. */
    async bring(credential) {
      await cdp
        .send("WebAuthn.removeCredential", { authenticatorId, credentialId: credential.credentialId })
        .catch(() => {});
      await cdp.send("WebAuthn.addCredential", {
        authenticatorId,
        credential: { ...credential, signCount: (uses += 100) },
      });
    },
  });
}
// The map's own worker can't load without a connection when the service worker is blocked, as it is in most tests.
const NO_WORKER = /Worker failed to load/;
// What Safari's engine calls a request that got no answer because there is no connection or the page is being left (Chromium's
// ERR_… below), to the map or to our own site. The app handles both. A map that is really refused is not drawn, and other
// checks look at that.
const UNANSWERED = new RegExp(
  `^(Fetch API cannot load )?\\S*(${[TILE_HOST, BASE].map((u) => new URL(u).host.replaceAll(".", "\\.")).join("|")})/\\S* due to access control checks`,
);
/** Another tab of the same phone. */
export async function tab(d) {
  const p = await d.ctx.newPage();
  watch(p, d.who);
  await p.addInitScript(() => {
    const said = /** @type {any} */ (window.__toasts = /** @type {string[]} */ ([]));
    let last = "";
    new MutationObserver(() => {
      const now = document.querySelector("#toast")?.textContent || "";
      if (now && now !== last) said.push(now);
      last = now;
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  p.on("pageerror", (e) => {
    const what = String(e?.message || e?.stack || e);
    if (!NO_WORKER.test(what) && !UNANSWERED.test(what)) d.errors.push(what);
  });
  p.on("console", (m) => {
    if (
      m.type() === "error" &&
      !/Failed to load resource|ERR_|WebSocket connection/.test(m.text()) &&
      !NO_WORKER.test(m.text())
    )
      d.errors.push(m.text());
  });
  /** What came in over the live connection. */
  const news = /** @type {any[]} */ ([]);
  p.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      try {
        news.push(JSON.parse(String(payload)));
      } catch {
        /* pong */
      }
    }),
  );
  /** Until this page has heard of a document's version (with its form open, nothing on the screen tells). */
  const heard = async (col, id, version) => {
    const r = await until(() =>
      news.some((m) => m.type === "doc" && m.col === col && m.id === id && m.version >= version),
    );
    await sleep(100);
    return r;
  };
  return { ...d, ...pageOf(p, d.who), news, heard };
}

/* ---------- a phone whose position the test gives: __gps.at(lat, lng, metres) and __gps.fail(code) ---------- */
export const fakeGps = (ctx, granted = "granted") =>
  ctx.addInitScript((state) => {
    const watches = new Map();
    const once = [];
    let n = 0;
    const at = (lat, lng, accuracy) => ({ coords: { latitude: lat, longitude: lng, accuracy }, timestamp: Date.now() });
    const no = (code) => ({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
    Object.defineProperty(navigator, "geolocation", {
      value: {
        watchPosition: (yes, err) => {
          watches.set(++n, [yes, err]);
          return n;
        },
        clearWatch: (id) => watches.delete(id),
        getCurrentPosition: (yes, err) => once.push([yes, err]),
      },
    });
    navigator.permissions.query = /** @type {any} */ (async () => ({ state }));
    /** @type {any} */ (window).__gps = {
      watches,
      once,
      at: (lat, lng, acc = 15) => {
        for (const [yes] of [...watches.values(), ...once.splice(0)]) yes(at(lat, lng, acc));
      },
      fail: (code) => {
        for (const [, err] of [...watches.values(), ...once.splice(0)]) err(no(code));
      },
    };
  }, granted);
export const gps = (d, lat, lng, acc) =>
  d.p.evaluate(([a, b, c]) => /** @type {any} */ (window).__gps.at(a, b, c), [lat, lng, acc]);

/* ---------- trips ---------- */
let host;
/** The host's phone: the one test/local.sh made, or (run by hand on an empty server, or on a deployed one) a new one. */
export async function theHost() {
  const file = path(STATE, "host.json");
  return (host ||=
    !DEPLOYED && STATE && existsSync(file) ? phone(JSON.parse(readFileSync(file, "utf8"))) : await newHost());
}
/* A passkey check counts for five minutes. These two write the time of the last check straight into the local server's
   databases, only for one trip or the host, since other tests may be running on the same server. On a deployed Worker
   nobody can: there the passkey is really shown again, and really gets old. */
function setChecked(kind, mine, at) {
  let n = 0;
  for (const f of readdirSync(STATE, { recursive: true })
    .map(String)
    .filter((x) => x.includes(kind) && x.endsWith(".sqlite"))) {
    const db = new DatabaseSync(path(STATE, f), { timeout: 10_000 });
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'passkeys'").get() && mine(db))
      n += Number(db.prepare("UPDATE sessions SET passkey_at = ? WHERE passkey_at IS NOT NULL").run(at).changes);
    db.close();
  }
  if (!n) throw new Error("no passkey check found to change");
}
/** All passkey checks of this trip now happened ms ago. */
export async function checkedAgo(t, ms) {
  if (DEPLOYED) {
    if (ms > LIMITS.freshMs) await sleep(LIMITS.freshMs + 5000);
    else must(await confirm(t.owner, `/t/${t.id}/api`, t.owner.key));
    return;
  }
  setChecked("Trip", (db) => db.prepare("SELECT 1 FROM passkeys WHERE id = ?").get(t.owner.key.id), Date.now() - ms);
}
/** The host, as if they had just shown the passkey. */
export async function freshHost() {
  const h = await theHost();
  if (DEPLOYED) must(await confirm(h, "/api/host", h.key));
  else setChecked("Registry", () => true, Date.now() - 1000);
  return h;
}

/** An empty trip with its owner's phone (no browser): what test/api/helpers.mjs newTrip gives. */
export const emptyTrip = async (body) => newTrip(await theHost(), body);

/** A trip that is on a deployed Worker already, with its owner's phone: the host makes an invitation for the owner, whose older
 *  passkeys end. */
export async function existingTrip(slug) {
  const host = await freshHost();
  const { id } = must(await host.get("/api/trips")).trips.find((t) => t.slug === slug);
  const owner = await join(phone(), must(await host.post(`/api/trips/${id}/owner-link`)).join);
  owner.key = await createPasskey(owner, `/t/${id}/api`);
  const api = (p, m, path, b, h) => p.call(m, `/t/${id}/api/${path}`, b, h);
  for (const p of must(await api(owner, "GET", "people")))
    if (p.devices?.length) must(await api(owner, "POST", `people/${p.id}/signout`)); // room for this test's phones (not the one asking)
  return { id, slug, owner, api };
}
/** The sample trip (test/fixtures/sample.mjs), imported into a new trip the way the app does it. more: further
 *  places, as [id, data]; photos: how many of them have a photo of their own (manyPlaces). */
export async function sampleTrip(name = "Sample trip", more = /** @type {[string, any][]} */ ([]), photos = 0) {
  if (DEPLOYED && process.env.TRIP) return existingTrip(process.env.TRIP); // one that is as good as new: an import writes some 950 rows
  const file = path(STATE, "sample.zip");
  const own = more.length > 0; // (with places of its own: made anew)
  if (STATE && !own && !existsSync(file)) {
    const part = `${file}.${process.pid}`;
    writeFileSync(part, new Uint8Array(await (await sampleArchive()).arrayBuffer()));
    renameSync(part, file);
  }
  const t = await emptyTrip({ name, owner: "Me" });
  await importTrip(
    (p, init = {}) =>
      fetch(`${BASE}/t/${t.id}/api/${p}`, {
        ...init,
        headers: { ...init.headers, Cookie: t.owner.cookie(), Origin: BASE },
      }),
    // (read whole: a test that starts at the same moment may put its own copy in this one's place)
    await openArchive(STATE && !own ? new Blob([readFileSync(file)]) : await sampleArchive(more, photos)),
  );
  for (const id of ["anna", "ben"]) must(await t.api(t.owner, "PATCH", `people/${id}`, { max_devices: 5 })); // the tests open several phones each
  return t;
}
/** Places with a note from before there were comments: in a group its field shows only where there is one. */
export const oldNotes = async (t, ...ids) => {
  for (const id of ids) must(await t.api(t.owner, "PATCH", `doc/places/${id}`, { notes: "From before" }));
};
/** Every document of a trip, asked with its owner's phone: get(t, "places", "tasca") → {id, data, version, …}. */
export const docs = async (t) => must(await t.api(t.owner, "GET", "docs")).docs;
/** One document of a trip as the server has it now. */
export const get = async (t, col, id) => (await docs(t)).find((d) => d.col === col && d.id === id && !d.deleted);

/* ---------- signing in ---------- */
/** A one-time invitation for a person, made by the trip's owner. */
export const invite = async (t, id) => must(await t.api(t.owner, "POST", "invites", { person: id })).join;
/** Open an invitation as people do: look at the page, press its button. */
export async function press(d, link) {
  await d.p.goto(link);
  try {
    await Promise.all([
      d.p.waitForURL((u) => !u.pathname.startsWith("/join/"), { timeout: 60_000 }),
      d.p.click("form button"),
    ]);
  } catch (e) {
    throw new Error(
      `${d.who}: the invitation didn't open the trip, the page says: ${(await d.p.evaluate(() => document.body.innerText).catch(String)).slice(0, 200)}`,
      { cause: e },
    );
  }
}
/** Sign an owner in on this device with the passkey alone (made in software; test/passkeys.mjs uses the browser's own). */
export async function withPasskey(d, key) {
  if (!d.p.url().startsWith(BASE)) await d.p.goto(`${BASE}/i18n-keys.json`); // any page of the site that isn't the app
  const post = (url, body) =>
    d.p.evaluate(
      async ([u, b]) => {
        const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: b });
        return { status: r.status, body: await r.json() };
      },
      [url, JSON.stringify(body)],
    );
  const options = await post("/api/passkey/options", {});
  const r = await post("/api/passkey", { response: key.get(options.body, { userHandle: key.handle }) });
  if (r.status !== 200) throw new Error(`passkey sign-in: ${JSON.stringify(r)}`);
}
/**
 * A new phone signed in to a trip, with the app open. who: "anna" (the owner, by passkey), or the id of anyone else (by a
 * new invitation). cards: how many places to wait for. Adds api(method, path, body?, headers?): a request of that phone
 * outside the app, as {status, body}.
 */
export async function open(t, who = "anna", { cards = 100, ...options } = {}) {
  const d = await device({ who, ...options });
  d.trip = t;
  d.api = async (method, url, body, headers = {}) => {
    const r = await d.ctx.request.fetch(`${BASE}/t/${t.id}/api/${url}`, {
      method,
      headers: { ...(method === "GET" ? {} : { Origin: BASE }), ...headers },
      ...(body === undefined ? {} : { data: body }),
    });
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: r.status(), body: json, text, headers: r.headers() };
  };
  await signInAs(d, who);
  if (!(await d.loaded(cards)))
    throw new Error(
      `${who}: the trip didn't load at ${d.p.url()}: ${(await d.p.evaluate(() => document.body.innerText).catch(() => "")).slice(0, 300)}`,
    );
  return d;
}
/** Sign a phone in (again) and go to the trip. */
export async function signInAs(d, who) {
  if (who === "anna" || who === "owner") {
    await withPasskey(d, d.trip.owner.key);
    await d.p.goto(`${BASE}/${d.trip.slug}/`);
  } else await press(d, await invite(d.trip, who));
}
/** Whether this phone soon shows that it is signed out. */
/** Unfold "More details" of the open form. */
export const more = async (d) => {
  await d.until(() => {
    const fold = /** @type {any} */ (document.querySelector("#f details.more"));
    if (fold && !fold.open) fold.querySelector("summary").click();
    return !!document.querySelector("#f .morefields");
  });
};
export const isOut = (d, ms) => d.has(".signedout, .getin", ms);
/** The trip's queue of unsent edits on this phone, as [[key, record]]. They have a database of their own (web/src/data/here.ts). */
export const waiting = (d) =>
  d.p.evaluate(async (id) => {
    const out = [];
    for (const { name } of await indexedDB.databases()) {
      if (name !== `tm-edits-${id}`) continue;
      const db = await new Promise((r) => {
        const q = indexedDB.open(name);
        q.onsuccess = () => r(q.result);
      });
      if (db.objectStoreNames.contains("ops"))
        await new Promise((r) => {
          const st = db.transaction("ops").objectStore("ops");
          const k = st.getAllKeys();
          const v = st.getAll();
          st.transaction.oncomplete = () => {
            k.result.forEach((x, i) => out.push([String(x), v.result[i]]));
            r(0);
          };
        });
      db.close();
    }
    return out;
  }, d.trip.id);
/** How many photos this phone keeps for this trip. */
export const savedPhotos = (d) =>
  d.p.evaluate(async (id) => {
    let n = 0;
    for (const name of await caches.keys())
      if (name.includes(`media-${id}`)) n += (await (await caches.open(name)).keys()).length;
    return n;
  }, d.trip.id);
/** The map this phone saved for this trip: its files, and the note of what it holds (web/src/map/offline.ts); [] when none. */
export const savedMapFiles = (d) =>
  d.p.evaluate(async (id) => {
    const name = `tm-map-${id}`;
    const out = /** @type {string[]} */ ([]);
    if (!(await caches.has(name))) return out;
    const c = await caches.open(name);
    for (const r of await c.keys()) {
      const path = new URL(r.url).pathname;
      out.push(path.endsWith("/saved") ? `${path} ${await (await c.match(r))?.text()}` : path);
    }
    return out;
  }, d.trip.id);
/** Open the panel of the offline map: with the button on the map, or from the menu once that is gone. */
export async function openMapPanel(d) {
  if (await d.count("#offPanel")) return;
  const pressed = await d.until(() => {
    const button = /** @type {any} */ (document.querySelector("#offBtn, #offItem"));
    button?.click();
    return !!button;
  });
  if (!pressed || !(await d.has("#offPanel"))) throw new Error(`${d.who}: no way to the offline map at ${d.p.url()}`);
}
/** Save the map with the app's own button. */
export async function saveMap(d) {
  await openMapPanel(d);
  await d.click("#mapSave");
  return (await d.has("#mapRemove", 120_000)) && d.gone("#mapStop", 120_000);
}

/** How the map looks now, without pins and buttons: the share of the picture each colour has, largest first. A map that is
 *  not drawn is one plain colour; the stub's tiles are half water. */
export async function mapColours(d) {
  const style = await d.p.addStyleTag({
    content:
      "body *{visibility:hidden!important} #map .leaflet-tile-pane, #map .leaflet-tile-pane *, #map .maplibregl-canvas{visibility:visible!important}",
  });
  const box = await d.p.locator("#map").boundingBox();
  const png = await d.p.screenshot({
    clip: { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 400) },
  });
  await style.evaluate((e) => /** @type {any} */ (e).remove());
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = new Map();
  for (let i = 0; i < data.length; i += info.channels) {
    const c = `${data[i] >> 3},${data[i + 1] >> 3},${data[i + 2] >> 3}`;
    n.set(c, (n.get(c) || 0) + 1);
  }
  return [...n.values()].map((x) => x / (data.length / info.channels)).sort((a, b) => b - a);
}
/** Until the map shows more than its empty background. */
export const mapDrawn = (d, ms) => until(async () => (await mapColours(d))[1] > 0.05, ms);
