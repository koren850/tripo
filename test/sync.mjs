// Edits are never lost and never sent under another name: a failed catch-up is repeated, refused edits are listed with
// what was typed, unsent edits survive a sign-out and two tabs, and a burst of changes becomes one message.
//   test/local.sh sync
import {
  BASE,
  device,
  docs,
  done,
  freshHost,
  get,
  must,
  isOut,
  ok,
  oldNotes,
  open,
  sampleTrip,
  signInAs,
  sleep,
  tab,
  until,
  waiting,
} from "./helpers.mjs";

const t = await sampleTrip();
await oldNotes(t, "tasca", "pastelaria");
/** The edits still to be sent, without the ones already refused. */
const queue = async (d) => (await waiting(d)).filter(([k]) => k.startsWith("op:"));
const place = async (id) => (await get(t, "places", id)).data;
const PATCHES = (id) => new RegExp(`/api/doc/places/${id}(\\?|$)`);
const DOCS = /\/api\/docs(\?|$)/;
const sent = (d) => d.gone(".syncdot.warn", 40_000);
const unsaved = (d) => d.has("#notSaved");
const wish = async (d, id) => {
  await d.toList();
  await d.openPlace(id);
  await d.click("#tMust");
};
const typeNotes = async (d, id, text) => {
  await d.toList();
  await d.openPlace(id);
  await d.click("#edit");
  await d.has("#f-notes");
  await d.p.fill("#f-notes", text);
  await d.click('#f button[type="submit"]');
  await d.gone("#f");
};
/** Load the form while there is a connection: without the service worker (blocked in most tests) it isn't on the phone yet. */
const loadForm = async (d) => {
  await d.toList();
  await d.openPlace("tasca");
  await d.click("#edit");
  await d.has("#f-notes");
  await d.toList();
};
const signOut = async (d) => {
  await d.api("DELETE", "me");
  return isOut(d);
};
/** The deleted trips this phone keeps edits of, and since when. put: write these first. */
const goneNotes = (d, put = {}) =>
  d.p.evaluate(
    (put) =>
      new Promise((yes, no) => {
        const q = indexedDB.open("tm-gone");
        q.onupgradeneeded = () => q.result.createObjectStore("trips");
        q.onerror = no;
        q.onsuccess = () => {
          const x = q.result.transaction("trips", "readwrite");
          const st = x.objectStore("trips");
          const out = {};
          for (const [k, v] of Object.entries(put)) st.put(v, k);
          st.openCursor().onsuccess = (e) => {
            const c = /** @type {any} */ (e.target).result;
            if (c) {
              out[c.key] = c.value;
              c.continue();
            }
          };
          x.oncomplete = () => {
            q.result.close();
            yes(out);
          };
          x.onerror = no;
        };
      }),
    put,
  );
/** The "Not saved" list: open it, read it, and drop what is in it. */
const listed = async (d) => {
  await d.click("#notSaved");
  await d.has("#notSavedList");
  return d.text("#notSavedList");
};
const discard = (d) =>
  until(
    async () =>
      await d.p.evaluate(() => {
        const list = document.querySelector("#notSavedList");
        const pill = document.querySelector("#notSaved");
        /** @type {any} */ (
          [...(list?.querySelectorAll("button") || [])].find((b) => b.textContent === "Discard") || pill
        )?.click();
        return !list && !pill;
      }),
  );

const B = await open(t, "ben");
const A = await open(t);
await A.live();
await B.live();

// 1. A failed first catch-up is repeated without the person doing anything.
{
  const N = await device({ who: "a new phone" });
  N.trip = t;
  let failing = true;
  let tries = 0;
  await N.ctx.route(DOCS, (r) => {
    tries++;
    return failing
      ? r.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' })
      : r.fallback();
  });
  await N.ctx.routeWebSocket(/\/api\/live/, (ws) => {
    if (failing) ws.close();
    else ws.connectToServer();
  });
  await signInAs(N, "anna");
  ok("a failed catch-up is repeated", await until(() => tries >= 2, 30_000), `${tries} tries`);
  failing = false;
  ok("after a failed catch-up the places arrive once the server answers", await N.loaded(), `${tries} tries`);
  ok("after a failed catch-up the app goes live", await N.live());
  await N.ctx.close();
}

