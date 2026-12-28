// The search (web/src/lib/search.ts): one word and several of the same thing find the same places.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(s.endsWith("/i18n") ? `${s}/index.ts` : `${s}.ts`, c)
      : next(s, c),
});
await import("../../web/src/data/store.ts"); // first, as in the app: these files import each other
const { parseQuery, score } = await import("../../web/src/lib/search.ts");
const place = (/** @type {string[]} */ ...tags) => /** @type {any} */ ({ name: "Sample", cat: "food", tags });

test("the singular of what was typed counts as it", () => {
  for (const [typed, one] of Object.entries({
    cakes: "cake",
    cafes: "cafe",
    lakes: "lake",
    beaches: "beach",
    dishes: "dish",
    classes: "class",
    boxes: "box",
    buses: "bus",
    tomatoes: "tomato",
    pastries: "pastry",
    bars: "bar",
    glass: "glass",
    bus: "bus",
    gas: "gas",
  })) {
    const [word] = parseQuery(typed).words;
    assert.equal(word[0], typed);
    assert.deepEqual(word.slice(1, 2), one === typed ? [] : [one], typed);
  }
});
test("cake and cakes find the same, equally well", () => {
  assert.equal(score(place("cake"), parseQuery("cakes")), 6);
  for (const typed of ["cake", "cakes"]) assert.ok(score(place("pastry"), parseQuery(typed)) > 0, typed);
});
test("letters: found however they are typed, with or without their marks", () => {
  for (const [name, typed] of [
    ["Łódź", "lodz"],
    ["Smørrebrød", "smorrebrod"],
    ["Kadıköy", "kadikoy"],
    ["Straße", "strasse"],
    ["Đà Nẵng", "da nang"],
    ["Nona’s", "nona's"],
    ["أحمد", "احمد"],
    ["مَطْعَم", "مطعم"],
    ["שָׁלוֹם", "שלום"],
    ["צ׳יפס", "צ'יפס"],
    ["Café", "CAFÉ"],
  ]) {
    assert.ok(score({ ...place(), name }, parseQuery(typed)) > 0, `${typed} finds ${name}`);
    assert.ok(score({ ...place(), name: typed }, parseQuery(name)) > 0, `${name} finds ${typed}`);
  }
  // a vowel sign of Hindi is no accent: another word
  assert.equal(score({ ...place(), name: "दिल" }, parseQuery("दाल")), 0);
});
