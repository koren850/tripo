// Editing on two phones (Anna, the owner, and Ben, an editor): a save sends only what was changed in the form, so it never
// undoes what the other phone changed while the form was open.   test/local.sh edit
import { done, get, ok, open, sampleTrip, until } from "./helpers.mjs";

const t = await sampleTrip(), A = await open(t), B = await open(t, "ben");
const id = "t-edit", path = `doc/places/${id}`;
/** What this phone's app sends (its own edits; the api() calls here are not seen). */
for (const d of [A, B]) {
  d.sent = [];
  d.p.on("request", (r) => { if (/^(PATCH|PUT)$/.test(r.method()) && r.url().includes("/api/doc/")) d.sent.push(r.postDataJSON()); });
}
const place = async () => (await get(t, "places", id)).data;
const becomes = (fits) => until(async () => fits(await place()));
const openForm = async (d) => { await d.toList(); await d.openPlace(id); await d.click("#edit"); await d.has("#f-name"); d.sent.length = 0; };
const save = (d) => d.click('#f button[type="submit"]');
/** Ben's change, then wait until Anna's phone has it, under her open form. */
const benChanges = async (body) => {
  const { body: r } = await B.api("PATCH", path, body);
  if (!await A.until(async ([v, id]) => { // her phone's own copy
    for (const { name } of await indexedDB.databases()) if (/^tm-/.test(name)) { /* any store of the trip */
      const db = await new Promise((r) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); });
      const all = (await Promise.all([...db.objectStoreNames].map((s) => new Promise((r) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(JSON.stringify(q.result)); })))).join();
      db.close();
      if (all.includes(`"${id}"`) && JSON.parse(`[${all.replace(/^\[|\]$/g, "").replace(/\]\s*,?\s*\[/g, ",").replace(/,,+/g, ",").replace(/^,|,$/g, "")}]`).flat(9).some((d) => d?.id === id && d.version >= v)) return true;
    }
    return false;
  }, [r.version, id], 10_000)) console.log("  (Ben's change was not seen in Anna's copy; going on)");
};

await A.api("PATCH", "doc/trip/config", { fields: [{ key: "dogs", label: "Dogs welcome", type: "yesno" }, { key: "seats", label: "Seats", type: "number" }] });
// no notes, keywords, booking or ticks at all: the form shows them as empty, which must not count as a change
await A.api("PUT", path, { name: "Edit Test", cat: "food", lat: 38.7111, lng: -9.1367, hours: "9-17", order: 1 });

// --- another phone writes notes while the form is open ---
await openForm(A);
await benChanges({ notes: "Ben's note", must: true, tags: ["terrace"], extra: { seats: 12 } });
await A.p.fill("#f-hours", "10-18"); await A.p.selectOption("#f-x-dogs", "no");
await save(A);
await becomes((d) => d.hours === "10-18");
let d = await place();
ok("only the changed fields are sent", A.sent.length === 1 && Object.keys(A.sent[0]).sort().join() === "extra,hours", JSON.stringify(A.sent));
ok("the other phone's notes, keywords and wishlist survive the save", d.notes === "Ben's note" && d.must === true && d.tags?.[0] === "terrace", JSON.stringify({ notes: d.notes, must: d.must, tags: d.tags }));
ok("one own field changed here, another there: both kept (“No” too)", d.extra?.dogs === false && d.extra?.seats === 12, JSON.stringify(d.extra));

// --- keywords added on both phones ---
await openForm(A);
await benChanges({ $add: { tags: ["view"] } });
await A.p.fill("#f-tags", "terrace, wine"); await save(A);
await becomes((x) => x.tags?.includes("wine"));
ok("keywords added on two phones are all kept", ["terrace", "view", "wine"].every((x) => d && x) && (await place()).tags.slice().sort().join() === "terrace,view,wine", JSON.stringify((await place()).tags));

