// The shared data model (lib/schema.ts, merge.ts, geo.ts) and place search. Invented places: node --test test/unit
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as S from "../../lib/schema.ts";
import { cleanDoc } from "../../lib/archive.ts";
import { applyPatch, touches } from "../../lib/merge.ts";
import {
  CATEGORIES,
  CONFIG_KEYS,
  ICON_NAMES,
  OLD_CONFIG_KEYS,
  checkTripConfig,
  checkTripConfigWhole,
  okIcon,
} from "../../lib/shared.ts";
import { PRESETS, presetConfig } from "../../lib/presets.ts";
import { GEOCODER, countTiles, distanceM, inBounds } from "../../lib/geo.ts";
import { search, setGeocoder, GeocodeError } from "../../web/src/lib/geocode.ts";

const place = (body, mode = "create", ctx) => S.checkWrite("places", "cafe", mode, body, ctx);
const bad = (r, re) => assert.match(`${r.error}: ${r.message}`, re);
const who = (role, id = "p1") => ({ id, name: "Ann", role });

test("a full place passes as sent", () => {
  const body = {
    name: "Cafe Exemplo",
    cat: "sweets",
    sub: "bakery",
    short: "Warm tarts",
    address: "Rua Exemplo 1",
    lat: 38.7,
    lng: -9.1,
    gmaps: "https://example.com/x",
    about: "a",
    tips: "b",
    hours: "9–18",
    notes: "c",
    note: "d",
    status: "check",
    confidence: "low",
    verified: "2027-01-02",
    sources: [{ title: "t", url: "https://example.com" }],
    must: true,
    done: false,
    book: true,
    booked: false,
    bookPri: 2,
    bookHow: "online",
    bookUrl: "",
    by: "assistant",
    why: "w",
    whyFrom: "f",
    tags: ["pastry"],
    for: ["p1"],
    guests: ["p2"],
    veg: "ok",
    vegDish: "tart",
    rating: 4.5,
    ratingCount: 12,
    ratingSrc: "Google",
    crowd: "busy",
    crowdTimes: "noon",
    stayType: "hotel",
    from: "2027-04-10",
    to: "2027-04-12",
    img: "asset:" + "a".repeat(32),
    imgs: ["asset:" + "b".repeat(32)],
    credits: { ["a".repeat(32)]: { author: "A", license: "CC0", source: "https://example.com" } },
    links: [{ url: "https://example.com", title: "x", kind: "menu" }],
    reels: ["abc"],
    open: { mon: [["09:00", "24:00"]], sun: [], except: { "2027-04-11": [] } },
    day: "2027-04-11",
    time: "19:30",
    bookedAt: 1_800_000_000_000,
    bookedFor: "2027-04-11 19:30",
    bookRef: "R1",
    order: 3,
    srcLang: "en",
    extra: { km: 2 },
    tr: { ru: { about: "о" } },
  };
  assert.deepEqual(Object.keys(body).sort(), Object.keys(S.PLACE_FIELDS).sort(), "every field is tried");
  assert.deepEqual(place(body), { body });
});

test("every field refuses a wrong type, and has a limit", () => {
  for (const [k, rule] of Object.entries(S.PLACE_FIELDS)) {
    const wrong = rule.type === "boolean" ? "yes" : 12345.5e20;
    bad(place({ name: "x", [k]: wrong }), /invalid_field/);
    if (rule.type === "string") bad(place({ name: "x", [k]: "a".repeat(rule.max + 1) }), new RegExp(`${k}: `));
    if (rule.type === "list")
      bad(
        place({ name: "x", [k]: Array(rule.max + 1).fill(k === "imgs" ? "asset:" + "a".repeat(32) : "p1") }),
        new RegExp(`${k}: a list`),
      );
  }
  bad(place({ name: "x", open: { mon: [["9", "18:00"]] } }), /open/);
  bad(place({ name: "x", links: [{ url: "javascript:alert(1)" }] }), /links/);
  bad(place({ name: "x", tr: { ru: { address: "x" } } }), /tr/);
  bad(place({ name: "x", day: "2027-13-01" }), /day/);
  bad(place({ name: "x", lat: 91 }), /lat/);
  bad(place(JSON.parse('{"name":"x","__proto__":{"a":1}}')), /unknown field/);
});

