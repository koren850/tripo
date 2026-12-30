// What the two big forms save, without a screen: the place form (web/src/ui/add/formValues.ts) and the category editor
// (web/src/ui/admin/categoryDraft.ts). Invented places only.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { applyPatch } from "../../lib/merge.ts";
import { presetConfig } from "../../lib/presets.ts";
import { checkWrite, placeContext } from "../../lib/schema.ts";
import { checkTripConfig } from "../../lib/shared.ts";

registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(s.endsWith("/i18n") ? `${s}/index.ts` : `${s}.ts`, c)
      : next(s, c),
});
await import("../../web/src/data/store.ts"); // first: it and i18n need each other
const { dictSource, fieldIn, setLang } = await import("../../web/src/i18n/index.ts");
const { setCategories } = await import("../../web/src/lib/places.ts");
const {
  blankPlace,
  buildAgain,
  buildNewPlace,
  buildPatch,
  categoryForFile,
  formValues,
  hasTyped,
  linkOf,
  numberOf,
  unreadable,
} = await import("../../web/src/ui/add/formValues.ts");
const { pageIn } = await import("../../web/src/ui/add/link.ts");
const { firstProblem, inputOf, slipIn } = await import("../../web/src/ui/add/check.ts");
const { catFromName, fillIn } = await import("../../web/src/ui/add/useFilledIn.ts");
const {
  changedConfig,
  countPlaces,
  firstOptions,
  fromConfig,
  newCategory,
  newField,
  newFilter,
  newOption,
  newSub,
  toConfig,
  usedKeys,
} = await import("../../web/src/ui/admin/categoryDraft.ts");

const FIELDS = [
  { key: "km", label: "Distance", type: "number" },
  {
    key: "level",
    label: "Level",
    type: "choice",
    options: [
      ["easy", "Easy"],
      ["hard", "Hard"],
    ],
  },
  { key: "dogs", label: "Dogs", type: "yesno" },
];
setCategories({ fields: FIELDS });

const CAFE = {
  cat: "food",
  name: "Tasca Azul",
  address: "Rua Um 1",
  about: "Small",
  tags: ["fish", "wine, red"],
  lat: 38.71,
  lng: -9.14,
};
/** The patch for a place after `edit` changed what its form holds. */
function patchOf(place, edit, { language = "en", stored = place } = {}) {
  const opened = formValues(place, "p1", language);
  const now = structuredClone(opened);
  edit(now);
  return buildPatch({ id: "p1", start: place, stored, opened, now, language });
}

test("a new place starts in the category it was asked for, or that of the open list, which is never a stay; else in none", () => {
  assert.equal(blankPlace("stay", "food").cat, "stay");
  assert.equal(blankPlace("", "food").cat, "food");
  for (const open of ["stay", "all", "must", "gone"]) assert.equal(blankPlace("", open).cat, "");
  assert.equal(blankPlace("gone", "all").cat, "");
  assert.equal(blankPlace("", "food", "", "2027-04-12").day, "2027-04-12", "the open day of the plan");
  assert.equal("day" in blankPlace("stay", "food", "", "2027-04-12"), false, "a stay has none");
  assert.equal(blankPlace("", "all", "Tasca Azul").name, "Tasca Azul");
  const nights = { from: "2027-04-10", to: "2027-04-15" };
  assert.equal(blankPlace("stay", "all", "", "", nights).to, "2027-04-15", "a stay starts with its nights");
  assert.equal("from" in blankPlace("", "food", "", "", nights), false, "another place has none");
  assert.equal(categoryForFile("all"), "food", "the places of a file all need one");
  setCategories({ base: "none", categories: { walk: { name: "Walks", icon: "hike" } } });
  assert.equal(blankPlace("", "all").cat, "walk", "the only one there is");
  setCategories({ fields: FIELDS });
});

