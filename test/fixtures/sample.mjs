// The fictional "Sample trip" the tests use, as an archive: Lisbon, Anna (the owner), Ben (an editor) and Mia (a member),
// a shared flat and a family flat, ~120 made-up places with drawn photos, Russian, Ukrainian and Slovak. Each test imports
// it into a trip of its own (test/helpers.mjs: sampleTrip). All names, places and texts are invented.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { addTexts, zipTo } from "../../lib/archive.ts";

const T0 = 1_780_000_000_000;
/** How many different photos the sample trip uses. */
export const PHOTOS = 40;
/** The id of the photo of place number i. */
export const photoId = (i) => ((i % PHOTOS) + 1).toString(16).padStart(32, "a");

const CONFIG = {
  title: "Sample trip", city: "Lisbon", start: "2027-04-10", end: "2027-04-15", tz: "Europe/Lisbon",
  center: { lat: 38.7110, lng: -9.1390 }, bounds: [[38.65, -9.25], [38.80, -9.05]], offline: { bounds: [[38.705, -9.148], [38.716, -9.130]] },
  // The trip's own categories and filters: a sub for Christmas markets, a new "Surfing" category, a 🎄 filter.
  categories: { market: { subs: [["xmas", "Christmas markets", "out"]] }, surf: { name: "Surfing", icon: "beach", color: "#1c7ed6", indoor: false, subs: [["lessons", "Lessons"], ["spots", "Spots"]], tr: { ru: { name: "Сёрфинг" } } } },
  filters: [{ key: "xmas", emoji: "🎄", label: "Christmas", tags: ["christmas"], subs: ["xmas"], tr: { ru: "Рождество" } }],
  local: { ru: { title: "Пробная поездка", city: "Лиссабон" }, uk: { title: "Пробна подорож", city: "Лісабон" }, sk: { title: "Skúšobný výlet", city: "Lisabon" } },
};
const NAMED = [
  ["our-flat", { name: "Flat in Alfama", cat: "stay", stayType: "airbnb", guests: ["anna", "ben"], lat: 38.7118, lng: -9.1300, address: "Rua Exemplo 1, Lisboa", order: 1 }],
  ["family-stay", { name: "Family flat", cat: "stay", stayType: "apartment", guests: [], lat: 38.7205, lng: -9.1450, address: "Rua Exemplo 99, Lisboa", order: 2 }],
  ["pastelaria", { name: "Pastelaria Exemplo", cat: "sweets", sub: "bakery", lat: 38.7139, lng: -9.1394, address: "Rua Exemplo 10, Lisboa", about: "Custard tarts warm from the oven.", tags: ["pastry", "indoor"], must: false, img: `asset:${photoId(0)}` }],
  ["tasca", { name: "Tasca Exemplo", cat: "food", sub: "local", lat: 38.7100, lng: -9.1350, address: "Rua Exemplo 20, Lisboa", about: "Grilled fish and house wine.", hours: "12–23", notes: "", tags: ["fish", "indoor"], img: `asset:${photoId(1)}` }],
];
const CATS = [["food", "local"], ["food", "asian"], ["food", "veggie"], ["sweets", "coffee"], ["drinks", "cocktails"], ["drinks", "views"], ["activity", "tours"], ["sight", "landmarks"], ["museum", "museums"], ["hidden", "gardens"], ["market", "food"], ["shopping", "books"], ["action", "games"]];
const WORDS = ["Azul", "Verde", "Sol", "Mar", "Rio", "Luz", "Pedra", "Vento", "Lua", "Ouro"];
const GENERATED = Array.from({ length: 120 }, (_, i) => {
  const [cat, sub] = CATS[i % CATS.length], a = (i * 137.5 * Math.PI) / 180, r = 0.004 + (i % 12) * 0.0015; // a spiral around the centre
  return [`sample-${i + 1}`, {
    name: `${WORDS[i % WORDS.length]} ${cat} ${i + 1}`, cat, sub, lat: +(38.7110 + r * Math.sin(a)).toFixed(5), lng: +(-9.1390 + r * 1.3 * Math.cos(a)).toFixed(5),
    address: `Rua Exemplo ${100 + i}, Lisboa`, about: `A made-up ${cat} place for the tests.`, tags: i % 5 === 0 ? ["free", "outdoor"] : ["indoor"], img: `asset:${photoId(i + 2)}`, order: 10 + i,
  }];
});