// 2. Offline edits of one place; a refused one goes to "Not saved" with the reason, and survives a reload.
await A.ctx.setOffline(true);
await wish(A, "tasca");
ok(
  "an offline edit is stored",
  await until(async () => (await queue(A)).length === 1),
  JSON.stringify(await queue(A)).slice(0, 300),
);
await A.ctx.route(PATCHES("tasca"), (r) =>
  r.fulfill({
    status: 400,
    contentType: "application/json",
    body: '{"error":"invalid_field","message":"test refusal"}',
  }),
);
await A.ctx.setOffline(false);
ok(
  "a refused edit: a “not saved” button appears, and nothing is left waiting",
  (await A.says("#notSaved", "1 change not saved", 40_000)) && (await sent(A)),
  await A.text("#notSaved"),
);
await A.p.reload();
await A.loaded();
ok("the list survives a reload", await unsaved(A));
const why = await listed(A);
ok("it says why", why.includes("test refusal"), why);
await A.ctx.unroute(PATCHES("tasca"));
// The server has the edit before the phone knows: the answer is held here, to look at both moments.
let answer = () => {};
let saved = () => {};
const mayAnswer = new Promise((r) => {
  answer = () => r(0);
});
const isSaved = new Promise((r) => {
  saved = () => r(0);
});
await A.ctx.route(PATCHES("tasca"), async (r) => {
  const res = await r.fetch();
  saved();
  await mayAnswer;
  await r.fulfill({ response: res });
});
await A.p.getByRole("button", { name: "Try again" }).click();
await isSaved;
ok("trying again sends it", (await place("tasca")).must === true);
ok("an edit that is tried again stays on the phone until the answer is there", (await queue(A)).length === 1);
answer();
ok(
  "after trying again nothing is left, waiting or refused",
  (await until(async () => !(await waiting(A)).length)) &&
    (await A.gone("#notSavedList")) &&
    (await sent(A)) &&
    !(await A.count("#notSaved")),
  JSON.stringify(await waiting(A)),
);
await A.ctx.unroute(PATCHES("tasca"));

// 3. The place is gone (404): what was typed is shown, and Discard removes it.
await A.ctx.route(PATCHES("pastelaria"), (r) =>
  r.fulfill({ status: 404, contentType: "application/json", body: '{"error":"not_found"}' }),
);
await typeNotes(A, "pastelaria", "typed words to keep");
await unsaved(A);
const lost = await listed(A);
ok(
  "an edit of a deleted place is listed with what was typed, without “Try again”",
  /typed words to keep/.test(lost) && !/Try again/.test(lost),
  lost,
);
ok("discard removes it", (await discard(A)) && !(await waiting(A)).length);
await A.ctx.unroute(PATCHES("pastelaria"));

// 4. Someone else changed the same notes meanwhile (409): nobody's text is overwritten, both are shown.
await A.p.reload();
await A.loaded();
await A.live();
await loadForm(A);
await A.ctx.setOffline(true);
await typeNotes(A, "tasca", "Anna wrote this offline");
await typeNotes(A, "tasca", "Anna wrote this offline, twice");
const wasDone = !!(await place("tasca")).done;
await A.click("#tDone");
await B.api("PATCH", "doc/places/tasca", { notes: "Ben wrote this meanwhile" });
await A.ctx.setOffline(false);
ok(
  "notes changed by two people: the later one is listed, not saved over the other",
  (await A.has("#notSaved", 40_000)) && (await place("tasca")).notes === "Ben wrote this meanwhile",
);
const both = await listed(A);
ok(
  "notes changed by two people are listed with both texts",
  both.includes("Anna wrote this offline, twice") && both.includes("Ben wrote this meanwhile"),
  both,
);
ok(
  "what else was changed there is saved all the same",
  await until(async () => !!(await place("tasca")).done !== wasDone, 10_000),
);
await A.p.getByRole("button", { name: "Keep both" }).click();
ok(
  "“Keep both” saves their text and then mine",
  await until(
    async () => (await place("tasca")).notes === "Ben wrote this meanwhile\nAnna wrote this offline, twice",
    10_000,
  ),
  (await place("tasca")).notes,
);
await A.gone("#notSaved");
await B.api("PATCH", "doc/places/tasca", { done: wasDone });
// …but a person's own two offline edits of the same notes don't refuse each other.
await A.p.reload();
await A.loaded();
await A.live();
await loadForm(A);
await A.ctx.setOffline(true);
await typeNotes(A, "tasca", "first");
await typeNotes(A, "tasca", "second");
await A.ctx.setOffline(false);
ok(
  "two offline edits of the same notes: the last one is saved",
  (await until(async () => (await place("tasca")).notes === "second", 40_000)) &&
    (await sent(A)) &&
    !(await A.count("#notSaved")),
  (await place("tasca")).notes,
);