test("a typed name that says what a place is chooses the category, until something better does", () => {
  const { f: form } = formValues(blankPlace("", "all"), null, "en");
  const nothing = { name: "", address: "", catChosen: false };
  assert.equal(catFromName(form, nothing, "Café Azul")?.cat, "sweets");
  assert.equal(catFromName(form, nothing, "Bishop’s Palace")?.cat, "", "no shop");
  assert.equal(catFromName({ ...form, cat: "food" }, nothing, "Café Azul"), null, "it was there already");
  assert.equal(catFromName(form, { ...nothing, catChosen: true }, "Café Azul"), null);
  const guessed = { ...nothing, catGuessed: true };
  assert.equal(catFromName({ ...form, cat: "sweets" }, guessed, "Azul")?.cat, "", "it goes with the word");
});

test("links: an address each, only what was changed is sent, and what isn't one is said", () => {
  const links = [{ url: "https://a.example/one", title: "One" }, { url: "https://b.example/two" }];
  const place = { ...CAFE, links };
  assert.deepEqual(
    patchOf(place, () => {}),
    {},
  );
  const patch = patchOf(place, (now) => {
    now.links = [now.links[0], " c.example/three ", "", "https://c.example/three"];
  });
  assert.deepEqual(patch, {
    $add: { links: [{ url: "https://c.example/three" }] },
    $remove: { links: ["https://b.example/two"] },
  });
  assert.equal(checkWrite("places", "p1", "patch", patch, placeContext({})).error, undefined);
  assert.deepEqual(applyPatch(place, patch).links, [links[0], { url: "https://c.example/three" }], "the title stays");

  const opened = formValues(CAFE, "p1", "en");
  for (const typed of ["the bar", "https://a b.example", "javascript:alert(1)//x.example"]) {
    const now = { ...structuredClone(opened), links: ["https://a.example", typed] };
    assert.equal(unreadable(now, opened), "link-1", typed);
    assert.equal(inputOf(firstProblem(now, opened, "editor")), "f-link-1");
  }
  const start = blankPlace("food", "all", "Tasca");
  const blank = formValues(start, null, "en");
  const made = (list) =>
    buildNewPlace({ start, opened: blank, now: { ...blank, links: list }, language: "en", by: "anna" });
  assert.deepEqual(made(["https://a.example"]).links, [{ url: "https://a.example" }]);
  assert.equal(made([]).links, undefined);
});

test("a deleted place is added again as it last was, with what was typed", () => {
  const last = { ...CAFE, rating: 4.5, by: "ben", order: 5, tr: { ru: { about: "Маленькая" } } };
  const again = buildAgain(
    last,
    patchOf(last, (now) => {
      now.f.notes = "Mine";
    }),
    "anna",
  );
  assert.equal(again.notes, "Mine");
  assert.equal(again.rating, 4.5, "also what the form doesn't show");
  assert.deepEqual(again.tr, last.tr);
  assert.equal(again.by, "anna");
  assert.ok(again.order > 5);
  assert.equal(checkWrite("places", "u-1", "create", again, placeContext({})).error, undefined);
});

test("a pasted link: a map's says where, any other is a page about the place", () => {
  assert.equal(
    pageIn("https://www.instagram.com/p/Cxyz123/?igsh=abc"),
    "https://www.instagram.com/p/Cxyz123/?igsh=abc",
  );
  assert.equal(pageIn("Look at this! https://vm.tiktok.com/ZMabc/."), "https://vm.tiktok.com/ZMabc/");
  assert.equal(pageIn("https://tasca.example"), "https://tasca.example");
  for (const map of [
    "https://maps.app.goo.gl/abc",
    "https://www.google.com/maps/place/Tasca",
    "https://maps.apple.com/?q=Tasca",
    "https://www.openstreetmap.org/node/1",
    "Tasca Azul",
    "javascript:alert(1)",
  ])
    assert.equal(pageIn(map), "", map);
});

