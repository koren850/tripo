// What Save says and keeps: "Saved" only when the server has it, "Saved on this device" while it waits, and a warning when the
// phone can't store it; a place that is deleted under its open form; links that lead to no map; the folded fields of the form;
// where an import is opened; the name after an old version came back.   test/local.sh saving
import { done, docs, get, more, must, ok, open, sampleTrip, sleep, until, waiting } from "./helpers.mjs";

const t = await sampleTrip();
const A = await open(t);
const B = await open(t, "ben");
await A.live();
await B.live();
const { p } = A;
const save = (d) => d.click('#f button[type="submit"]');
const edit = async (d, id) => {
  await d.toList();
  await d.openPlace(id);
  await d.click("#edit");
  await d.has("#f");
};
const forget = (d) =>
  d.p.evaluate(() => {
    /** @type {any} */ (window).__toasts.length = 0;
  });
const place = async (id) => (await get(t, "places", id))?.data;
const named = async (name) => (await docs(t)).find((d) => d.col === "places" && !d.deleted && d.data.name === name);

// --- "Saved" is what the server has ---
await edit(A, "tasca");
await p.fill("#f-notes", "One");
await save(A);
ok("with a connection it says Saved", await A.toasted("Saved", 5000));
ok("…and by then the server has it", (await place("tasca")).notes === "One");

let answer = () => {};
const asked = new Promise((r) => {
  answer = () => r(null);
});
await p.route("**/api/doc/places/tasca", async (r) => {
  await asked;
  await r.continue();
});
await edit(A, "tasca");
await p.fill("#f-notes", "Two");
await forget(A);
await save(A);
ok(
  "while the server takes its time it says where the edit is",
  (await A.toasted("Saved on this device", 5000)) && !(await A.toasts()).includes("Saved"),
  JSON.stringify(await A.toasts()),
);
answer();
await until(async () => (await place("tasca")).notes === "Two");
await p.unroute("**/api/doc/places/tasca");
await A.gone("#toast"); // (the same words again would not count as a new message)

await edit(A, "tasca");
await A.ctx.setOffline(true);
await p.fill("#f-notes", "Three");
await forget(A);
await save(A);
ok("without a connection: saved on this device", await A.toasted("Saved on this device", 5000));
ok("…and the badge says that it waits", await A.says(".syncdot.warn", "Offline: will sync"));
/** Whether closing the page now asks first. */
const warns = (d) =>
  d.p.evaluate(() => {
    const e = new Event("beforeunload", { cancelable: true });
    dispatchEvent(e);
    return e.defaultPrevented;
  });
ok("what is stored needs no warning when the page is closed", !(await warns(A)));

// --- a phone that can't store anything ---
await edit(A, "tasca");
await p.evaluate(() => {
  const full = () => {
    throw new DOMException("full", "QuotaExceededError");
  };
  const w = /** @type {any} */ (window);
  w.__was = [IDBObjectStore.prototype.put, Storage.prototype.setItem];
  IDBObjectStore.prototype.put = full;
  Storage.prototype.setItem = full;
});
await p.fill("#f-notes", "Four");
await forget(A);
await save(A);
ok(
  "a full phone without a connection: the badge says to keep the page open",
  await A.says(".syncdot.warn", "Not sent yet: keep this page open"),
  await A.text(".syncdot"),
);
await sleep(1500);
ok("…nothing says Saved", !(await A.toasts()).some((x) => x.includes("Saved")), JSON.stringify(await A.toasts()));
ok("…and closing the page asks first", await warns(A));
ok("…while the edit is still on the screen", await A.says(".detail, #scroll", "Four"));
await A.ctx.setOffline(false);
ok("back online it is sent all the same", await until(async () => (await place("tasca")).notes === "Four"));
ok(
  "then closing the page needs no warning any more",
  (await A.gone(".syncdot.warn")) && (await until(async () => !(await warns(A)))),
);
await p.evaluate(() => {
  [IDBObjectStore.prototype.put, Storage.prototype.setItem] = /** @type {any} */ (window).__was;
});
await A.toList();