// …nor does the edit before, already sent, when the app is closed right after it: the saved copy has it before the outbox lets go.
/** What the phone's saved copy has of this place in the moment when nothing waits any more. */
const copyWhenSent = (d, place) =>
  d.p.evaluate(
    ([id, place]) =>
      new Promise((yes) => {
        const read = (
          /** @type {string} */ db,
          /** @type {string} */ store,
          /** @type {(s: IDBObjectStore) => IDBRequest} */ ask,
        ) =>
          new Promise((got) => {
            const q = indexedDB.open(db);
            q.onsuccess = () => {
              const r = ask(q.result.transaction(store).objectStore(store));
              r.onsuccess = () => {
                q.result.close();
                got(r.result);
              };
            };
          });
        let waited = false;
        (async function look() {
          const keys = /** @type {string[]} */ (await read(`tm-edits-${id}`, "ops", (s) => s.getAllKeys())).filter(
            (k) => k.startsWith("op:"),
          );
          if (keys.length) waited = true;
          if (waited && !keys.length) {
            // the copy, and the single documents beside it (web/src/data/copy.ts)
            const all = await read(`tm-${id}`, "kv", (s) => s.getAll());
            const docs = [
              ...all.find((/** @type {any} */ x) => x.docs).docs,
              ...all.flatMap((/** @type {any} */ x) => x.doc || []),
            ];
            return yes(
              docs
                .filter((/** @type {any} */ d) => d.id === place)
                .sort((/** @type {any} */ a, /** @type {any} */ b) => b.seq - a.seq)[0].data || "deleted",
            );
          }
          setTimeout(look, 5);
        })();
      }),
    [t.id, place],
  );
await A.ctx.route(PATCHES("tasca"), async (r) => {
  const res = await r.fetch();
  await sleep(300);
  await r.fulfill({ response: res });
});
const third = Promise.race([copyWhenSent(A, "tasca"), sleep(30_000)]);
await typeNotes(A, "tasca", "third");
ok(
  "an edit that was sent is in the phone's saved copy at once",
  (await third)?.notes === "third",
  JSON.stringify(await third)?.slice(0, 200),
);
await A.ctx.unroute(PATCHES("tasca"));
// …also a deletion that was taken back on a bad connection: the answer got lost, and nothing comes live.
{
  const N = await open(t);
  await N.ctx.routeWebSocket(/\/api\/live/, (ws) => ws.close());
  await N.p.reload();
  await N.loaded();
  await N.openPlace("sample-30");
  await N.click("#del");
  await N.click("#delYes");
  await until(async () => !(await get(t, "places", "sample-30")));
  await sent(N);
  await sleep(1500); // …and the copy has it
  let lose = true;
  await N.ctx.route(/\/api\/restore$/, async (r) => {
    if (!lose) return r.fallback();
    lose = false;
    await r.fetch();
    return r.abort();
  });
  const back = Promise.race([copyWhenSent(N, "sample-30"), sleep(30_000)]);
  await N.click("#undoBtn");
  const it = await back;
  ok(
    "a deletion taken back is in the saved copy before the phone stops waiting",
    !lose && it?.name === (await place("sample-30"))?.name,
    JSON.stringify(it)?.slice(0, 100),
  );
  await N.ctx.close();
}