test("a link gets its https://, a number may have a comma; anything else is neither", () => {
  assert.equal(linkOf(" example.com/table "), "https://example.com/table");
  assert.equal(linkOf("http://example.com"), "http://example.com");
  assert.equal(linkOf(""), "");
  assert.equal(linkOf("ask at the bar"), null);
  assert.equal(numberOf(" 7,5 "), 7.5);
  assert.ok(Number.isNaN(numberOf("seven")));
});

test("a number with its thousands apart is that number, as the person's language writes it", async (t) => {
  const root = { lang: "en", dir: "ltr", dataset: {} };
  Object.assign(globalThis, { document: { documentElement: root, title: "", querySelector: () => null } });
  t.after(() => Reflect.deleteProperty(globalThis, "document"));
  dictSource(() => ({ Save: "…" })); // (a language without any texts isn't switched to)
  assert.equal(numberOf("1,200"), 1200);
  assert.equal(numberOf("1,234,567.5"), 1234567.5);
  assert.equal(numberOf("0,125"), 0.125);
  assert.equal(numberOf("1.25"), 1.25);
  const shown = (km) => formValues({ ...CAFE, extra: { km } }, "p1", "en").extra.km;
  await setLang("de");
  assert.equal(numberOf("1.200"), 1200);
  assert.equal(numberOf("1.200,5"), 1200.5);
  assert.equal(numberOf("7.5"), 7.5);
  assert.equal(shown(1.234), "1,234");
  assert.equal(numberOf(shown(1.234)), 1.234, "what the form shows is read as the same number");
  await setLang("fr");
  assert.equal(numberOf("1 200"), 1200);
  await setLang("en");
  assert.equal(numberOf(shown(1.234)), 1.234);
});

test("the category alone is nothing to keep for a new place, but it is a change of one that is there", () => {
  const opened = formValues(blankPlace("", "food"), null, "en");
  const moved = { ...opened, f: { ...opened.f, cat: "sight" } };
  assert.equal(hasTyped(moved, opened, null), false);
  assert.equal(hasTyped(moved, opened, "p1"), true);
  assert.equal(hasTyped({ ...opened, f: { ...opened.f, name: "A" } }, opened, null), true);
});

test("only what was typed newly is held back: a number that isn't one, a link that isn't one", () => {
  const opened = formValues({ ...CAFE, bookUrl: "at the bar", extra: { km: 2 } }, "p1", "en");
  assert.equal(unreadable(opened, opened), undefined);
  assert.equal(unreadable({ ...opened, extra: { km: "far" } }, opened), "km");
  assert.equal(unreadable({ ...opened, f: { ...opened.f, bookUrl: "by phone" } }, opened), "bookurl");
});

test("a patch holds only what was changed", () => {
  assert.deepEqual(
    patchOf(CAFE, () => {}),
    {},
  );
  assert.deepEqual(
    patchOf(CAFE, (now) => {
      now.f.tips = " Go early ";
    }),
    { tips: "Go early" },
  );
});

test("a pin goes whole, also when only half of it moved", () => {
  const patch = patchOf(CAFE, (now) => {
    now.ll = { lat: 38.72, lng: -9.14 };
  });
  assert.deepEqual(patch, { lat: 38.72, lng: -9.14 });
});

test("lists go as what was added and removed, and a keyword with a comma stays one", () => {
  const patch = patchOf(CAFE, (now) => {
    now.f.tags = "wine, red, view";
    now.forList = ["ana"];
  });
  assert.deepEqual(patch, { $add: { tags: ["view"], for: ["ana"] }, $remove: { tags: ["fish"] } });
});

test("in another language the texts become a translation, and the original stays", () => {
  const edit = (now) => {
    now.f.name = "Blaue Taverne";
    now.f.must = true;
  };
  assert.deepEqual(patchOf(CAFE, edit, { language: "de" }), { must: true, tr: { de: { name: "Blaue Taverne" } } });
  assert.deepEqual(patchOf({ ...CAFE, srcLang: "de" }, edit, { language: "de" }), {
    must: true,
    name: "Blaue Taverne",
  });
});