test("name, unknown and removed keys, categories, the trip's fields", () => {
  bad(place({ cat: "food" }), /name: required/);
  bad(place({ name: "  " }, "set"), /name: required/);
  bad(place({ name: null }, "patch"), /name/);
  assert.ok(place({ notes: "x" }, "patch").body);
  for (const k of [...S.REMOVED_FIELDS, "colour", "constructor", "__proto__x"])
    bad(place({ name: "x", [k]: 1 }), /unknown field/);
  assert.equal(place({ name: "x", by: "claude", updatedBy: "Bo", updatedAt: 1 }).body.by, "assistant");
  assert.deepEqual(place({ name: "x", by: "assistant", updatedAt: 5, note: null }).body, {
    name: "x",
    by: "assistant",
  });
  const ctx = S.placeContext(presetConfig("nature"));
  bad(place({ name: "x", cat: "food" }, "create", ctx), /cat: one of/);
  bad(place({ name: "x", extra: { level: "extreme" } }, "create", ctx), /extra/);
  assert.ok(place({ name: "x", cat: "trail", extra: { level: "easy", km: null } }, "patch", ctx).body);
});

test("restore keeps what it can of an old place and drops the rest", () => {
  const r = place(
    {
      id: "old",
      _check: 1,
      fav: false,
      approx: true,
      name: "Old",
      cat: "gone",
      by: "claude",
      tags: ["a", 7],
      lat: "38",
      about: "a".repeat(9000),
      reels: [],
      extra: { anything: "x", broken: {} },
      tr: { ru: { about: "о", junk: "x" }, "??": {} },
      updatedAt: 1,
    },
    "restore",
    S.placeContext(null),
  );
  assert.deepEqual(r.body, {
    name: "Old",
    cat: "gone",
    by: "assistant",
    tags: ["a"],
    about: "a".repeat(9000),
    reels: [],
    extra: { anything: "x" },
    tr: { ru: { about: "о" } },
  });
});

test("a restore drops the wrong items of a list, not the list", () => {
  const id = "a".repeat(32);
  const r = place(
    {
      name: "Old",
      lat: 95,
      lng: 9,
      rating: 7,
      sources: [
        { title: "A", url: "https://e.com", lang: "en" },
        "junk",
        { title: 5 },
        { title: null, url: "https://f.com" },
      ],
      links: [{ url: "javascript:alert(1)" }, { url: "https://e.com", title: 3 }],
      credits: { [id]: { author: "A", year: 1999 }, short: { author: "B" } },
      open: { mon: [["09:00", "18:00"]], tue: "closed", except: { "2027-04-11": [], soon: [] } },
    },
    "restore",
  ).body;
  assert.deepEqual(r, {
    name: "Old",
    lng: 9,
    rating: 7,
    sources: [{ title: "A", url: "https://e.com" }, { url: "https://f.com" }],
    links: [{ url: "https://e.com" }],
    credits: { [id]: { author: "A" } },
    open: { mon: [["09:00", "18:00"]], except: { "2027-04-11": [] } },
  });
  assert.ok(place({ ...r, rating: 5 }, "set").body, "what is left passes as a new write");
  assert.deepEqual(
    S.checkWrite("trip", "config", "restore", { title: "T", start: "soon", tr: {}, name: "x", idleDays: null }).body,
    { title: "T" },
  );
  assert.deepEqual(S.checkWrite("i18n", "de", "restore", { strings: { Done: "Fertig", Bad: 1 } }).body, {
    strings: { Done: "Fertig" },
    name: "de",
  });
  assert.deepEqual(
    S.checkWrite("trip", "brief", "restore", { text: "hi", tr: { ru: { text: "п" }, "??": 1 }, old: 1 }).body,
    { text: "hi", tr: { ru: { text: "п" } } },
  );
});

