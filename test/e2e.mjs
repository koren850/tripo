// The app on two phones (Anna, the owner, and Ben, an editor): nothing without signing in, changes live on the other
// phone, history and restore, and the whole trip offline.   test/local.sh e2e
import { SECURITY } from "../worker/headers.js";
import {
  BASE,
  device,
  docs,
  done,
  get,
  mapDrawn,
  must,
  ok,
  open,
  sampleTrip,
  savedPhotos,
  sleep,
  until,
} from "./helpers.mjs";

const t = await sampleTrip();
const at = `${BASE}/t/${t.id}`;

// --- security ---
const S = await device();
let r = await S.p.goto(`${BASE}/${t.slug}/`);
const h = r.headers();
ok(
  "the page has the security headers",
  Object.entries(SECURITY).every(([k, v]) => h[k.toLowerCase()] === v),
  h["content-security-policy"]?.slice(0, 60),
);
await sleep(1500); // time enough for a page that would show something
ok(
  "without signing in: no places, and not even the trip's name",
  !(await S.count("#scroll .card")) &&
    !/Sample trip|Lisbon/.test(await S.p.evaluate(() => document.title + document.body.innerText)),
);
for (const [what, url] of [
  ["the data", "api/docs"],
  ["photos", `api/blob/${"1".padStart(32, "a")}`],
  ["the photo list", "api/media"],
  ["the app's name and address", "manifest.webmanifest"],
])
  ok(`locked without signing in: ${what}`, (await S.ctx.request.get(`${at}/${url}`)).status() === 401);
r = await S.p.goto(`${BASE}/join/${t.id}~${"x".repeat(40)}`);
ok("a made-up invitation is refused", r.status() === 404 && !/Sample trip/.test(await S.p.content()));
await S.ctx.close();

const K = await open(t, "anna", { worker: true });
const T = await open(t, "ben");
ok("the places load", (await K.cards()).length > 100, `${(await K.cards()).length} cards`);
ok("pins are drawn", await K.until(() => /** @type {any} */ (window).__pinPts().length > 100));
ok("the map is drawn", await mapDrawn(K, 60_000), `${K.outside.tiles.length} tiles asked`);
const evil = { Origin: "https://evil.example" };
ok(
  "another site can't write, even with the cookie",
  (await K.api("PATCH", "doc/places/pastelaria", { must: true }, evil)).status === 403,
);
ok(
  "another site gets no live socket",
  (
    await K.api("GET", "live", undefined, {
      ...evil,
      Upgrade: "websocket",
      Connection: "Upgrade",
      "Sec-WebSocket-Version": "13",
      "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
    })
  ).status === 403,
);

// --- live: Anna changes, Ben sees it without any refresh ---
ok("both phones are live", (await K.live()) && (await T.live()));
await T.openPlace("pastelaria");
await K.openPlace("pastelaria");
const picked = () => T.p.evaluate(() => document.querySelector("#tMust")?.getAttribute("aria-pressed"));
const before = await picked();
const t0 = Date.now();
const told = T.toasted("Anna"); // shown for a few seconds only
await K.click("#tMust");
ok(
  "Anna's change is on Ben's screen",
  await T.until((b) => document.querySelector("#tMust")?.getAttribute("aria-pressed") !== b, before),
  `${before} → ${await picked()} in ${Date.now() - t0} ms`,
);
ok("Ben is told who it was", await told);

// --- changes at the same time to different fields both survive ---
await Promise.all([
  K.api("PATCH", "doc/places/tasca", { notes: "e2e-K" }),
  T.api("PATCH", "doc/places/tasca", { hours: "e2e-T" }),
]);
const both = (await get(t, "places", "tasca")).data;
ok("two people edit different fields at once: nothing lost", both.notes === "e2e-K" && both.hours === "e2e-T");

// --- history and restore ---
const hist = must(await t.api(t.owner, "GET", "activity?doc=tasca&imports=1"));
ok(
  "the history says who changed what",
  hist.some((e) => e.who === "Anna" && e.changes.notes) && hist.some((e) => e.who === "Ben" && e.changes.hours),
  `${hist.length} entries`,
);
must({ ...(await K.api("POST", "restore", { entry: hist.find((e) => e.action === "create").id })), text: "" });
const back = (await get(t, "places", "tasca")).data;
ok("restoring brings back the first version", back.hours === "12–23" && back.notes !== "e2e-K");
await K.toList();
await T.toList();
ok(
  "the owner has one button for admin and history, the others have the activity button",
  !(await K.count("#actBtn")) &&
    (await K.count("#adminBtn")) === 1 &&
    (await T.count("#actBtn")) === 1 &&
    !(await T.count("#adminBtn")),
);
await T.click("#actBtn");
ok("the activity screen lists the changes", await T.has(".arow"));
ok(
  "its filters are folded behind one button",
  (await T.text("#actFilter")).trim() === "Filters" && !(await T.count(".activity :is(.seg, input)")),
);
await T.click("#actFilter");
await T.has("#actFilters");
ok(
  "and offer nothing that is only for owners",
  (await T.texts("#actFilters .seg:first-of-type button")).join() === "All,Places,Deleted",
  (await T.texts("#actFilters .seg button")).join(),
);
await T.clickText("#actFilters button", /^Deleted$/);
ok("folded again, the button says how many are on", await T.says("#actFilter", "Filters (1 on)"));
await T.clickText("#actFilters button", /^All$/);
await T.toList();

// --- offline: the app, every place and the photos (the map: test/offline-map.mjs) ---
const { media } = must(await t.api(t.owner, "GET", "media"));
ok(
  "all the trip's photos are kept on the phone",
  await until(async () => (await savedPhotos(K)) >= media.length, 120_000),
  `${await savedPhotos(K)} of ${media.length}`,
);
await K.ctx.setOffline(true);
await K.p.reload();
ok(
  "offline: the app opens with every place",
  (await K.loaded()) &&
    (await K.cards()).length === (await docs(t)).filter((d) => d.col === "places" && d.data.cat !== "stay").length,
  `${(await K.cards()).length} cards`,
);
ok("offline: at the trip's own address", new URL(K.p.url()).pathname === `/${t.slug}/`, K.p.url());
ok(
  "offline: the photos in the list show",
  await K.until(() => {
    const i = [...document.querySelectorAll("#scroll img.thumb")].slice(0, 6);
    return i.length === 6 && i.every((x) => /** @type {any} */ (x).naturalWidth > 0);
  }),
);
await K.openPlace("tasca");
await K.click("#tDone");
ok("an offline edit says that it will be sent", await K.has(".syncdot.warn"));
await K.ctx.setOffline(false);
ok("online again: sent", await K.gone(".syncdot.warn", 40_000));
await T.openPlace("tasca");
ok(
  "online again: the edit is on Ben's phone",
  await T.until(() => document.querySelector("#tDone")?.textContent?.trim() === "Done"),
  await T.text("#tDone"),
);
await done();
