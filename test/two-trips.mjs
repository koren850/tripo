// Many trips share one address. Two trips open on one phone, both offline, an edit in each: every edit goes to its own
// trip, settings and saved maps too, a deleted trip leaves the phone alone and takes nothing of the other along.   test/local.sh two-trips
import {
  BASE,
  done,
  freshHost,
  get,
  invite,
  must,
  ok,
  oldNotes,
  open,
  press,
  sampleTrip,
  savedMapFiles,
  savedPhotos,
  saveMap,
  tab,
  until,
  waiting,
  withPasskey,
} from "./helpers.mjs";

const one = await sampleTrip("First trip");
const two = await sampleTrip("Second trip");
for (const [t, title] of [
  [one, "First trip"],
  [two, "Second trip"],
])
  await t.api(t.owner, "PATCH", "doc/trip/config", { title });
await oldNotes(one, "tasca");
await oldNotes(two, "tasca");
await two.api(two.owner, "PATCH", "doc/places/tasca", { name: "The second trip's tasca" });

const X = await open(one, "anna", { worker: true });
const Y = Object.assign(await tab(X), { trip: two });
await Y.p.goto(`${BASE}/i18n-keys.json`);
await withPasskey(Y, two.owner.key);
await Y.p.goto(`${BASE}/${two.slug}/`);
await Y.loaded();
await X.live();
await Y.live();
await Y.openPlace("tasca");
ok("with two trips on a phone, the way back from a place says which one it is", await Y.says("#back", "Second trip"));
await Y.toList();
ok(
  "both trips are open, each with its own places and name",
  /Tasca Exemplo/.test(await X.text('[data-id="tasca"]')) &&
    /second trip/.test(await Y.text('[data-id="tasca"]')) &&
    (await X.p.title()) === "First trip" &&
    (await Y.p.title()) === "Second trip",
  `${await X.p.title()} · ${await Y.p.title()}`,
);
const all = must(await one.api(one.owner, "GET", "media")).media.length;
ok(
  "each keeps its own photos",
  await until(async () => (await savedPhotos(X)) >= all && (await savedPhotos(Y)) >= all, 120_000),
  `${await savedPhotos(X)} and ${await savedPhotos(Y)}`,
);

// A setting of one trip is not the other's: the first is sorted by who wants what, the second still by distance after a new start.
const sorted = (d) =>
  d.p.evaluate(() =>
    ["#sortNear", "#sortWant"].filter((s) => document.querySelector(s)?.getAttribute("aria-checked") === "true").join(),
  );
await X.click("#sortWant");
ok("the first trip is sorted by who wants what", await until(async () => (await sorted(X)) === "#sortWant"));
for (const d of [X, Y]) {
  await d.p.reload();
  await d.loaded();
  await d.live();
}
ok(
  "after a new start it still is, and the second trip is not",
  (await sorted(X)) === "#sortWant" && (await sorted(Y)) === "#sortNear",
  `${await sorted(X)} · ${await sorted(Y)}`,
);
const keys = await X.p.evaluate(() => Object.keys(localStorage));
const has = (t, k) => keys.includes(`tm.${t.id}.${k}`);
ok("only the first trip keeps an order after a new start", has(one, "sort") && !has(two, "sort"));
// What belongs to the phone and not to a trip: the trips it knows, and the language of the pages before a trip is open.
const shared = keys.filter(
  (k) => ![one, two].some((t) => k.startsWith(`tm.${t.id}.`)) && !["tm.trips", "pt.chosenLang", "tm.hint"].includes(k),
);
ok("every other setting has its trip in its name", !shared.length, shared.join());

// Each trip's saved map is its own: removing one leaves the other as it was.
ok("both trips save their map", (await saveMap(X)) && (await saveMap(Y)));
const mapY = await savedMapFiles(Y);
const same = async () => JSON.stringify(await savedMapFiles(Y)) === JSON.stringify(mapY);
ok(
  "each trip's saved map has a place of its own",
  (await savedMapFiles(X)).length > 20 && mapY.length > 20,
  `${(await savedMapFiles(X)).length} and ${mapY.length} files`,
);
await X.click("#mapRemove");
ok(
  "removing the first trip's map leaves the second's",
  (await until(async () => !(await savedMapFiles(X)).length)) && (await same()),
);
ok("the first one is saved again", (await saveMap(X)) && (await savedMapFiles(X)).length > 20 && (await same()));

// Both offline, the same place, a different edit in each.
await X.ctx.setOffline(true);
const type = async (d, text) => {
  await d.openPlace("tasca");
  await d.click("#edit");
  await d.has("#f-notes");
  await d.p.fill("#f-notes", text);
  await d.click('#f button[type="submit"]');
  await d.gone("#f");
};
await type(X, "for the first trip");
await type(Y, "for the second trip");
ok(
  "the edits wait in two separate queues",
  await until(async () => (await waiting(X)).length === 1 && (await waiting(Y)).length === 1),
  `${(await waiting(X)).length} and ${(await waiting(Y)).length}`,
);
// Only the first trip is open when the connection comes back: it must not send the second one's edit.
await Y.p.goto("about:blank");
const strays = [];
X.ctx.on("request", (r) => {
  if (r.method() === "PATCH" && !r.url().includes(`/t/${one.id}/`)) strays.push(r.url());
});
await X.ctx.setOffline(false);
ok(
  "the first trip sends its own edit",
  await until(async () => (await get(one, "places", "tasca")).data.notes === "for the first trip", 40_000),
);
ok(
  "the first trip sends nothing of the other one's edits",
  !strays.length &&
    (await get(two, "places", "tasca")).data.notes === "From before" &&
    (await waiting({ ...X, trip: two })).length === 1,
  strays.join(),
);
await Y.p.goto(`${BASE}/${two.slug}/`);
await Y.loaded();
ok(
  "the second one sends its edit when it is opened",
  await until(async () => (await get(two, "places", "tasca")).data.notes === "for the second trip", 40_000),
);