// --- the place is deleted while its form is open ---
must(await t.api(t.owner, "PATCH", "doc/places/sample-7", { name: "Tasca do Fado", rating: 4.5 }));
await B.says('[data-id="sample-7"]', "Tasca do Fado");
await edit(B, "sample-7");
await B.p.fill("#f-notes", "Ben's words");
await A.says('[data-id="sample-7"]', "Tasca do Fado");
await A.openPlace("sample-7");
await sleep(8500); // (several changes of one person close together are only counted)
await A.click("#del");
await A.click("#delYes");
ok(
  "a place deleted under its open form: a note says who did it",
  await B.says("#f-gone", "Anna deleted this place."),
  await B.text("#f"),
);
ok(
  "the message names the place",
  await B.toasted("Anna deleted Tasca do Fado", 5000),
  JSON.stringify(await B.toasts()),
);
ok(
  "Save has become Add it again, and what was typed is still there",
  (await B.says('#f button[type="submit"]', "Add it again")) && (await B.p.inputValue("#f-notes")) === "Ben's words",
);
await save(B);
await until(() => named("Tasca do Fado"));
const again = await named("Tasca do Fado");
ok(
  "that makes a new place of it, with what the form doesn't show too",
  !!again &&
    again.id !== "sample-7" &&
    again.data.notes === "Ben's words" &&
    again.data.rating === 4.5 &&
    again.data.by === "ben",
  JSON.stringify(again),
);
ok("and opens it", (await B.says(".dtitle", "Tasca do Fado")) && (await B.gone("#f")));

// …seen by a member, who can't add places
const M = await open(t, "mia");
await edit(M, "sample-8");
must(await t.api(t.owner, "DELETE", "doc/places/sample-8"));
ok(
  "a member sees the note, and no button to add it",
  (await M.has("#f-gone")) && (await M.gone('#f button[type="submit"]')),
);
// …while a note is written on its page
/** Write a note on the place's page, and delete the place meanwhile. */
const underNote = async (d, id, words) => {
  await d.toList();
  await d.openPlace(id);
  await d.click("#noteEdit");
  await d.p.fill("#noteText", words);
  must(await t.api(t.owner, "DELETE", `doc/places/${id}`));
  await d.has("#f-gone");
};
await underNote(M, "sample-11", "Mia's words");
ok("a note that was being written on the page is not lost", (await M.p.inputValue("#f-notes")) === "Mia's words");
await M.ctx.close();

// …and added again by an owner: the deletion is taken back, so it is the same place, with its marks and translations
must(await t.api(t.owner, "PATCH", "doc/places/sample-10", { tr: { ru: { name: "Здесь" } } }));
await underNote(A, "sample-10", "Anna's words");
await save(A);
await until(async () => (await place("sample-10"))?.notes === "Anna's words");
const same = await place("sample-10");
ok(
  "an owner gets the same place back, with what was typed",
  same?.notes === "Anna's words" && same.tr?.ru?.name === "Здесь" && (await A.gone("#f")) && (await A.has(".dtitle")),
  JSON.stringify(same),
);
ok("and nothing was refused", !(await A.count("#notSaved")));

// --- a note without a connection ---
await A.click("#noteEdit");
await A.p.fill("#noteText", "Written on the train");
await A.ctx.setOffline(true);
await forget(A);
await A.click('#nf button[type="submit"]');
ok("a note says where it is, too", await A.toasted("Saved on this device", 5000), JSON.stringify(await A.toasts()));
await A.ctx.setOffline(false);
ok(
  "and is sent with the next connection",
  await until(async () => (await place("sample-10")).notes === "Written on the train", 20_000),
);