// --- nothing changed in the form ---
await openForm(A);
await benChanges({ notes: "Ben again", hours: "11-19" });
await save(A);
ok("an untouched form says so", await A.says("#toast", "No changes"));
d = await place();
ok("…and sends nothing", A.sent.length === 0 && d.notes === "Ben again" && d.hours === "11-19", JSON.stringify(A.sent));

// --- both write the notes: nobody's words disappear unseen ---
await openForm(A);
await A.p.fill("#f-notes", "Anna's words");
await benChanges({ notes: "Ben's newer words" });
await save(A);
ok("someone else's newer notes are shown before they are replaced", await A.says("#f-theirs", "Ben's newer words") && (await place()).notes === "Ben's newer words");
await save(A);
ok("saving again keeps what was typed", await becomes((x) => x.notes === "Anna's words"));

// --- unticking and clearing are changes ---
await openForm(A);
await A.p.uncheck("#f-must"); await A.p.fill("#f-notes", ""); await save(A);
ok("unticking and clearing are sent", await becomes((x) => !x.must && !x.notes) && Object.keys(A.sent[0] || {}).sort().join() === "must,notes", JSON.stringify(A.sent));

// --- a stored value the form can't save back can be cleared ---
await A.api("PATCH", path, { bookUrl: "www.example.com" });
await A.until(() => true); await openForm(A);
if (await A.until(() => /** @type {any} */ (document.querySelector("#f-bookurl"))?.value === "www.example.com", undefined, 3000)) {
  await A.p.fill("#f-bookurl", ""); await save(A);
  ok("clearing a stored link without http is saved", await becomes((x) => !x.bookUrl), JSON.stringify(A.sent));
} else ok("clearing a stored link without http is saved", false, "the form didn't show it");
// a stay has no card in the list, so this goes on from the place's page the save left open
await benChanges({ cat: "stay", to: "2030-01-05" });
await A.has(".staybox"); await A.click("#edit"); await A.has("#f-to"); A.sent.length = 0;
await A.p.fill("#f-to", ""); await save(A);
ok("clearing a check-out with no check-in is saved", await becomes((x) => !x.to), JSON.stringify(A.sent));
await A.api("PATCH", path, { cat: "food" });

// --- pasted links ---
await openForm(A);
await A.p.fill("#f-gm", "https://www.google.com/maps/place/x/@38.7000,-9.1000,17z/data=!8m2!3d38.7123!4d-9.1345");
ok("a place link sets the place's own pin", await A.says("#f-ll", "38.71230, -9.13450"), await A.text("#f-ll"));
await A.p.fill("#f-gm", "https://maps.google.com/?q=38.7222,-9.1367"); // the same longitude as the stored pin
await save(A);
ok("a moved pin is sent whole, even if one half is the same", await until(() => A.sent[0]?.lat === 38.7222 && A.sent[0].lng === -9.1367), JSON.stringify(A.sent));

// --- delete is the owner's ---
await openForm(A); await openForm(B);
ok("the owner has Delete, an editor hasn't", await A.count("#f-del") === 1 && await B.count("#f-del") === 0 && await B.count('#f button[type="submit"]') === 1);

// --- trip info ---
const openBrief = async (x) => { await x.toList(); await x.click("#tripBtn2"); await x.click("#briefEdit"); await x.has("#bt"); x.sent.length = 0; };
const brief = async () => (await get(t, "trip", "brief")).data.text;
await openBrief(A);
await B.api("PATCH", "doc/trip/brief", { text: "Ben's plan" });
await A.says("#toast", "Ben"); // it has arrived, under the open editor
await A.click("#bf .primary");
ok("untouched trip info is not saved over the other phone's", await A.says("#toast", "No changes") && A.sent.length === 0 && await brief() === "Ben's plan", JSON.stringify(A.sent));
await openBrief(A);
await A.p.fill("#bt", "Anna's plan"); await A.click("#bf .primary");
ok("changed trip info is saved", await until(async () => await brief() === "Anna's plan"));
await done();