// Offline, each address opens its own trip.
await X.toList();
await Y.toList();
await X.ctx.setOffline(true);
await X.p.reload();
await Y.p.reload();
ok(
  "offline, each address opens its own trip",
  (await X.loaded()) &&
    (await Y.loaded()) &&
    (await X.p.title()) === "First trip" &&
    (await Y.p.title()) === "Second trip",
  `${await X.p.title()} · ${await Y.p.title()}`,
);
await X.ctx.setOffline(false);
await X.live();
await Y.live();

// The first trip is deleted by the host: this phone forgets that one only.
const host = await freshHost();
const gone = await host.call("DELETE", `/api/trips/${one.id}`);
if (gone.status === 200) {
  ok(
    "a deleted trip leaves the phone",
    (await X.until(() => !document.querySelector("#scroll .card"), undefined, 30_000)) &&
      (await until(async () => !(await savedPhotos(X)) && !(await savedMapFiles(X)).length)),
    `${await savedPhotos(X)} photos and ${(await savedMapFiles(X)).length} map files left`,
  );
  ok("the other trip's photos and map stay when a trip is deleted", (await savedPhotos(Y)) >= all && (await same()));
  await Y.p.reload();
  ok(
    "the other trip is untouched when a trip is deleted",
    (await Y.loaded()) &&
      (await savedPhotos(Y)) >= all &&
      (await get(two, "places", "tasca")).data.notes === "for the second trip",
  );
  must(await host.call("PATCH", `/api/trips/${one.id}`, { status: "active" }));

  // A trip is deleted while a second tab still has it open: the home screen must not wait for that tab, whose databases are
  // in use. K also has it open the way an older version of the app would: with a connection that nobody lets go of.
  const three = await sampleTrip("Third trip");
  const P = await open(three, "ben");
  const K = await tab(P);
  const Q = await tab(P);
  await P.live();
  await press(Q, await invite(two, "ben"));
  await Q.loaded();
  await K.p.goto(`${BASE}/i18n-keys.json`);
  const hold = () =>
    K.p.evaluate(
      (id) =>
        Promise.all(
          [`tm-${id}`, `tm-edits-${id}`].map(
            (name) =>
              new Promise((yes, no) => {
                const q = indexedDB.open(name);
                q.onsuccess = () => {
                  /** @type {any} */ (window.held ||= []).push(q.result);
                  yes(0);
                };
                q.onerror = no;
              }),
          ),
        ),
      three.id,
    );
  const databases = () =>
    Q.p.evaluate(
      async (id) => (await indexedDB.databases()).map((d) => d.name || "").filter((n) => n.includes(id)),
      three.id,
    );
  const homeIn = async () => {
    const from = Date.now();
    await Q.p.goto(`${BASE}/#trips`);
    await Q.p.reload();
    return (await Q.says(`.tcard[data-trip="${two.id}"] .tmeta`, "work offline", 15_000))
      ? Date.now() - from
      : Infinity;
  }; // (what this line says is known only once everything has been looked at)
  must(await host.call("DELETE", `/api/trips/${three.id}`));
  await P.has(".signedout", 30_000);
  let ms = await homeIn();
  ok("home shows the other trips while a tab still has the deleted one open", ms < 15_000, `${ms} ms`);
  ok(
    "the deleted trip's databases go although a tab has it open",
    await until(async () => !(await databases()).length),
    (await databases()).join(),
  );
  must(await host.call("PATCH", `/api/trips/${three.id}`, { status: "active" }));
  await P.p.reload();
  await P.loaded();
  await hold();
  must(await host.call("DELETE", `/api/trips/${three.id}`));
  await P.has(".signedout", 30_000);
  ms = await homeIn();
  ok(
    "the deleted trip's databases go also when a tab holds on to them",
    ms < 15_000 && (await databases()).length > 0,
    `${ms} ms, ${(await databases()).join()}`,
  );
  // Firefox before 126 can't list its databases. The app then opens the one it asks for, and must not make it by that.
  const names = () =>
    K.p.evaluate(async () =>
      (await indexedDB.databases())
        .map((d) => d.name)
        .sort()
        .join(),
    );
  const before = await names();
  await Q.p.addInitScript(() => delete (/** @type {any} */ (IDBFactory.prototype).databases));
  ms = await homeIn();
  ok("home says what works offline in a browser that can't list its databases", ms < 15_000, `${ms} ms`);
  ok("and asking makes no database", (await names()) === before, `${before} → ${await names()}`);
} else ok("the host deletes a trip", false, `${gone.status} ${gone.text}`);
await done();
