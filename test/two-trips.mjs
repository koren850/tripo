// Many trips share one address. Two trips open on one phone, both offline, an edit in each: every edit goes to its own
// trip, a deleted trip leaves the phone alone and takes nothing of the other along.   test/local.sh two-trips
import { BASE, done, freshHost, get, must, ok, open, sampleTrip, savedPhotos, tab,  until, waiting, withPasskey } from "./helpers.mjs";

const one = await sampleTrip("First trip"), two = await sampleTrip("Second trip");
for (const [t, title] of [[one, "First trip"], [two, "Second trip"]]) await t.api(t.owner, "PATCH", "doc/trip/config", { title });
await two.api(two.owner, "PATCH", "doc/places/tasca", { name: "The second trip's tasca" });

const X = await open(one, "anna", { worker: true }), Y = Object.assign(await tab(X), { trip: two });
await Y.p.goto(`${BASE}/i18n-keys.json`); await withPasskey(Y, two.owner.key);
await Y.p.goto(`${BASE}/${two.slug}/`); await Y.loaded();
await X.live(); await Y.live();
ok("both trips are open, each with its own places and name", /Tasca Exemplo/.test(await X.text('[data-id="tasca"]')) && /second trip/.test(await Y.text('[data-id="tasca"]')) && await X.p.title() === "First trip" && await Y.p.title() === "Second trip", `${await X.p.title()} · ${await Y.p.title()}`);
const all = must(await one.api(one.owner, "GET", "media")).media.length;
ok("each keeps its own photos", await until(async () => await savedPhotos(X) >= all && await savedPhotos(Y) >= all, 120_000), `${await savedPhotos(X)} and ${await savedPhotos(Y)}`);

// A setting of one trip is not the other's.
await X.click("#sortBtn");
await Y.p.reload(); await Y.loaded(); await Y.live();
// ("pt.lang" is the phone's: the language of the pages before a trip is open.)
const sorts = await X.p.evaluate(([a, b]) => { const of = (id) => Object.keys(localStorage).filter((k) => k.startsWith(`tm.${id}.`)); return { a: of(a), b: of(b), loose: Object.keys(localStorage).filter((k) => !/^tm\./.test(k) && k !== "pt.lang") }; }, [one.id, two.id]);
ok("settings are kept per trip", sorts.a.length > 0 && !sorts.loose.length, JSON.stringify(sorts));

// Both offline, the same place, a different edit in each.
await X.ctx.setOffline(true);
const type = async (d, text) => { await d.openPlace("tasca"); await d.click("#edit"); await d.has("#f-notes"); await d.p.fill("#f-notes", text); await d.click('#f button[type="submit"]'); await d.gone("#f"); };
await type(X, "for the first trip"); await type(Y, "for the second trip");
ok("the edits wait in two separate queues", await until(async () => (await waiting(X)).length === 1 && (await waiting(Y)).length === 1), `${(await waiting(X)).length} and ${(await waiting(Y)).length}`);
// Only the first trip is open when the connection comes back: it must not send the second one's edit.
await Y.p.goto("about:blank");
const strays = [];
X.ctx.on("request", (r) => { if (r.method() === "PATCH" && !r.url().includes(`/t/${one.id}/`)) strays.push(r.url()); });
await X.ctx.setOffline(false);
ok("the first trip sends its own edit", await until(async () => (await get(one, "places", "tasca")).data.notes === "for the first trip", 40_000));
ok("…and nothing of the other one", !strays.length && !(await get(two, "places", "tasca")).data.notes && (await waiting(Y).catch(async () => (await waiting({ ...X, trip: two })))).length === 1, strays.join());
await Y.p.goto(`${BASE}/${two.slug}/`); await Y.loaded();
ok("the second one sends its edit when it is opened", await until(async () => (await get(two, "places", "tasca")).data.notes === "for the second trip", 40_000));

// Offline, each address opens its own trip.
await X.ctx.setOffline(true);
await X.p.reload(); await Y.p.reload();
ok("offline, each address opens its own trip", await X.loaded() && await Y.loaded() && await X.p.title() === "First trip" && await Y.p.title() === "Second trip", `${await X.p.title()} · ${await Y.p.title()}`);
await X.ctx.setOffline(false); await X.live(); await Y.live();

// The first trip is deleted by the host: this phone forgets that one only.
const host = await freshHost();
const gone = await host.call("DELETE", `/api/trips/${one.id}`);
if (gone.status === 200) {
  ok("a deleted trip leaves the phone", await X.until(() => !document.querySelector("#scroll .card"), undefined, 30_000) && await until(async () => !await savedPhotos(X)), `${await savedPhotos(X)} photos left`);
  await Y.p.reload();
  ok("…and the other one is untouched", await Y.loaded() && await savedPhotos(Y) >= all && (await get(two, "places", "tasca")).data.notes === "for the second trip");
  must(await host.call("PATCH", `/api/trips/${one.id}`, { status: "active" }));
} else ok("the host deletes a trip", false, `${gone.status} ${gone.text}`);
await done();