// The app is closed before the phone has stored an edit (here the storage never gets its turn): the edit is not lost.
await A.p.evaluate((name) => {
  navigator.locks.request(name, () => new Promise(() => {}));
}, `tm-edits-${t.id}.edit`);
await wish(A, "sample-12");
const wished = (await place("sample-12")).must;
ok("an edit waits that the phone has not stored", (await A.has(".syncdot")) && !(await queue(A)).length);
await A.p.reload();
await A.loaded();
ok(
  "an edit the phone has not stored is sent after closing the app at that moment",
  (await until(async () => (await place("sample-12")).must !== wished, 20_000)) && (await sent(A)),
);
ok(
  "an edit the phone had not stored is noted nowhere any more once it was sent",
  await until(() => A.p.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith("tm-edits-"))), 5000),
);

// 5. An answer that gets lost: the edit is sent again under the same id and counts once.
await A.toList();
const ids = [];
let lose = true;
await A.ctx.route(PATCHES("sample-1"), async (r) => {
  ids.push(r.request().headers()["x-op-id"]);
  if (!lose) return r.fallback();
  lose = false;
  await r.fetch();
  return r.abort();
});
const v = (await get(t, "places", "sample-1")).version;
await wish(A, "sample-1");
ok(
  "an edit whose answer was lost is sent again with the same id",
  (await until(() => ids.length >= 2, 40_000)) && ids[0] && ids[0] === ids[1],
  ids.join(),
);
ok(
  "an edit whose answer was lost is written once",
  (await sent(A)) && (await get(t, "places", "sample-1")).version === v + 1,
);
await A.ctx.unroute(PATCHES("sample-1"));

// The screen says at once that the phone is offline, and that it is live again.
await A.toList();
await A.live();
await A.ctx.setOffline(true);
ok("offline: the screen no longer says live", await A.gone(".livedot.on", 3000));
await A.ctx.setOffline(false);
ok("the screen says live again with a connection", await A.live());

// 6. Two tabs, both offline: both edits are kept, and each reaches the server once.
await A.toList();
const A2 = await tab(A);
await A2.p.goto(A.p.url());
await A2.loaded();
await A2.live();
let count = 0;
A.ctx.on("request", (r) => {
  if (r.method() === "PATCH" && r.url().includes("/api/doc/")) count++;
});
const wasA = (await place("sample-2")).must;
const wasB = (await place("sample-3")).must;
await A.ctx.setOffline(true);
await wish(A, "sample-2");
await wish(A2, "sample-3");
ok(
  "two tabs: both edits stored, neither overwritten",
  await until(async () => (await queue(A)).length === 2),
  JSON.stringify((await queue(A)).map(([k]) => k)),
);
count = 0;
await A.ctx.setOffline(false);
ok(
  "two tabs: both edits reach the server",
  (await until(
    async () => !!(await place("sample-2")).must !== !!wasA && !!(await place("sample-3")).must !== !!wasB,
    40_000,
  )) &&
    (await sent(A)) &&
    (await until(async () => !(await waiting(A)).length)),
);
ok("two tabs: each edit is sent once", count === 2, `${count} requests`);
await A2.p.close();

// 7. Signing out with an unsent edit: the trip leaves the phone, the edit stays, and goes out after signing in again.
let block = true;
await A.ctx.route(PATCHES("tasca"), (r) => (block ? r.abort() : r.fallback()));
const before = !!(await place("tasca")).must;
await wish(A, "tasca");
await until(async () => (await queue(A)).length === 1);
ok("signed out", await signOut(A));
ok(
  "the page says that unsent changes are kept",
  await A.until(() => /not sent yet/i.test(document.body.innerText)),
  (await A.p.evaluate(() => document.body.innerText)).slice(0, 200),
);
ok("the unsent edit is still stored", (await queue(A)).length === 1);
ok(
  "beside the unsent edit nothing of the trip is stored, not even its name or address",
  await until(() =>
    A.p.evaluate(
      ([id, slug]) =>
        !JSON.stringify({ ...localStorage }).includes(id) && !JSON.stringify({ ...localStorage }).includes(slug),
      [t.id, t.slug],
    ),
  ),
  await A.p.evaluate(() => JSON.stringify({ ...localStorage }).slice(0, 300)),
);
block = false;
await signInAs(A, "anna");
await A.loaded();
ok(
  "after signing in again it is sent",
  (await until(async () => !!(await place("tasca")).must !== before, 40_000)) && (await sent(A)),
);