/** A coloured card with a number. */
const card = (i, w) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${Math.round(w * 0.66)}"><rect width="100%" height="100%" fill="hsl(${(i * 47) % 360} 55% 55%)"/><circle cx="${(w * (1 + (i % 5))) / 6}" cy="50%" r="${w / 8}" fill="#fff"/></svg>`)).jpeg({ quality: 80 }).toBuffer();

/** So many further places, the last ones of `photos` with a photo of their own: a trip as large as people make them
 *  (test/perf.mjs). The texts are as long as real ones. */
export const manyPlaces = (n, photos = 0) => Array.from({ length: n }, (_, i) => {
  const [id, p] = GENERATED[i % GENERATED.length], own = i < photos, turn = 1 + Math.floor(i / GENERATED.length) * 0.35, say = (what, times) => Array(times).fill(`${what} number ${i} is made up, like everything here.`).join(" ");
  return /** @type {[string, any]} */ ([`more-${i}-${id}`, { ...p, name: `${p.name} ${i}`, lat: +(38.7110 + (p.lat - 38.7110) * turn).toFixed(5), lng: +(-9.1390 + (p.lng + 9.1390) * turn).toFixed(5), order: 1000 + i, rating: 3 + (i % 20) / 10, ratingCount: 10 + i,
    img: own ? `asset:${ownPhoto(i)}` : p.img, about: say("About", 5), tips: say("Tip", 4), hours: "Mon–Sun 10:00–18:00", tr: { ru: { name: `Место ${i}`, about: say("О месте", 5) } } }]);
});
const ownPhoto = (i) => `c${i.toString(16).padStart(31, "0")}`;

/** The trip as an exported zip file. more: further places, as [id, data]. photos: how many of manyPlaces have their own. */
export async function sampleArchive(more = /** @type {[string, any][]} */ ([]), photos = 0) {
  const parts = [], zip = zipTo((c) => parts.push(new Blob([c]))), media = [];
  const ids = [...Array.from({ length: PHOTOS }, (_, i) => photoId(i)), ...Array.from({ length: photos }, (_, i) => ownPhoto(i))];
  for (const [i, photo] of ids.entries()) for (const [id, w] of /** @type {[string, number][]} */ ([[photo, 800], [`${photo}-s`, 192]])) {
    const bytes = new Uint8Array(await card(i, w));
    zip.add(`media/${id}`, bytes);
    media.push({ id, type: "image/jpeg", size: bytes.length, created_at: T0, sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  const languages = ["ru", "uk", "sk"].map((l) => ["i18n", l, JSON.parse(readFileSync(new URL(`../../translations/${l}.json`, import.meta.url), "utf8"))]);
  const places = [...NAMED, ...GENERATED, ...more].map(([id, d]) => ["places", id, { by: "assistant", ...d }]);
  const docs = [["trip", "config", CONFIG], ["trip", "brief", { text: "**Anna & Ben · Sample trip**\n\n## To do\n- Book the river cruise\n\n## Our taste\n- Local food, viewpoints, quirky museums" }], ...languages, ...places]
    .map(([col, id, data], i) => ({ col, id, version: 1, updated_at: T0 + i, data }));
  const history = places.map(([col, doc_id, data], i) => ({ id: i + 1, at: T0 + i, who_id: "anna", who: "Anna", action: "create", col, doc_id, name: data.name, changes: {}, version: 1, data }));
  const people = [["anna", "Anna", "owner"], ["ben", "Ben", "editor"], ["mia", "Mia", "member"]].map(([id, name, role]) => ({ id, name, role, lang: "en", created_at: T0 }));
  addTexts(zip, { trip: { docs, media }, people, history, exportedAt: T0 });
  zip.end();
  return new Blob(parts, { type: "application/zip" });
}