// --- a link that leads to no map ---
await B.toList();
await B.click("#addBtn");
await B.has("#f-where");
const post = "https://www.instagram.com/p/Exemplo1/";
await B.p.fill("#f-where", `So good! ${post}`);
ok(
  "a link without a position is kept, and the name is asked",
  (await B.says("#f-where-msg", "Link saved. What is the place called?")) &&
    (await B.says("#f-pages", "instagram.com")) &&
    (await B.p.inputValue("#f-where")) === "" &&
    (await B.until(() => document.activeElement?.id === "f-where")),
);
await B.p.fill("#f-where", "https://www.google.com/maps/place/Casa+Um/@38.7,-9.1,17z/data=!3d38.7155!4d-9.1333");
await B.says("#f-ll", "38.71550");
await B.click("#f-search");
await sleep(200);
ok("Search after a link that was read at once has nothing to complain about", !(await B.count("#f-where-msg .pwrong")));
await more(B);
ok("the link stands in a field of its own", (await B.p.inputValue("#f-link-0")) === post);
await B.p.fill("#f-link-0", "at the corner");
await B.click('#f-cats input[value="food"]');
await save(B);
ok("words in place of a link are said at the field", await B.says("#f-link-0-msg", "isn’t a link"));
await B.p.fill("#f-link-0", post);
await save(B);
await until(() => named("Casa Um"));
ok(
  "it is saved with the place",
  JSON.stringify((await named("Casa Um"))?.data.links) === JSON.stringify([{ url: post }]),
  JSON.stringify((await named("Casa Um"))?.data),
);
ok(
  "and its page shows it",
  await B.until(
    (url) => [...document.querySelectorAll("#scroll a")].some((a) => /** @type {any} */ (a).href === url),
    post,
  ),
);

// --- the rarely used fields are folded when a place is changed ---
await B.click("#edit");
await B.has("#f");
ok(
  "name and category come first; what is rarely used is folded, and counted",
  (await B.p.evaluate(() =>
    [...document.querySelectorAll("#f input, #f select")]
      .slice(0, 2)
      .map((x) => x.id)
      .join(),
  )) === "f-name,f-cat" &&
    !(await B.count("#f-tags, #f-crowd, #f-bookref")) &&
    (await B.says("#f details.more summary", "filled in: 1")),
  await B.text("#f details.more summary"),
);
await more(B);
await B.p.fill("#f-link-0", "");
await save(B);
ok("an emptied link is gone", await until(async () => !(await named("Casa Um"))?.data.links));

// --- importing: the owner in the settings, an editor at the end of the trip info ---
await B.toList();
await B.click("#addBtn");
await B.has("#f-where");
ok("the form for a new place says nothing of files", !/file/i.test(await B.text("#f")));
await B.toList();
await B.click("#tripBtn2");
await B.click("#importPlaces");
ok("an editor imports from the trip info", (await B.has("#i-choose")) && (await B.says("h2", "Import places")));
ok("with the focus on its heading", await B.until(() => document.activeElement?.id === "importTitle"));
await B.back();
ok(
  "back leads to the trip info, and to the button",
  (await B.has("#briefView")) && (await B.until(() => document.activeElement?.id === "importPlaces")),
);
await A.toList();
await A.click("#tripBtn2");
await A.has("#briefView");
ok("an owner has it in the settings instead", !(await A.count("#importPlaces")));
await A.toList();
await A.click("#adminBtn");
await A.click("#at-places");
ok("there it opens too", await A.has("#i-choose"));
await A.toList();

// --- an old version comes back under its old name ---
must(await t.api(t.owner, "PATCH", "doc/places/sample-9", { name: "Old name" }));
must(await t.api(t.owner, "PATCH", "doc/places/sample-9", { name: "New name" }));
await A.says('[data-id="sample-9"]', "New name");
await A.openPlace("sample-9");
await A.click("#hist");
await A.until(() => document.querySelectorAll(".arow").length > 1);
await p.evaluate(() => /** @type {any} */ (document.querySelectorAll(".arow")[1].querySelector(".btn")).click());
ok(
  "after a restore the message says the name that is back",
  await A.says("#undo", "Restored Old name to that version"),
  await A.text("#undo"),
);
ok("nothing is left waiting", (await waiting(A)).length === 0 && (await waiting(B)).length === 0);
await done();
