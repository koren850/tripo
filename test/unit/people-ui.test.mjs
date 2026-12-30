// What the app does with person ids (web/src/lib): names through the roster, stays, search and filters, and list changes
// as $add and $remove that the server takes. Invented people only.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { applyPatch } from "../../lib/merge.ts";
import { checkWrite } from "../../lib/schema.ts";

// The app's imports have no file extension (Vite finds them).
registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(s === "../i18n" ? "../i18n/index.ts" : `${s}.ts`, c)
      : next(s, c),
});
const { useApp } = await import("../../web/src/data/store.ts");
const {
  byAssistant,
  catName,
  gmapsUrl,
  safeUrl,
  homeOf,
  isOthers,
  linksOf,
  setCategories,
  stayKind,
  subName,
  isIndoor,
  listChanges,
  stayLabel,
  typedTags,
  blobUrl,
  imgSrc,
  setPhotoBase,
} = await import("../../web/src/lib/places.ts");
const { fill } = await import("../../web/src/i18n/index.ts");
const { mayEdit, mayNote, nameOf, namesOf, present } = await import("../../web/src/lib/roster.ts");
const { liveMeets } = await import("../../web/src/lib/meets.ts");
const { parseQuery, score } = await import("../../web/src/lib/search.ts");
const { passesFilters } = await import("../../web/src/lib/visible.ts");

const people = (...names) =>
  useApp.setState({ roster: names.map((name, i) => ({ id: `p${i + 1}`, name })), meId: "p1" });
people("Anna", "Ben");

test("any word can be searched, also one that every object has", () => {
  for (const q of ["constructor", "__proto__ coffee"])
    assert.equal(score({ name: "Café", cat: "food" }, parseQuery(q)), 0);
});
test("a keyword that is the typed word counts more than one that only means the same", () => {
  const found = (tag, typed) => score({ name: "Place", cat: "food", tags: [tag] }, parseQuery(typed));
  assert.ok(found("coffee", "coffee") > found("cafe", "coffee"));
  assert.equal(found("cafe", "coffee"), found("espresso", "coffee"), "both only mean the same");
  assert.ok(found("bar", "bars") > found("drinks", "bars"), "one or many is the same word");
});
test("names come from the roster; someone who isn't in it is not shown", () => {
  assert.equal(nameOf("p2"), "Ben");
  assert.equal(nameOf(null), undefined);
  assert.deepEqual(namesOf(["p2", "gone", "p1"]), ["Ben", "Anna"]);
  assert.deepEqual(present(undefined), []);
});

test("a stay is called by its guests, also after a new name", () => {
  const stay = { name: "Casa Azul", cat: "stay", stayType: "hotel", guests: ["p2", "gone"] };
  assert.equal(stayLabel(stay, "p1"), "Ben’s hotel");
  assert.equal(stayLabel(stay, "p2"), "My hotel");
  people("Anna", "Benedikt");
  assert.equal(stayLabel(stay, "p1"), "Benedikt’s hotel");
  people("Anna", "Ben");
  assert.equal(stayLabel({ ...stay, guests: ["gone"] }, "p1"), "Casa Azul");
  const places = new Map([
    ["a", { ...stay, order: 1 }],
    ["b", { ...stay, guests: ["p1"], order: 2 }],
  ]);
  assert.equal(homeOf(places, "p1", "2027-05-01"), "b");
  assert.equal(homeOf(places, "p2", "2027-05-01"), "a");
});
test("a stay is someone else's only with other people's names on it", () => {
  const stay = { name: "Casa Azul", cat: "stay" };
  assert.equal(isOthers({ ...stay, guests: ["p2"] }, "p1"), true);
  assert.equal(isOthers({ ...stay, guests: ["p2", "p1"] }, "p1"), false);
  assert.equal(isOthers({ ...stay, guests: [] }, "p1"), false, "nobody said whose it is");
  assert.equal(isOthers(stay, "p1"), false);
  assert.equal(isOthers({ ...stay, guests: ["p2"] }, null), false, "it isn't known who is looking");
});
test("Hebrew writes its small words onto a Hebrew value, and with a hyphen before anything else", () => {
  assert.equal(fill("מ־{stay}", { stay: "הדירה" }), "מהדירה");
  assert.equal(fill("ב־{time}", { time: "10:30" }), "ב־10:30");
  assert.equal(fill("ה־{kind} שלנו", { kind: "Airbnb" }), "ה־Airbnb שלנו");
  assert.equal(fill("ב־{day}", {}), "ב־{day}", "a value that is not there");
});

test("search finds a place by the names of the people it suits; the filter goes by id", () => {
  const p = { name: "Miradouro", cat: "sight", for: ["p2"] };
  assert.ok(score(p, parseQuery("ben")) > 0);
  assert.equal(score(p, parseQuery("p2")), 0);
  assert.equal(passesFilters(p, { who: "p2" }), true);
  assert.equal(passesFilters(p, { who: "p1" }), false);
});

test("meet pins: not expired, and only of people who are here", () => {
  const pin = (id, until) => ({ id, by: "x", lat: 1, lng: 1, at: 1, until });
  const later = Date.now() + 60_000;
  assert.deepEqual(
    liveMeets([pin("p1", later), pin("gone", later), pin("p2", 1)]).map((m) => m.id),
    ["p1"],
  );
});