// 8. Another person on the same phone: the edit is not sent under their name.
block = true;
await A.live();
await wish(A, "tasca");
await until(async () => (await queue(A)).length === 1);
await signOut(A);
block = false;
let at = (await get(t, "places", "tasca")).version;
await signInAs(A, "ben");
await A.loaded();
ok("another person signs in: the edit is listed", await unsaved(A));
ok("another person signs in: the earlier one's edit is not sent", (await get(t, "places", "tasca")).version === at);
const whose = await listed(A);
ok("another person signs in: the list says whose edit it was", /Anna/.test(whose), whose);
await discard(A);

// 9. The same without signing out first: someone else's invitation opened on this phone.
await signOut(A);
await signInAs(A, "anna");
await A.loaded();
await A.live();
await A.ctx.setOffline(true); // (a blocked route lets a request through that starts while the page is being left)
await wish(A, "tasca");
await until(async () => (await queue(A)).length === 1);
await A.p.goto("about:blank");
await A.ctx.setOffline(false);
at = (await get(t, "places", "tasca")).version;
await signInAs(A, "ben");
await A.loaded();
ok(
  "Ben's invitation, without a sign-out: Anna's edit is listed and not sent",
  (await unsaved(A)) && (await get(t, "places", "tasca")).version === at,
);
await listed(A);
await discard(A);
await A.ctx.unroute(PATCHES("tasca"));

// 10. Signed out while an answer is on its way: it must not bring the trip back onto the phone.
await A.p.reload();
await A.loaded();
await A.live();
let release = () => {};
let held = () => {};
const go = new Promise((r) => {
  release = () => r(0);
});
const arrived = new Promise((r) => {
  held = () => r(0);
});
await A.ctx.route(PATCHES("tasca"), async (r) => {
  const res = await r.fetch();
  held();
  await go;
  await r.fulfill({ response: res }).catch(() => {});
});
await wish(A, "tasca");
await arrived;
await signOut(A);
release();
await sleep(2500); // the copy is written about a second after a change: there is nothing to wait for but its absence
const left = await A.p.evaluate(async (id) => {
  const out = [];
  for (const { name } of await indexedDB.databases()) {
    if (name !== `tm-${id}`) continue;
    const db = await new Promise((r) => {
      const q = indexedDB.open(name);
      q.onsuccess = () => r(q.result);
    });
    for (const s of db.objectStoreNames)
      out.push(
        ...(await new Promise((r) => {
          const q = db.transaction(s).objectStore(s).getAll();
          q.onsuccess = () => r(q.result.map((x) => JSON.stringify(x)));
        })),
      );
    db.close();
  }
  return out.join().slice(0, 100_000);
}, t.id);
ok("signed out: nothing of the trip is left on the phone", !/Tasca|Pastelaria/.test(left), left.slice(0, 200));
await A.ctx.unroute(PATCHES("tasca"));
await signInAs(A, "anna");
await A.loaded();
await A.live();

// 11. Many changes by one person in a row: one counting message.
await B.api("PATCH", "doc/places/sample-5", { notes: "one" });
ok("the first change is named", await A.toasted("Ben wrote a note on"), (await A.toasts()).join(" | "));
for (const notes of ["two", "three", "four"]) await B.api("PATCH", "doc/places/sample-5", { notes });
ok("the next ones are counted", await A.toasted("Ben made 4 changes"), (await A.toasts()).join(" | "));

// 12. Storage fails once: the edits are still stored, and sent ones leave it.
await A.p.reload();
await A.loaded();
await A.live();
await A.ctx.setOffline(true);
await A.p.evaluate(() => {
  const put = IDBObjectStore.prototype.put;
  let once = true;
  IDBObjectStore.prototype.put = function (...a) {
    if (this.name === "ops" && once) {
      once = false;
      throw new DOMException("test", "UnknownError");
    }
    return put.apply(this, a);
  };
});
const was = [!!(await place("sample-6")).must, !!(await place("sample-7")).must];
await wish(A, "sample-6");
await wish(A, "sample-7");
ok(
  "one failed write: both edits end up stored",
  await until(async () => (await queue(A)).length === 2),
  `${(await queue(A)).length}`,
);
await A.ctx.setOffline(false);
ok(
  "one failed write: both edits are saved, and none is left in storage",
  (await until(
    async () => !!(await place("sample-6")).must !== was[0] && !!(await place("sample-7")).must !== was[1],
    40_000,
  )) && (await until(async () => !(await queue(A)).length)),
  JSON.stringify(await queue(A)),
);

