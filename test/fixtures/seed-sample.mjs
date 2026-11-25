// Fills an empty local trip with the fictional "Sample trip" the tests use: Lisbon, two travellers (Anna, the owner, and
// Ben), a shared flat and a family flat, ~120 made-up places with generated photos, and Russian, Ukrainian and Slovak.
// Everything goes through the app's own API and Claude's connector, like real use. Run by test/local.sh:
//   node test/fixtures/seed-sample.mjs <base> <owner-link-token-file> <connector-token-file>
// Writes .tokens-sample.json ({"<link token>": "<name>"}) for the tests. All names, places and texts are invented.
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { connector, signIn, signOut, pool } from "../../scripts/lib/connector.mjs";

const [base, ownerFile, mcpFile] = process.argv.slice(2);
const B = base.replace(/\/$/, "");
const call = connector(B, mcpFile);
const owner = await signIn(B, ownerFile);
const api = async (path, body, method = "POST") => {
  const r = await fetch(B + path, { method, headers: owner, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};

// 1. Trip settings and languages (the ready-made packs in translations/)
await call("update_trip_config", {
  title: "Sample trip", city: "Lisbon", start: "2027-04-10", end: "2027-04-15", tz: "Europe/Lisbon",
  center: { lat: 38.7110, lng: -9.1390 }, bounds: [[38.65, -9.25], [38.80, -9.05]],
  offline: { bounds: [[38.705, -9.148], [38.716, -9.130]], minZoom: 13, maxZoom: 15 },
  // The trip's own categories and filters: a sub for Christmas markets, a new "Surfing" category, a 🎄 filter.
  categories: { market: { subs: [["xmas", "Christmas markets", "out"]] }, surf: { name: "Surfing", icon: "beach", color: "#1c7ed6", indoor: false, subs: [["lessons", "Lessons"], ["spots", "Spots"]], tr: { ru: { name: "Сёрфинг" } } } },
  filters: [{ key: "xmas", emoji: "🎄", label: "Christmas", tags: ["christmas"], subs: ["xmas"], tr: { ru: "Рождество" } }],
  local: { ru: { title: "Пробная поездка", city: "Лиссабон" }, uk: { title: "Пробна подорож", city: "Лісабон" }, sk: { title: "Skúšobný výlet", city: "Lisabon" } },
});
for (const l of ["ru", "uk", "sk"]) await call("set_ui_strings", { lang: l, ...JSON.parse(readFileSync(new URL(`../../translations/${l}.json`, import.meta.url), "utf8")) });
await call("update_trip_brief", { text: "**Anna & Ben · Sample trip**\n\n## To do\n- Book the river cruise\n\n## Our taste\n- Local food, viewpoints, quirky museums" });

// 2. People: Ben can edit (Anna, the owner, was made by scripts/new-trip.mjs)
const ben = await api("/api/people", { name: "Ben", role: "editor", lang: "en" });
const benToken = new URL(ben.link).pathname.split("/").pop();
writeFileSync(".tokens-sample.json", JSON.stringify({ [readFileSync(ownerFile, "utf8").trim()]: "Anna", [benToken]: "Ben" }), { mode: 0o600 });

// 3. Photos: 40 generated pictures (coloured cards with a number), stored like real ones
const browser = await chromium.launch(), page = await browser.newPage();
const pictures = await page.evaluate(() => Array.from({ length: 40 }, (_, i) => {
  const draw = (w) => { const c = document.createElement("canvas"); c.width = w; c.height = Math.round(w * 0.66); const g = c.getContext("2d");
    g.fillStyle = `hsl(${(i * 47) % 360} 55% 55%)`; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#fff"; g.font = `bold ${w / 5}px sans-serif`; g.textAlign = "center"; g.fillText(String(i + 1), c.width / 2, c.height / 1.6);
    return c.toDataURL("image/jpeg", 0.8).split(",")[1]; };
  return { full: draw(800), small: draw(192) };
}));
await browser.close();
const photoIds = pictures.map((_, i) => (i + 1).toString(16).padStart(32, "a"));
await pool(pictures.map((p, i) => [p, photoIds[i]]), 6, async ([p, id]) => {
  await api("/api/admin/import", { kind: "blob", id, type: "image/jpeg", data: p.full });
  await api("/api/admin/import", { kind: "blob", id: id + "-s", type: "image/jpeg", data: p.small });
});

// 4. Places: two stays, two named places the tests use, and ~120 generated ones around the centre
const named = [
  ["our-flat", { name: "Flat in Alfama", cat: "stay", stayType: "airbnb", guests: ["Anna", "Ben"], lat: 38.7118, lng: -9.1300, address: "Rua Exemplo 1, Lisboa", order: 1 }],
  ["family-stay", { name: "Family flat", cat: "stay", stayType: "apartment", guests: [], lat: 38.7205, lng: -9.1450, address: "Rua Exemplo 99, Lisboa", order: 2 }],
  ["pastelaria", { name: "Pastelaria Exemplo", cat: "sweets", sub: "bakery", lat: 38.7139, lng: -9.1394, address: "Rua Exemplo 10, Lisboa", about: "Custard tarts warm from the oven.", tags: ["pastry", "indoor"], must: false, img: `asset:${photoIds[0]}` }],
  ["tasca", { name: "Tasca Exemplo", cat: "food", sub: "local", lat: 38.7100, lng: -9.1350, address: "Rua Exemplo 20, Lisboa", about: "Grilled fish and house wine.", hours: "12–23", notes: "", tags: ["fish", "indoor"], img: `asset:${photoIds[1]}` }],
];
const cats = [["food", "local"], ["food", "asian"], ["food", "veggie"], ["sweets", "coffee"], ["drinks", "cocktails"], ["drinks", "views"], ["activity", "tours"], ["sight", "landmarks"], ["museum", "museums"], ["hidden", "gardens"], ["market", "food"], ["shopping", "books"], ["action", "games"]];
const words = ["Azul", "Verde", "Sol", "Mar", "Rio", "Luz", "Pedra", "Vento", "Lua", "Ouro"];
const generated = Array.from({ length: 120 }, (_, i) => {
  const [cat, sub] = cats[i % cats.length], a = (i * 137.5 * Math.PI) / 180, r = 0.004 + (i % 12) * 0.0015; // a spiral around the centre
  return [`sample-${i + 1}`, {
    name: `${words[i % words.length]} ${cat} ${i + 1}`, cat, sub, lat: +(38.7110 + r * Math.sin(a)).toFixed(5), lng: +(-9.1390 + r * 1.3 * Math.cos(a)).toFixed(5),
    address: `Rua Exemplo ${100 + i}, Lisboa`, about: `A made-up ${cat} place for the tests.`, tags: i % 5 === 0 ? ["free", "outdoor"] : ["indoor"],
    img: `asset:${photoIds[(i + 2) % photoIds.length]}`, order: 10 + i,
  }];
});
await pool([...named, ...generated], 6, ([id, place]) => call("create_place", { id, place }));
await signOut(B, owner);
console.log(`sample trip: ${named.length + generated.length} places, 2 people, 3 languages, ${photoIds.length} photos`);