test("a text that nobody has written yet is the original, in whatever language, and stays one when it is changed", () => {
  const note = (text) => (now) => {
    now.f.notes = text;
  };
  const first = patchOf(CAFE, note("Hier war es schön"), { language: "de" });
  assert.deepEqual(first, { notes: "Hier war es schön", tr: { de: { notes: "Hier war es schön" } } });
  const place = applyPatch(CAFE, first);
  const second = applyPatch(place, patchOf(place, note("Hier war es laut"), { language: "de" }));
  assert.equal(second.notes, "Hier war es laut", "who reads English sees the change too");
  const none = applyPatch(second, patchOf(second, note(""), { language: "de" }));
  assert.equal(none.notes || none.tr, undefined, "cleared, it is gone in every language");
  // someone else has written it meanwhile: then it is a translation of that
  const stored = { ...CAFE, notes: "Lovely" };
  assert.deepEqual(patchOf(CAFE, note("Schön"), { language: "de", stored }), { tr: { de: { notes: "Schön" } } });
  assert.equal(checkWrite("places", "p1", "patch", first, placeContext({})).error, undefined);
});

test("a text that is there only as a translation shows to everyone, until it is taken away", () => {
  const old = { ...CAFE, tr: { de: { notes: "Hier war es schön" } } };
  delete old.notes;
  assert.equal(fieldIn(old, "notes", "en"), "Hier war es schön");
  assert.equal(fieldIn(old, "notes", "ru"), "Hier war es schön");
  assert.equal(fieldIn({ ...old, notes: "" }, "notes", "en"), "");
  assert.equal(fieldIn({ ...old, notes: "Lovely" }, "notes", "en"), "Lovely");
  assert.equal(fieldIn(CAFE, "bookHow", "de"), CAFE.bookHow ?? "");
});

test("a new name or address drops the stored map link; a translated name doesn't", () => {
  const stored = { ...CAFE, gmaps: "https://maps.example.com/1" };
  const rename = (now) => {
    now.f.name = "Tasca Verde";
  };
  assert.equal(patchOf(CAFE, rename, { stored }).gmaps, null);
  assert.equal("gmaps" in patchOf(CAFE, rename, { stored, language: "de" }), false);
});

test("other opening hours in words, or none, drop the ones that the app reckons with; a translation of them doesn't", () => {
  const stored = { ...CAFE, hours: "9-18", open: { mon: [["09:00", "18:00"]] } };
  const write = (hours) => (now) => {
    now.f.hours = hours;
  };
  assert.deepEqual(patchOf(stored, write("10-16")), { hours: "10-16", open: null });
  const cleared = applyPatch(stored, patchOf(stored, write("")));
  assert.equal(cleared.hours || cleared.open, undefined);
  assert.deepEqual(patchOf(stored, write("9 bis 18 Uhr"), { language: "de" }), {
    tr: { de: { hours: "9 bis 18 Uhr" } },
  });
  assert.equal("open" in patchOf(CAFE, write("10-16")), false);
});

test("the trip's own fields: read by type, null to remove one, and “no” is not nothing", () => {
  const place = { ...CAFE, extra: { km: 3, level: "easy" } };
  const patch = patchOf(place, (now) => {
    now.extra = { km: "4,5", level: "", dogs: "no" };
  });
  assert.deepEqual(patch, { extra: { km: 4.5, level: null, dogs: false } });
});

test("a link or check-out that was stored in a wrong form can be cleared", () => {
  const link = patchOf({ ...CAFE, bookUrl: "at the bar" }, (now) => {
    now.f.bookUrl = "";
  });
  assert.deepEqual(link, { bookUrl: "" });
  const stay = { cat: "stay", name: "Flat", to: "2027-05-09" };
  const dates = patchOf(stay, (now) => {
    now.f.to = "";
  });
  assert.deepEqual(dates, { to: null });
});

