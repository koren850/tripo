// Everyone reads the app in their own language, also in a trip that has only English: the invitation, the menu and the
// choice, what they write, without a connection, and on their next phone.   test/local.sh own-language
import { device, done, emptyTrip, get, must, ok, open, press, until } from "./helpers.mjs";

const t = await emptyTrip({ name: "Mill trip", owner: "Dana" });
const mill = { name: "Old mill", cat: "sight", sub: "sight", lat: 38.711, lng: -9.139, about: "By the river" };
must(await t.api(t.owner, "PUT", "doc/places/old-mill", { ...mill, notes: "Bring water" }));
must(await t.api(t.owner, "PUT", "doc/trip/brief", { text: "The keys are in the blue box." }));
const speaks = (d, lang) => d.until((code) => document.documentElement.lang === code, lang);
const stored = (col, id, isThere) =>
  until(async () => {
    const doc = await get(t, col, id);
    return doc && isThere(doc.data) && doc.data;
  });

const { join, person } = must(await t.api(t.owner, "POST", "people", { name: "Hila", role: "editor" }));
const H = Object.assign(await device({ who: person.id, locale: "he-IL", worker: true }), { trip: t });
await H.p.goto(join);
ok(
  "the invitation is in Hebrew, though the trip has only English",
  await H.until(() => document.querySelector('html[lang="he"][dir="rtl"] button')?.textContent.includes("לטיול")),
  await H.text("button"),
);
await press(H, join);
ok("and so is the app", await H.until(() => document.querySelector('html[lang="he"][dir="rtl"] #sheet')));
await H.loaded();
await H.click("#menuBtn");
ok("the menu has the language by its own name", (await H.text("#langBtn")).trim() === "עברית");
await H.click("#langBtn");
ok(
  "the choice: English, theirs, and a way to the others",
  (await H.texts(".langsel button")).join() === "English,עברית,שפות נוספות",
  (await H.texts(".langsel button")).join(),
);
ok("they read that what people wrote stays as it is", await H.says("#langHint", "מה שאנשים כתבו"));

// What they write is the text itself: nobody else would ever see a Hebrew version of it.
await H.toList();
await H.openPlace("old-mill");
await H.click("#edit");
await H.has("#f-name");
ok("the form holds the words that are there", (await H.p.inputValue("#f-name")) === "Old mill");
await H.p.fill("#f-name", "Old water mill");
await H.click("#f button[type=submit]");
const renamed = await stored("places", "old-mill", (d) => d.name === "Old water mill" || d.tr);
ok("a change of a place is a change of its text", renamed && !renamed.tr && !renamed.srcLang, JSON.stringify(renamed));
await H.toList();
await H.click("#tripBtn2");
await H.click("#briefEdit");
await H.p.fill("#bt", "המפתחות בקופסה הכחולה.");
await H.click("#bf button[type=submit]");
const brief = await stored("trip", "brief", (d) => d.text !== "The keys are in the blue box." || d.tr);
ok("and so is one of the trip info", brief?.text.startsWith("המפתחות") && !brief.tr, JSON.stringify(brief));
await H.toList();

// The language is there without a connection, and on their next phone.
await H.until(() => !!navigator.serviceWorker.controller, undefined, 60_000);
await H.p.waitForTimeout(1500); // the copy on the phone is saved
await H.ctx.setOffline(true);
await H.p.reload();
await H.loaded();
ok(
  "without a connection the app opens in Hebrew",
  (await speaks(H, "he")) && (await H.says("#menuBtn ~ #tripMenu", "אנשים")),
);
await H.ctx.setOffline(false);
const N = await open(t, person.id, { locale: "en-GB", cards: 1 });
ok("their next phone has it as well, whatever that one speaks", await speaks(N, "he"));

// The owner adds Hebrew: from now on their changes are a translation. Then it goes again, and the app stays in Hebrew.
must(await t.api(t.owner, "POST", "admin/strings", { lang: "he", name: "עברית", strings: { People: "החבורה" } }));
ok("the trip's own words come first, once it has the language", await N.says("#menuPeople", "החבורה"));
await N.openPlace("old-mill");
await N.click("#edit");
await N.p.fill("#f-name", "הטחנה הישנה");
await N.click("#f button[type=submit]");
const both = await stored("places", "old-mill", (d) => d.tr?.he?.name || d.name !== "Old water mill");
ok(
  "a change is a translation then, and the English stays",
  both?.name === "Old water mill" && both.tr?.he?.name === "הטחנה הישנה",
  JSON.stringify(both),
);

// Another language of the app, from the whole list
await N.toList();
await N.click("#menuPeople");
await N.click("#moreLangs");
ok("all fifteen are there", (await N.count(".langsel button[lang]")) === 15 && !(await N.count("#moreLangs")));
ok(
  "and the keyboard is on the language in use",
  await N.until(() => document.activeElement?.matches('.langsel [lang="he"][aria-pressed="true"]')),
);
await N.click('.langsel button[lang="de"]');
ok("a press on another one, and the app speaks it", (await speaks(N, "de")) && (await N.says("#langHint", "Sprache")));
await H.p.reload();
ok(
  "the first phone follows at its next start",
  await speaks(H, "de"),
  await H.p.evaluate(() => document.documentElement.lang),
);
await done();
