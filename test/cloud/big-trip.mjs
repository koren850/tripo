#!/usr/bin/env node
// A big invented old trip, as the folder scripts/legacy-export.mjs reads:
//   node test/cloud/big-trip.mjs <new folder>
// About 300 documents, 2,000 history rows and 800 photo files (75 MB). Names and places are made up, photos are noise.
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join as path } from "node:path";
import sharp from "sharp";

const dir = process.argv[2];
if (!dir) {
  console.error("node test/cloud/big-trip.mjs <new folder>");
  process.exit(1);
}
const PLACES = 300;
const PHOTOS = 400;
const HISTORY = 2000;
const T0 = 1_780_000_000_000;
mkdirSync(path(dir, "blobs"), { recursive: true });

const blobs = [];
const noise = async (w, h, quality) =>
  sharp(randomBytes(w * h * 3), { raw: { width: w, height: h, channels: 3 } })
    .blur(0.6)
    .jpeg({ quality })
    .toBuffer();
for (let i = 0; i < PHOTOS; i++) {
  const id = randomBytes(16).toString("hex");
  const big = i % 40 === 0; // a few near the 1.8 MB an upload may have
  for (const [name, b] of [
    [id, await noise(...(big ? [2200, 1700, 80] : [740, 560, 72]))],
    [`${id}-s`, await noise(130, 96, 60)],
  ]) {
    writeFileSync(path(dir, "blobs", name), b);
    blobs.push({
      id: name,
      type: "image/jpeg",
      created_at: T0,
      n: b.length,
      sha256: createHash("sha256").update(b).digest("hex"),
    });
  }
}
const words = "harbour lantern copper meadow violet anchor saffron tunnel marble willow ember quarry".split(" ");
const text = (n, seed) =>
  Array.from({ length: n }, (_, i) => words[(i * 7 + seed * 5 + (i >> 3)) % words.length]).join(" ");
const photo = (i) => `asset:${blobs[(i % PHOTOS) * 2].id}`;
const place = (i, v = 9) => ({
  name: `Invented place ${i}`,
  cat: i % 12 ? ["food", "sight", "shop"][i % 3] : "stay",
  lat: 38.7 + (i % 20) / 500,
  lng: -9.1 - (i % 17) / 500,
  by: i % 2 ? "claude" : "Anna",
  about: text(70, i),
  notes: `${v}: ${text(12, i + v)}`,
  img: photo(i),
  imgs: [photo(i), photo(i + PLACES)],
  for: ["Anna", ...(i % 3 ? [] : ["Ben"])],
  ...(i % 12 ? {} : { guests: ["Ben"] }),
  tr: Object.fromEntries(["ru", "sk", "uk"].map((l) => [l, { about: text(70, i + l.length).replaceAll("a", "я") }])),
});
const rows = [
  ["trip", "config", { title: "Cloud check trip", city: "Lisbon", start: "2027-04-10", end: "2027-04-15" }],
  ["trip", "brief", { text: text(300, 1) }],
  ...["ru", "sk", "uk", "de"].map((l) => [
    "i18n",
    l,
    { name: l, strings: Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`Text ${i}`, text(4, i)])) },
  ]),
  ...Array.from({ length: PLACES }, (_, i) => ["places", `place-${i}`, place(i)]),
];
const docs = rows.map(([col, id, data], i) => ({
  col,
  id,
  data: JSON.stringify(data),
  version: Math.ceil(HISTORY / PLACES),
  updated_at: T0 + i,
  deleted: 0,
  seq: i + 1,
}));
const activity = Array.from({ length: HISTORY }, (_, n) => {
  const i = n % PLACES;
  const v = Math.floor(n / PLACES) + 1;
  return {
    id: n + 1,
    at: T0 + n,
    who: n % 2 ? "Claude" : "Anna",
    action: v === 1 ? "create" : "update",
    col: "places",
    doc_id: `place-${i}`,
    name: `Invented place ${i}`,
    changes: JSON.stringify(v === 1 ? {} : { notes: [`${v - 1}`, `${v}`] }),
    data: JSON.stringify(place(i, v)),
    version: v,
  };
});
const person = (id, name, role) => ({
  id,
  name,
  role,
  token_hash: `invented-${id}`,
  max_devices: 2,
  lang: "en",
  created_at: 1,
  revoked_at: null,
});
const people = [
  person("anna", "Anna", "owner"),
  person("ben", "Ben", "editor"),
  person("cleo", "Cleo", "editor"),
  person("dan", "Dan", "editor"),
  person("bot", "Claude", "claude"),
];
for (const [k, v] of Object.entries({ docs, activity, blobs, people }))
  writeFileSync(path(dir, `${k}.json`), JSON.stringify(v));
console.log(
  `${docs.length} documents, ${activity.length} history rows, ${blobs.length} photo files, ${(blobs.reduce((s, b) => s + b.n, 0) / 1e6).toFixed(1)} MB; largest ${Math.max(...blobs.map((b) => b.n))}`,
);