test("a new place holds what was filled in and nothing empty, and the server takes it", () => {
  const start = blankPlace("food", "all");
  const opened = formValues(start, null, "de");
  const now = structuredClone(opened);
  Object.assign(now.f, { name: " Tasca Azul ", tags: "fish", bookUrl: "example.com" });
  now.extra = { km: "", dogs: "no" };
  const place = buildNewPlace({ start, opened, now, language: "de", by: "u_1" });
  assert.equal(typeof place.order, "number");
  delete place.order;
  assert.deepEqual(place, {
    cat: "food",
    name: "Tasca Azul",
    tags: ["fish"],
    bookUrl: "https://example.com",
    extra: { dogs: false },
    srcLang: "de",
    by: "u_1",
  });
  const { error, message } = checkWrite("places", "tasca-azul", "create", place, placeContext({ fields: FIELDS }));
  assert.equal(error, undefined, message);
});

test("what stands in the way of saving is found one thing at a time", () => {
  const opened = formValues({ ...CAFE, cat: "stay", from: "", to: "" }, "p1", "en");
  const with_ = (f, more = {}) => ({ ...opened, ...more, f: { ...opened.f, ...f } });
  assert.equal(firstProblem(opened, opened, "editor"), null);
  assert.deepEqual(firstProblem(with_({ name: " ", to: "2027-05-09" }), opened, "editor"), {
    field: "name",
    why: "missing",
  });
  assert.deepEqual(firstProblem(with_({ cat: "" }), opened, "editor"), { field: "cat", why: "missing" });
  assert.equal(inputOf({ field: "cat", why: "missing" }), "f-cat");
  assert.deepEqual(firstProblem(with_({ to: "2027-05-09" }), opened, "editor"), { field: "from", why: "alone" });
  assert.deepEqual(firstProblem(opened, opened, "editor", ["to"]), { field: "to", why: "half" });
  // a member changes only notes and done: the dates of the stay don't stop them
  assert.equal(firstProblem(with_({ to: "2027-05-09" }), opened, "member"), null);
  // the day and time are not for a stay
  assert.equal(firstProblem(opened, opened, "editor", ["day"]), null);
  assert.deepEqual(firstProblem(with_({ cat: "food" }), opened, "editor", ["day"]), { field: "day", why: "half" });
  const far = firstProblem(with_({ cat: "food" }, { extra: { km: "far" } }), opened, "editor");
  assert.deepEqual(far, { field: "km", why: "unreadable" });
  assert.equal(inputOf(far), "f-x-km");
  assert.equal(inputOf({ field: "bookurl", why: "unreadable" }), "f-bookurl");
  assert.equal(slipIn(far, "from", "to"), null);
  assert.deepEqual(slipIn({ field: "to", why: "order" }, "from", "to"), { at: "to", why: "order" });
});

test("a search result gives way to the next one, and what was typed stays", () => {
  const form = formValues(blankPlace("", "food"), null, "en").f;
  const none = { name: "", address: "", catChosen: false };
  const cafe = { lat: 1, lng: 1, name: "Azul", address: "Rua Um 1", tag: "tourism=museum", label: "Azul" };
  const one = fillIn(form, none, cafe, false);
  assert.deepEqual([one.form.name, one.form.address, one.form.cat], ["Azul", "Rua Um 1", "museum"]);
  const two = fillIn(one.form, one.filled, { ...cafe, name: "Verde", address: "Rua Dois 2" }, false);
  assert.deepEqual([two.form.name, two.form.address], ["Verde", "Rua Dois 2"]);
  // the name that the list was searched for gives way to the real one
  const sought = fillIn({ ...form, name: "azul" }, { ...none, name: "azul" }, cafe, false);
  assert.equal(sought.form.name, "Azul");
  // a bare point has no address: the one that was filled in goes, the name stays
  const point = fillIn(two.form, two.filled, { lat: 2, lng: 2, label: "Point on the map" }, false);
  assert.deepEqual([point.form.name, point.form.address], ["Verde", ""]);
  // typed or chosen by the person
  const typed = { ...one.form, name: "Our bar", address: "At the corner", cat: "food" };
  const kept = fillIn(
    typed,
    { ...one.filled, catChosen: true },
    { ...cafe, name: "Verde", address: "Rua Dois 2" },
    false,
  );
  assert.deepEqual(kept.form, typed);
  // in an edit the address is replaced, never the name or the category
  const edit = fillIn(typed, none, { ...cafe, address: "Rua Dois 2" }, true);
  assert.deepEqual(edit.form, { ...typed, address: "Rua Dois 2" });
});