test("conflicts: only guarded fields that the write touches, changed since its base", () => {
  const base = { name: "A", notes: "one", tr: { ru: { notes: "1" }, uk: { notes: "1" } } };
  const hit = (body, current, b = base, mode = "patch") => S.conflicts("places", "a", { mode, body, base: b, current });
  assert.equal(hit({ notes: "mine" }, { ...base, done: true }), false, "someone marked it done");
  assert.equal(hit({ notes: "mine" }, { ...base, notes: "theirs" }), true);
  assert.equal(hit({ name: "B" }, { ...base, notes: "theirs" }), false);
  assert.equal(hit({ tr: { ru: { notes: "2" } } }, { ...base, tr: { ru: { notes: "3" } } }), true);
  assert.equal(
    hit({ tr: { ru: { notes: "2" } } }, { ...base, tr: { ...base.tr, uk: { notes: "3" } } }),
    false,
    "another language",
  );
  assert.equal(hit({ notes: "mine" }, base, null), true, "base unknown");
  assert.equal(hit({ done: true }, base, null), false);
  assert.equal(hit({ name: "A" }, { ...base, notes: "theirs" }, base, "set"), true, "a set replaces the notes too");
  assert.equal(hit(null, base, null, "delete"), false);
  const cfg = (body, current, mode = "patch") =>
    S.conflicts("trip", "config", { mode, body, base: { title: "T", city: "C", updatedAt: 1 }, current });
  assert.equal(cfg({ title: "X" }, { title: "T", city: "D", updatedAt: 2 }), false);
  assert.equal(cfg({ city: "X" }, { title: "T", city: "D" }), true);
  assert.equal(cfg({ title: "X" }, { title: "T", city: "D" }, "set"), true);
  assert.equal(cfg({ title: "X" }, { title: "T", city: "C", updatedAt: 2 }, "set"), false);
  assert.equal(cfg({ color: "#000000" }, { title: "T", city: "C", color: "#ffffff" }), true, "added by someone since");
  assert.equal(S.conflicts("marks", "a.p1", { mode: "set", body: { want: true }, base: null, current: {} }), false);
});