test("list changes: two people's edits of one list both land, and the server takes them", () => {
  assert.deepEqual(listChanges({ tags: [["a"], ["a"]], for: [[], []] }), {});
  const stored = {
    name: "Tasca",
    cat: "food",
    tags: ["wine", "view"],
    guests: ["p1"],
    imgs: [`asset:${"a".repeat(32)}`],
  };
  const mine = listChanges({
    tags: [stored.tags, ["wine", "late"]],
    guests: [stored.guests, ["p1", "p2"]],
    imgs: [stored.imgs, []],
  });
  assert.deepEqual(mine, { $add: { tags: ["late"], guests: ["p2"] }, $remove: { tags: ["view"], imgs: stored.imgs } });
  assert.equal(checkWrite("places", "x", "patch", mine).error, undefined);
  const theirs = applyPatch(stored, listChanges({ tags: [stored.tags, ["wine", "view", "cheap"]] }));
  const both = applyPatch(theirs, mine);
  assert.deepEqual([both.tags, both.guests, both.imgs], [["wine", "cheap", "late"], ["p1", "p2"], undefined]);
});

test("keywords: a stored one stays as it is, however long; only new ones are cut", () => {
  const long = "Traditional corner restaurant with live music";
  const stored = [long, "Wine", "bread, cheese"];
  const box = stored.join(", ");
  assert.ok(long.length > 40);
  assert.deepEqual(typedTags(box, stored), stored);
  const change = listChanges({ tags: [stored, typedTags(`${box}, New , new,`, stored)] });
  assert.deepEqual(change, { $add: { tags: ["new"] } });
  const { body, error } = checkWrite("places", "x", "patch", { notes: "hi", ...change });
  assert.equal(error, undefined);
  assert.deepEqual(applyPatch({ name: "Taverna", cat: "food", tags: stored }, body).tags, [...stored, "new"]);
  assert.deepEqual(typedTags(`wine, ${"x".repeat(50)}`, stored), ["Wine", "x".repeat(40)]);
  assert.deepEqual(typedTags("", stored), []);
  // more than fit (an import can keep them): none of the stored ones is lost
  const many = Array.from({ length: 42 }, (_, i) => `k${i}`);
  assert.deepEqual(typedTags(`${many.join(", ")}, new`, many), many);
});

test("links: titles or the site's name; old Instagram codes still work; only web addresses", () => {
  assert.deepEqual(
    linksOf({
      name: "x",
      cat: "food",
      links: [
        { url: "https://www.example.com/a" },
        { url: "https://example.com/b" },
        { url: "https://example.org", title: "Menu" },
        { url: "javascript:alert(1)" },
      ],
      reels: ["Ab_1"],
    }),
    [
      { url: "https://www.example.com/a", title: "example.com 1" },
      { url: "https://example.com/b", title: "example.com 2" },
      { url: "https://example.org", title: "Menu" },
      { url: "https://www.instagram.com/p/Ab_1/", title: "instagram.com" },
    ],
  );
});

test("photos come from the trip's own address; assistants by both names; roles", () => {
  const asset = `asset:${"b".repeat(32)}`;
  setPhotoBase("/t/abc123/api/blob/");
  assert.equal(blobUrl(asset, true), `/t/abc123/api/blob/${"b".repeat(32)}-s`);
  assert.equal(imgSrc({ name: "x", cat: "food", img: asset }), `/t/abc123/api/blob/${"b".repeat(32)}`);
  assert.deepEqual(
    ["assistant", "claude", "Anna"].map((by) => byAssistant({ name: "x", cat: "food", by })),
    [true, true, false],
  );
  assert.deepEqual(
    ["owner", "editor", "member", "viewer"].map((r) => [mayEdit(r), mayNote(r)]),
    [
      [true, true],
      [true, true],
      [false, true],
      [false, false],
    ],
  );
});

test("keys and texts that every object has something for, or that are cut in the middle, break nothing", async () => {
  const { t } = await import("../../web/src/i18n/index.ts");
  setCategories({ base: "none", categories: { constructor: { name: "constructor" } } });
  const p = { name: "Cafe \ud83d", cat: "constructor", sub: "constructor" };
  assert.deepEqual(
    [subName(p.cat, p.sub), catName(p.cat), isIndoor(p), stayKind("constructor"), t("constructor")],
    ["", "constructor", false, "stay", "constructor"],
  );
  assert.match(gmapsUrl(p), /query=Cafe%20%EF%BF%BD/);
  // "Google Maps" leads to Google Maps, whatever the place says
  for (const own of [
    "https://maps.app.goo.gl/x1",
    "https://www.google.co.il/maps/place/x",
    "https://maps.google.com/?cid=1",
  ])
    assert.equal(gmapsUrl({ ...p, gmaps: own }), own);
  for (const foreign of [
    "https://maps.google.example.org/x",
    "https://example.org/maps",
    "https://www.google.com@example.org/maps",
    "https://www.google.com/url?q=https://example.org",
  ])
    assert.match(gmapsUrl({ ...p, gmaps: foreign }), /^https:\/\/www\.google\.com\/maps\/search\//, foreign);
  assert.equal(safeUrl("https://bank.example@example.org/"), undefined);
  assert.equal(safeUrl(" https://example.org/a "), "https://example.org/a");
  setCategories(null);
  assert.equal(
    checkWrite("trip", "config", "patch", { categories: { constructor: { name: "Buildings" } } }).error,
    "invalid_config",
  );
});