/* ---------- the category editor ---------- */
test("a template goes through the editor unchanged, and the category of stays is kept", () => {
  const raw = presetConfig("nature");
  const stay = { name: "Huts" };
  const settings = { ...raw, categories: { ...raw.categories, stay } };
  const saved = toConfig(fromConfig(settings), settings);
  assert.equal(checkTripConfig(saved), null);
  assert.deepEqual(saved.categories.stay, stay);
  assert.deepEqual(fromConfig(saved), fromConfig(settings));
});

test("the category editor saves only what was changed", () => {
  const edited = (raw, edit) => {
    const draft = structuredClone(fromConfig(raw));
    edit(draft);
    return changedConfig(draft, raw);
  };
  assert.deepEqual(
    edited({}, () => {}),
    {},
  );
  assert.deepEqual(Object.keys(edited({}, (d) => d.ideas.pop())), ["ideas"]);
  // the app's own categories, one with another name, or one more: they are still the app's own
  assert.deepEqual(Object.keys(edited({}, (d) => (d.cats[0].name = "Eating"))), ["categories"]);
  // one less, or another order: all there are, and the filters and ideas that were shown stay
  for (const edit of [(d) => d.cats.pop(), (d) => d.cats.reverse()]) {
    const saved = edited({}, edit);
    assert.deepEqual(Object.keys(saved), ["categories", "base", "quick", "ideas"]);
    const { quick, ideas } = fromConfig({});
    assert.deepEqual([fromConfig(saved).quick, fromConfig(saved).ideas], [quick, ideas]);
  }
  const own = { base: "none", categories: { a1: { name: "A", icon: "star" }, b1: { name: "B", icon: "star" } } };
  assert.deepEqual(Object.keys(edited(own, (d) => d.cats.pop())), ["categories"]);
});

test("a trip with the app's own categories shows its filters and ideas; one with only its own shows none", () => {
  assert.ok(fromConfig({}).quick.length && fromConfig({}).ideas.length);
  const own = fromConfig({ base: "none", categories: {} });
  assert.deepEqual([own.quick, own.ideas], [[], []]);
});

test("rows left empty aren't saved, nor a rule that says nothing or names a field that is gone", () => {
  const draft = fromConfig({ base: "none", categories: { a1: { name: "A", icon: "star" } } });
  draft.cats[0].subs.push(["s1", " "], ["s2", "Two"]);
  draft.fields.push({ key: "f1", label: " ", type: "text" }, { key: "f2", label: " Km ", type: "number", cats: [] });
  draft.filters.push(
    { key: "q1", emoji: "⭐", label: "Gone", field: { key: "f1", max: 3 } },
    { key: "q2", emoji: "⭐", label: "Says nothing", tags: ["x"], field: { key: "f2" } },
    { key: "q3", emoji: "⭐", label: "Near", field: { key: "f2", max: 3 } },
  );
  draft.ideas.push(["🔎", ""], ["🍺", "beer"]);
  const saved = toConfig(draft, {});
  assert.deepEqual(saved.categories.a1.subs, [["s2", "Two"]]);
  assert.deepEqual(saved.fields, [{ key: "f2", label: "Km", type: "number" }]);
  assert.deepEqual(saved.filters, [
    { key: "q2", emoji: "⭐", label: "Says nothing", tags: ["x"] },
    { key: "q3", emoji: "⭐", label: "Near", field: { key: "f2", max: 3 } },
  ]);
  assert.deepEqual(saved.ideas, [["🍺", "beer"]]);
});