test("$add, $remove and per-key merges", () => {
  const prev = {
    name: "A",
    tags: ["a", "b"],
    links: [{ url: "https://e.com/1", title: "old" }],
    extra: { km: 1, up: 2 },
    about: "x",
    tr: { ru: { about: "х", name: "А" } },
  };
  const patch = {
    $add: { tags: ["c", "a"], links: [{ url: "https://e.com/1", title: "new" }] },
    $remove: { tags: ["b"] },
    extra: { km: null, top: 3 },
  };
  assert.ok(place(patch, "patch").body);
  const next = applyPatch(prev, patch);
  assert.deepEqual(
    [next.tags, next.links, next.extra, next.tr],
    [["a", "c"], [{ url: "https://e.com/1", title: "new" }], { up: 2, top: 3 }, prev.tr],
  );
  assert.deepEqual(prev.tags, ["a", "b"], "prev is not changed");
  assert.equal("links" in applyPatch(prev, { $remove: { links: ["https://e.com/1"] } }), false);
  assert.ok(place({ $remove: { links: ["https://e.com/1"] } }, "patch").body);
  const long = "a keyword that was longer than forty letters when it was imported"; // an import keeps it, so it can be removed
  assert.ok(place({ $add: { tags: ["new"] }, $remove: { tags: [long] } }, "patch").body);
  bad(place({ $add: { tags: [long] } }, "patch"), /up to 40/);
  bad(place({ $remove: { for: ["no id!"] } }, "patch"), /person's id/);
  assert.deepEqual(
    applyPatch(prev, { about: "y" }).tr,
    { ru: { name: "А" } },
    "a changed text drops its old translation",
  );
  assert.deepEqual(applyPatch(prev, { about: "y", tr: { ru: { about: "у" } } }).tr, { ru: { name: "А", about: "у" } });
  assert.equal("tr" in applyPatch(prev, { tr: { ru: null } }), false);
  // two owners, each with one switch: neither undoes the other's
  assert.deepEqual(
    applyPatch({ assistant: { delete: false, settings: false } }, { assistant: { settings: true } }).assistant,
    { delete: false, settings: true },
  );
  assert.deepEqual(
    [applyPatch({}, { assistant: { delete: true } }), applyPatch({ assistant: { delete: true } }, { assistant: null })],
    [{ assistant: { delete: true } }, {}],
  );
  bad(place({ tags: [], $add: { tags: ["x"] } }, "patch"), /not both/);
  bad(place({ $add: { name: ["x"] } }, "patch"), /not a list/);
  bad(place({ $add: { tags: [1] } }, "patch"), /\$add\.tags/);
  bad(place({ $add: { tags: ["x"] } }, "create"), /unknown field/);
  const full = { name: "A", imgs: Array.from({ length: 7 }, (_, i) => "asset:" + String(i).repeat(32)) };
  bad(S.checkDoc("places", "a", full, { patch: { $add: { imgs: [full.imgs[6]] } } }), /imgs/);
  assert.ok(touches({ tr: { ru: { notes: "x" } } }, "notes"));
});

test("checks on the whole document", () => {
  bad(S.checkDoc("places", "a", { name: "A", from: "2027-04-12", to: "2027-04-10" }), /check-out/);
  assert.equal(S.checkDoc("places", "a", { name: "A", about: "ü".repeat(200_000) }).error, "too_large");
  assert.equal(S.checkDoc("places", "a", { name: "A", about: "ü".repeat(190_000) }), null, "characters, not bytes");
  bad(
    S.checkDoc("trip", "config", {
      offline: {
        bounds: [
          [0, 0],
          [1, 1],
        ],
      },
    }),
    /invalid_config/,
  );
  assert.equal(S.checkDoc("places", "a", { name: "A" }), null);
});

test("the other documents and ids", () => {
  assert.ok(S.checkWrite("trip", "brief", "patch", { text: "hi", tr: { ru: { text: "привет" } } }).body);
  bad(S.checkWrite("trip", "brief", "patch", { extra: 1 }), /unknown field/);
  assert.ok(S.checkWrite("marks", "cafe.p1", "set", { want: true }).body);
  bad(S.checkWrite("marks", "cafe.p1", "set", { want: false }), /want/);
  assert.deepEqual(S.parseMarkId("a.b.p1"), { placeId: "a.b", personId: "p1" });
  assert.equal(S.checkWrite("marks", "nodot", "set", { want: true }).error, "bad_path");
  assert.ok(S.checkWrite("meet", "p1", "set", { name: "📍 Ann", by: "Ann", lat: 1, lng: 2, at: 1, until: 2 }).body);
  assert.ok(S.checkWrite("i18n", "de", "set", { name: "Deutsch", strings: { Done: "Fertig" } }).body);
  assert.equal(S.checkWrite("i18n", "en", "set", { name: "English" }).error, "bad_path");
  assert.equal(S.checkWrite("trip", "other", "set", {}).error, "bad_path");
  assert.ok(
    S.checkWrite("trip", "config", "patch", { name: "Trip settings", color: "#0f6e5c", assistant: { delete: true } })
      .body,
  );
  bad(S.checkWrite("trip", "config", "patch", { color: "red" }), /color/);
  bad(S.checkWrite("trip", "config", "patch", { nope: 1 }), /unknown setting/);
  assert.deepEqual(S.checkWrite("trip", "config", "patch", { name: "Trip settings", title: null }).body, {
    title: null,
  });
  assert.deepEqual(S.checkWrite("trip", "config", "set", { title: "T", city: null }).body, { title: "T" });
  assert.deepEqual(S.checkWrite("trip", "config", "restore", { nope: 1, title: "T" }).body, { title: "T" });
  bad(S.checkWrite("trip", "config", "patch", { start: "2027-13-01" }), /start/);
  assert.deepEqual(S.parseToken("abc123~" + "s".repeat(32)), { tripId: "abc123", secret: "s".repeat(32) });
  for (const t of ["abc123", "abc123~short", "ABC123~" + "s".repeat(32), "abc123~" + "s".repeat(32) + "~x", null])
    assert.equal(S.parseToken(t), null);
});

test("a patch can't strip what a mark, pin or language needs", () => {
  const cases = [
    ["meet", "p1", { lat: 1, lng: 2, until: 3 }],
    ["marks", "a.p1", { want: true }],
    ["i18n", "de", { name: "Deutsch" }],
  ];
  for (const [col, id, doc] of cases) {
    assert.equal(S.checkDoc(col, id, doc, { mode: "patch" }), null);
    for (const k of Object.keys(doc)) {
      const patch = S.checkWrite(col, id, "patch", { [k]: null }).body;
      bad(S.checkDoc(col, id, applyPatch(doc, patch), { mode: "patch", patch }), /required/);
    }
    bad(S.checkDoc(col, id, {}, { mode: "patch" }), /required/);
    bad(S.checkDoc(col, id, {}, { mode: "restore" }), /required/);
    assert.equal(S.checkDoc(col, id, null, { mode: "delete" }), null);
  }
});

test("the settings and the brief can't be deleted", () => {
  for (const id of S.TRIP_DOCS) bad(S.checkWrite("trip", id, "delete"), /invalid_argument: .*deleted/);
  assert.deepEqual(S.checkWrite("places", "a", "delete"), { body: null });
});

test("settings of older versions are taken, and not kept: old exports and old phones still send them", () => {
  assert.deepEqual(OLD_CONFIG_KEYS, ["name", "tr"]);
  for (const key of OLD_CONFIG_KEYS) assert.ok(!CONFIG_KEYS.includes(key), key);
  const old = { title: "T", name: "Trip", tr: { ru: { name: "Поездка" } } };
  assert.equal(checkTripConfig(old), null);
  for (const mode of /** @type {const} */ (["create", "set", "patch", "restore"]))
    assert.deepEqual(S.checkWrite("trip", "config", mode, old).body, { title: "T" }, mode);
  assert.deepEqual(cleanDoc("trip", "config", { ...old, updatedAt: 5, updatedBy: "Ann" }), {
    data: { title: "T", updatedAt: 5, updatedBy: "Ann" },
  });
  // what never was a setting is still refused, and the message doesn't offer the old ones
  const { error, message } = S.checkWrite("trip", "config", "patch", { nmae: "x" });
  assert.equal(error, "invalid_config");
  assert.match(message, /unknown setting "nmae" \(allowed: title, /);
  assert.doesNotMatch(message, /\bname\b|\btr\b/);
});

test("who may write what", () => {
  const can = (role, col, id, mode, body, deleted, allow) =>
    S.writeRefusal(who(role), { col, id, mode, body, deleted, allow })?.error || "yes";
  assert.equal(can("owner", "places", "a", "delete"), "yes");
  assert.equal(can("owner", "places", "a", "restore", {}, true), "yes");
  assert.equal(can("editor", "places", "a", "create", { name: "A" }), "yes");
  assert.equal(can("editor", "places", "a", "delete"), "owner_only");
  assert.equal(can("editor", "places", "a", "restore", {}, false), "yes");
  const own = (role, col, mode, deleted) =>
    S.writeRefusal(who(role), { col, id: "a", mode, body: {}, deleted, theirs: true })?.error || "yes";
  assert.equal(own("editor", "places", "delete", false), "yes", "a place they added");
  assert.equal(own("editor", "places", "restore", true), "yes", "and their own delete of it, taken back");
  assert.equal(own("editor", "places", "set", true), "owner_only");
  assert.equal(own("editor", "i18n", "delete", false), "owner_only");
  assert.equal(own("member", "places", "delete", false), "read_only");
  assert.equal(can("editor", "places", "a", "restore", {}, true), "owner_only");
  assert.equal(can("editor", "places", "a", "create", { name: "A" }, true), "owner_only");
  assert.equal(can("editor", "places", "a", "set", { name: "A" }, true), "owner_only");
  assert.equal(can("editor", "places", "a", "patch", { name: "A" }, true), "yes", "left to the store's 404");
  assert.equal(can("editor", "trip", "brief", "set", { text: "x" }, true), "owner_only");
  assert.equal(can("owner", "places", "a", "create", { name: "A" }, true), "yes");
  assert.equal(can("member", "marks", "a.p1", "set", { want: true }, true), "yes", "mark again after unmarking");
  assert.equal(can("editor", "trip", "brief", "patch", { text: "x" }), "yes");
  assert.equal(can("editor", "trip", "config", "patch", {}), "owner_only");
  assert.equal(can("member", "places", "a", "patch", { done: true, notes: "x", tr: { ru: { notes: "y" } } }), "yes");
  assert.equal(can("member", "places", "a", "patch", { name: "x" }), "read_only");
  assert.equal(can("member", "places", "a", "patch", { tr: { ru: { about: "y" } } }), "read_only");
  assert.equal(can("member", "places", "a", "create", { done: true }), "read_only");
  assert.equal(can("member", "marks", "a.p1", "set"), "yes");
  assert.equal(can("member", "marks", "a.p2", "set"), "read_only");
  assert.equal(can("member", "meet", "p1", "set"), "yes");
  assert.equal(can("owner", "meet", "p2", "set"), "read_only");
  assert.equal(can("owner", "meet", "p2", "delete"), "yes");
  assert.equal(can("viewer", "marks", "a.p1", "set"), "read_only");
  assert.equal(
    S.writeRefusal({ role: "member" }, { col: "marks", id: "nodot", mode: "set" }).error,
    "read_only",
    "no id matches no mark",
  );
  // assistants: places and the brief; deleting and settings only when the owner allows each
  const D = { delete: true };
  const C = { settings: true };
  assert.equal(can("assistant", "places", "a", "create", { name: "A" }), "yes");
  assert.equal(can("assistant", "trip", "brief", "patch", { text: "x" }), "yes");
  assert.equal(can("assistant", "marks", "a.p1", "set", { want: true }), "read_only");
  for (const [allow, want] of [
    [undefined, "owner_only"],
    [C, "owner_only"],
    [D, "yes"],
  ]) {
    assert.equal(can("assistant", "places", "a", "delete", null, false, allow), want);
    assert.equal(can("assistant", "places", "a", "restore", { name: "A" }, true, allow), want);
  }
  for (const [allow, want] of [
    [undefined, "owner_only"],
    [D, "owner_only"],
    [C, "yes"],
  ]) {
    assert.equal(can("assistant", "trip", "config", "patch", { title: "x" }, false, allow), want);
    assert.equal(can("assistant", "i18n", "de", "set", { name: "Deutsch" }, false, allow), want);
  }
  assert.equal(can("assistant", "i18n", "de", "delete", null, false, C), "owner_only");
  assert.equal(can("assistant", "trip", "config", "patch", { assistant: null }, false, { ...C, ...D }), "owner_only");
  assert.equal(can("claude", "places", "a", "patch", {}), "read_only");
});

test("the tables are valid SQLite", () => {
  const names = (tables) => {
    const db = new DatabaseSync(":memory:");
    for (const sql of [...tables, ...tables]) db.exec(sql);
    return db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((r) => r.name);
  };
  assert.deepEqual(names(S.TABLES_SQL), [
    "activity",
    "blobs",
    "challenges",
    "docs",
    "invites",
    "meta",
    "ops",
    "passkeys",
    "people",
    "sessions",
  ]);
  assert.deepEqual(names(S.REGISTRY_SQL), [
    "challenges",
    "codes",
    "log",
    "meta",
    "passkeys",
    "sessions",
    "slugs",
    "tokens",
    "tries",
    "trips",
  ]);
});

test("a trip's address", () => {
  for (const s of ["lisbon-2027", "abc", "a".repeat(40), "7-9"]) assert.ok(S.okSlug(s), s);
  for (const s of [
    "ab",
    "a".repeat(41),
    "-abc",
    "abc-",
    "Lisbon",
    "a.b.c",
    "a/b",
    "join",
    "setup",
    "assets",
    "",
    null,
    123,
  ])
    assert.ok(!S.okSlug(s), String(s));
  assert.equal(S.suggestSlug("Lisbon", "2027-04-10"), "lisbon-2027");
  assert.equal(S.suggestSlug("São João / Süd", null), "sao-joao-sud");
  assert.equal(S.suggestSlug("ירושלים", "2027-04-10"), "trip-2027", "no Latin letters");
  assert.equal(S.suggestSlug("ליסבון 2027", "2027-04-10"), "trip-2027", "only the year is in digits");
  assert.equal(S.suggestSlug("ליסבון 2027", null), "trip");
  assert.equal(S.suggestSlug("Lisbon 2027", "2027-04-10"), "lisbon-2027", "the year once");
  assert.equal(S.suggestSlug("", ""), "trip");
  for (const city of ["x", "home", "Z".repeat(90), "a".repeat(29) + " b", "--"])
    assert.ok(S.okSlug(S.suggestSlug(city, "")), city);
});

test("an owner without a checked passkey can only look", () => {
  const owner = { role: "owner" };
  const now = 1e12;
  assert.equal(S.actingRole(owner, { passkey_at: null }), "viewer");
  assert.equal(S.actingRole(owner, null), "viewer");
  assert.equal(S.actingRole(owner, { passkey_at: 1 }), "owner");
  assert.equal(S.actingRole({ role: "member" }, {}), "member");
  assert.ok(S.isFresh({ passkey_at: now - S.LIMITS.freshMs }, now));
  for (const at of [null, now - S.LIMITS.freshMs - 1, now + 1]) assert.ok(!S.isFresh({ passkey_at: at }, now));
});

test("icons and templates: one list each", () => {
  const drawings = /const ICONS: Record<string, string> = \{([\s\S]*?)\n\};/.exec(
    readFileSync(new URL("../../web/src/lib/places.ts", import.meta.url), "utf8"),
  )[1];
  assert.deepEqual(
    [...drawings.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]).sort(),
    [...ICON_NAMES].sort(),
    "a drawing for each icon name",
  );
  assert.equal(S.ICONS, ICON_NAMES);
  assert.deepEqual(S.TEMPLATES, Object.keys(PRESETS));
  for (const k of Object.keys(CATEGORIES)) assert.ok(okIcon(k), k);
  for (const name of S.TEMPLATES) {
    const c = presetConfig(name);
    assert.equal(checkTripConfig(c), null, name);
    assert.equal(checkTripConfigWhole(c), null, name);
  }
  assert.deepEqual(Object.keys(S.placeJsonSchema().properties).sort(), Object.keys(S.PLACE_FIELDS).sort());
});

test("tiles and distances", () => {
  const b = [
    [38.705, -9.148],
    [38.716, -9.13],
  ];
  assert.ok(countTiles(b) < countTiles(b, 0), "offline areas start at zoom 8");
  assert.equal(countTiles(b, 13, 15), 8);
  assert.equal(
    countTiles(
      [
        [-85, -180],
        [85, 180],
      ],
      0,
      2,
    ),
    1 + 4 + 16,
  );
  assert.ok(Math.abs(distanceM({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }) - 111_195) < 10);
  assert.ok(inBounds(38.71, -9.14, b) && !inBounds(38.8, -9.14, b));
});

test("place search (no network: fetch is replaced)", async () => {
  const real = globalThis.fetch;
  const asked = [];
  let answer = () =>
    Response.json({
      features: [
        {
          geometry: { coordinates: [-9.1, 38.7] },
          properties: {
            name: "Cafe Exemplo",
            street: "Rua Exemplo",
            housenumber: "1",
            postcode: "1000",
            city: "Town",
            country: "Land",
          },
        },
        { geometry: { coordinates: [-9.2, 38.8] }, properties: { street: "Rua Outra", city: "Town" } },
        { geometry: {}, properties: { name: "no position" } },
      ],
    });
  globalThis.fetch = async (url) => {
    asked.push(new URL(url));
    return answer();
  };
  try {
    assert.deepEqual(await search(" a "), []);
    assert.equal(asked.length, 0);
    assert.deepEqual(await search("cafe", { lat: 38.7, lng: -9.1 }), [
      { name: "Cafe Exemplo", address: "Rua Exemplo 1, 1000 Town, Land", lat: 38.7, lng: -9.1 },
      { name: "Rua Outra", address: "Town", lat: 38.8, lng: -9.2 },
    ]);
    assert.equal(asked[0].origin + asked[0].pathname, GEOCODER.url);
    assert.deepEqual(Object.fromEntries(asked[0].searchParams), {
      q: "cafe",
      limit: "8",
      lang: "default",
      lat: "38.7",
      lon: "-9.1",
    });
    answer = () => {
      throw new TypeError("network");
    };
    await assert.rejects(search("cafe"), (e) => e.code === "failed");
    // (last: after "slow down" the app asks nothing for a minute)
    answer = () => new Response("", { status: 429 });
    await assert.rejects(search("cafe"), (e) => e instanceof GeocodeError && e.code === "busy");
    setGeocoder(async (q) => [{ name: q, address: "", lat: 0, lng: 0 }]);
    assert.equal((await search("other"))[0].name, "other");
  } finally {
    globalThis.fetch = real;
  }
});

test("a list of one text is not a text: a key that is missing, and a time in a list, are refused", () => {
  const label = "Distance";
  const emoji = "🌊";
  for (const config of [
    { fields: [{ label, type: "number" }] },
    { fields: [{ key: ["km"], label, type: "number" }] },
    {
      fields: [
        {
          key: "km",
          label,
          type: "choice",
          options: [
            ["easy", "Easy"],
            [null, "Hard"],
          ],
        },
      ],
    },
    { filters: [{ emoji, label, tags: ["sea"] }] },
    { filters: [{ key: "sea", emoji, label, field: { eq: true } }] },
    { categories: { food: { subs: [[null, "Local"]] } } },
    { tz: ["Europe/Lisbon"] },
  ])
    bad(S.checkWrite("trip", "config", "set", config), /invalid_config/);
  // the app would split it, and end with an error on every phone
  for (const open of [{ mon: [[["09:00"], "12:00"]] }, { except: { "2027-04-12": [["09:00", ["12:00"]]] } }]) {
    bad(S.checkWrite("places", "a", "set", { name: "A", open }), /open/);
    const { body } = S.checkWrite("places", "a", "restore", { name: "A", open: { tue: [], ...open } });
    assert.deepEqual(body.open.tue, []);
    assert.equal(JSON.stringify(body.open).includes("09:00"), false);
  }
});