// 13. The whole trip was replaced (another epoch, as after an import or restore): the phone takes a fresh copy, and its unsent edit survives.
await A.toList();
await A.ctx.setOffline(true);
await wish(A, "sample-8");
const w8 = !!(await place("sample-8")).must;
let pulls = 0;
await A.ctx.route(DOCS, async (r) => {
  const res = await r.fetch();
  const j = await res.json();
  pulls++;
  if (pulls === 1) {
    j.epoch = "another";
    j.docs = j.docs.filter((d) => d.id !== "sample-9");
  }
  return r.fulfill({ response: res, json: j });
});
await A.ctx.setOffline(false);
ok(
  "another epoch: the unsent edit is still sent",
  await until(async () => !!(await place("sample-8")).must !== w8, 40_000),
);
await A.ctx.unroute(DOCS);
await A.p.reload();
await A.loaded();
await A.toList();
ok(
  "another epoch: the phone ends with the trip as it is",
  await until(
    async () =>
      (await A.cards()).length ===
      (await docs(t)).filter((d) => d.col === "places" && !d.deleted && d.data.cat !== "stay").length,
  ),
  `${(await A.cards()).length}`,
);

// 14. The host deletes the trip by mistake and brings it back: an edit that waited on a phone is not lost.
await A.live();
await A.ctx.setOffline(true);
await wish(A, "sample-10");
const w10 = !!(await place("sample-10")).must;
await until(async () => (await queue(A)).length === 1);
const host = await freshHost();
must(await host.call("DELETE", `/api/trips/${t.id}`));
await A.ctx.setOffline(false);
ok(
  "a deleted trip: the phone says so, and that a change was not sent",
  await A.until(
    () =>
      /is deleted/.test(document.querySelector(".signedout")?.textContent || "") &&
      /1 change was not sent/.test(document.querySelector(".signedout")?.textContent || ""),
    undefined,
    40_000,
  ),
  (await A.p.evaluate(() => document.body.innerText)).slice(0, 200),
);
await A.p.goto(`${BASE}/`);
await sleep(500); // the home page hears it too
ok("a deleted trip: the edit still waits there", (await queue(A)).length === 1);
must(await host.call("PATCH", `/api/trips/${t.id}`, { status: "active" }));
await A.p.goto(`${BASE}/${t.slug}/`);
await A.loaded();
ok(
  "a deleted trip: the edit is sent when the trip is back",
  (await until(async () => !!(await place("sample-10")).must !== w10, 40_000)) &&
    (await until(async () => !(await queue(A)).length && !Object.keys(await goneNotes(A)).length)),
  JSON.stringify(await waiting(A)),
);
// Deleted for longer than it can be brought back: then they go too.
await A.p.goto("about:blank");
await A.p.goto(`${BASE}/i18n-keys.json`);
await A.p.evaluate((id) => {
  for (const x of [id, "other12"]) localStorage.setItem(`tm-edits-${x}:1-a`, "[]");
}, t.id);
await goneNotes(A, { [t.id]: Date.now() - 38 * 86_400_000, other12: Date.now() });
await A.p.route(/\/api\//, (r) => r.abort());
await A.p.goto(`${BASE}/#trips`); // (the list: at "/" their only trip would open, and with it a new, empty database)
ok(
  "after 37 days the waiting edits of a deleted trip go, not those of another",
  await until(
    async () =>
      (await A.p.evaluate(
        async (id) => !(await indexedDB.databases()).some((d) => d.name === `tm-edits-${id}`),
        t.id,
      )) && Object.keys(await goneNotes(A)).join() === "other12",
  ),
  JSON.stringify(await goneNotes(A)),
);
ok(
  "after 37 days the notes of a deleted trip's edits are gone too",
  (await A.p.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith("tm-edits-"))
      .join(),
  )) === "tm-edits-other12:1-a",
);
await done();