test("a category counts the places that show under it: the first one also those of a category that is gone", () => {
  const places = ["a1", "b1", "b1", "gone", "stay", "trip"].map((cat) => ({ cat }));
  assert.deepEqual(countPlaces(places, [{ key: "a1" }, { key: "b1" }]), { a1: 2, b1: 2 });
  assert.deepEqual(countPlaces(places, [{ key: "a1" }]), { a1: 4 });
});

test("a field or rule that names what was removed says what the editor shows: for all, and nothing to find", () => {
  const settings = {
    base: "none",
    categories: { a1: { name: "A", icon: "star" }, b1: { name: "B", icon: "star" } },
    fields: [
      { key: "km", label: "Km", type: "number", cats: ["b1"] },
      { key: "up", label: "Up", type: "number", cats: ["b1", "stay"] },
      {
        key: "level",
        label: "Level",
        type: "choice",
        options: [
          ["o1", "Easy"],
          ["o2", "Hard"],
          ["o3", "Mad"],
        ],
      },
    ],
    filters: [
      { key: "q1", emoji: "⭐", label: "Easy", tags: ["x"], field: { key: "level", eq: "o1" } },
      { key: "q2", emoji: "⭐", label: "Hard", field: { key: "level", eq: "o2" } },
      { key: "q3", emoji: "⭐", label: "Short", tags: ["x"], field: { key: "km", max: 3 } },
    ],
  };
  const draft = fromConfig(settings);
  assert.deepEqual(changedConfig(draft, settings), {});
  draft.cats.pop(); // B
  draft.fields[2].options.shift(); // Easy
  draft.fields[0].type = "yesno";
  const saved = changedConfig(draft, settings);
  assert.deepEqual(
    saved.fields.map((field) => field.cats),
    [undefined, ["stay"], undefined],
  );
  assert.deepEqual(
    saved.filters.map((filter) => [filter.label, filter.field]),
    [
      ["Easy", undefined],
      ["Hard", { key: "level", eq: "o2" }],
      ["Short", undefined],
    ],
  );
  assert.equal(checkTripConfig(saved), null);
});

test("what is added gets a key that nothing uses, also not a place whose category or field was removed", () => {
  const used = usedKeys([{ cat: "cat2", name: "A", sub: "sub2", extra: { x1: "o3", x2: 4 } }]);
  assert.deepEqual(used, { cats: ["cat2"], subs: ["sub2"], fields: ["x1", "x2"], options: { x1: ["o3"] } });
  const one = [{ key: "a1", name: "A", icon: "star", color: "#111111", indoor: false, subs: [] }];
  assert.equal(newCategory(one, used, "New").key, "cat2_2");
  assert.deepEqual(newSub(one, used), ["sub2_2", ""]);
  assert.equal(newField([], used).key, "x3");
  const choice = { key: "x1", label: "", type: "choice", options: [["a", ""]] };
  assert.deepEqual(newOption(choice, used), ["o3_2", ""]);
  assert.equal(newFilter([]).key, "f1");
});

test("a new choice field, with the options it starts with and one more, is taken by the server", () => {
  const none = usedKeys([]);
  const draft = fromConfig({});
  const field = { ...newField([], none), label: "Level", type: "choice", options: firstOptions() };
  field.options.push(newOption(field, none));
  field.options.forEach((option, i) => (option[1] = ["Easy", "Middle", "Hard"][i]));
  draft.fields.push(field);
  const saved = changedConfig(draft, {});
  assert.equal(saved.fields[0].options.length, 3);
  assert.equal(checkTripConfig(saved), null);
});
