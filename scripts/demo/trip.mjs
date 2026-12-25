// The invented trip of `npm run demo` and of the pictures in the README: five friends in Lisbon, on day 2 of 6. The people,
// the places, their names and what is said about them are made up; only the city and its streets are real.
import { createHash } from "node:crypto";
import sharp from "sharp";
import { addTexts, zipTo } from "../../lib/archive.js";
import { scene } from "./pictures.mjs";

/** [id, name, role] */
export const PEOPLE = [
  ["anna", "Anna", "owner"],
  ["ben", "Ben", "editor"],
  ["mia", "Mia", "member"],
  ["noor", "Noor", "member"],
  ["leo", "Leo", "viewer"],
];
const DAY = 86_400_000;
/** The date (YYYY-MM-DD) n days after `now` (ms). */
export const day = (now, n) => new Date(now + n * DAY).toISOString().slice(0, 10);

/** The trip's settings. now: the time (ms) that is day 2 of the trip. */
export const config = (now) => ({
  title: "Lisbon with friends",
  city: "Lisbon",
  start: day(now, -1),
  end: day(now, 4),
  tz: "Europe/Lisbon",
  center: { lat: 38.7125, lng: -9.14 },
  bounds: [
    [38.6, -9.5],
    [38.82, -9.05],
  ],
  offline: {
    bounds: [
      [38.685, -9.225],
      [38.745, -9.115],
    ],
  },
  preset: "city",
  color: "#0c6b74",
  ideas: [
    ["🥐", "tart"],
    ["🌅", "sunset"],
    ["🎶", "music"],
    ["🎨", "tiles"],
  ],
});
const BRIEF = `**Five friends, six days.** Everything in this trip is made up: change whatever you like.

## To do
- Book the boat for the last evening
- Bring good shoes: it is all hills

## Arriving
- Anna, Ben and Noor land in the morning; Mia and Leo in the evening

## Our taste
- Small places over famous ones, viewpoints at sunset, one lazy afternoon by the river`;

/** [id, picture, latitude, longitude, the rest]. In the rest, days count from today: plan [day, time], nights [first, last]. */
const PLACES = [
  [
    "blue-door-flat",
    "room",
    38.7122,
    -9.1303,
    {
      name: "The blue door flat",
      cat: "stay",
      stayType: "apartment",
      guests: ["anna", "ben", "noor"],
      address: "Beco Exemplo 4",
      about: "Third floor, no lift, the best balcony of the trip.",
      tips: "The key sticks: pull the door towards you.",
    },
  ],
  [
    "attic-room",
    "room",
    38.7171,
    -9.1478,
    {
      name: "The attic room",
      cat: "stay",
      stayType: "airbnb",
      guests: ["mia", "leo"],
      address: "Travessa Exemplo 11",
      about: "Two beds under the roof, close to the garden.",
    },
  ],
  [
    "gato-azul",
    "fish",
    38.7131,
    -9.1288,
    {
      name: "Tasca do Gato Azul",
      cat: "food",
      sub: "local",
      short: "Grilled fish, eight tables",
      must: true,
      book: true,
      bookHow: "Call the day before, after 16:00",
      about: "Grilled fish, house wine and a blue cat that owns the best chair.",
      tips: "Ask for the fish of the day; the menu is only for show.",
      hours: "Tue–Sun 12:00–15:00, 19:00–23:00",
      open: closedOnMonday([
        ["12:00", "15:00"],
        ["19:00", "23:00"],
      ]),
      veg: "limited",
      tags: ["fish", "indoor"],
      want: ["anna", "ben", "noor", "mia"],
    },
  ],
  [
    "sopa-da-avo",
    "bowl",
    38.7156,
    -9.1352,
    {
      name: "Sopa da Avó Lurdes",
      cat: "food",
      sub: "quick",
      short: "Soup, bread, change from a tenner",
      about: "Three soups a day, chalked on the door. When they are gone, they are gone.",
      hours: "Mon–Fri 11:30–15:00",
      veg: "great",
      vegDish: "Chickpea and spinach soup",
      tags: ["indoor"],
      want: ["noor"],
    },
  ],
  [
    "mesa-verde",
    "bowl",
    38.7182,
    -9.1465,
    {
      name: "Mesa Verde",
      cat: "food",
      sub: "veggie",
      short: "All vegetables, no speeches",
      about: "A long shared table and plates that change with the market.",
      hours: "Wed–Mon 12:30–22:30",
      veg: "great",
      vegDish: "Everything",
      tags: ["indoor"],
      want: ["mia", "noor"],
    },
  ],
  [
    "cais-grill",
    "fish",
    38.7063,
    -9.1482,
    {
      name: "Grelha do Cais",
      cat: "food",
      sub: "meat",
      short: "Smoke and river air",
      about: "Charcoal grill by the tracks. Loud, quick and good.",
      hours: "Daily 12:00–24:00",
      veg: "no",
      tags: ["outdoor"],
    },
  ],
  [
    "brunch-telhado",
    "tart",
    38.7139,
    -9.1443,
    {
      name: "Telhado Brunch",
      cat: "food",
      sub: "brunch",
      short: "Eggs with a roof view",
      about: "Late breakfast between the chimneys.",
      hours: "Daily 9:00–16:00",
      crowd: "busy",
      crowdTimes: "11:00–13:00 at weekends",
      veg: "ok",
      tags: ["outdoor"],
      want: ["leo", "mia"],
    },
  ],
  [
    "canela",
    "tart",
    38.7109,
    -9.1396,
    {
      name: "Nuvem de Canela",
      cat: "sweets",
      sub: "cakes",
      short: "Custard tarts, still warm",
      must: true,
      about: "Tarts come out every twenty minutes. The queue moves faster than it looks.",
      tips: "Two each. Nobody has ever stopped at one.",
      hours: "Daily 8:00–20:00",
      tags: ["pastry", "indoor"],
      want: ["anna", "ben", "mia", "noor", "leo"],
      more: ["cafe", "tiles"],
    },
  ],
  [
    "cafe-relogio",
    "cafe",
    38.7112,
    -9.1431,
    {
      name: "Café do Relógio Parado",
      cat: "sweets",
      sub: "grand",
      short: "Mirrors, marble, a stopped clock",
      about: "The clock has said ten past four for longer than anyone remembers.",
      hours: "Daily 8:30–22:00",
      tags: ["indoor"],
      done: true,
      plan: [0, "08:30"],
    },
  ],
  [
    "grao-lento",
    "cafe",
    38.7223,
    -9.1402,
    {
      name: "Grão Lento",
      cat: "sweets",
      sub: "coffee",
      short: "Slow coffee, quiet corner",
      about: "Beans roasted at the back, two window seats worth waiting for.",
      hours: "Mon–Sat 8:00–18:00",
      crowd: "quiet",
      tags: ["indoor"],
      want: ["ben"],
    },
  ],
  [
    "gelado-lua",
    "tart",
    38.7083,
    -9.1375,
    {
      name: "Gelados da Lua",
      cat: "sweets",
      sub: "icecream",
      short: "Fig, almond, sea salt",
      about: "Six flavours, never the same six.",
      hours: "Daily 12:00–23:00",
      tags: ["outdoor"],
      want: ["mia"],
    },
  ],
  [
    "terraco-laranja",
    "wine",
    38.7141,
    -9.1467,
    {
      name: "Terraço Laranja",
      cat: "drinks",
      sub: "views",
      short: "The sunset one",
      must: true,
      about: "Orange chairs, orange spritz, orange sky.",
      tips: "Be there forty minutes before sunset.",
      hours: "Daily 16:00–01:00",
      crowd: "packed",
      crowdTimes: "sunset",
      tags: ["outdoor", "sunset"],
      want: ["anna", "mia", "noor"],
    },
  ],
  [
    "pipa-velha",
    "wine",
    38.7112,
    -9.1333,
    {
      name: "A Pipa Velha",
      cat: "drinks",
      sub: "wine",
      short: "Barrels for tables",
      about: "Wine by the glass from small makers, cheese by the slab.",
      hours: "Tue–Sun 17:00–00:00",
      tags: ["indoor"],
      want: ["ben", "anna"],
    },
  ],
  [
    "fado-da-porta",
    "music",
    38.7119,
    -9.1277,
    {
      name: "Fado da Porta Baixa",
      cat: "drinks",
      sub: "music",
      short: "Fado in a very small room",
      book: true,
      booked: true,
      bookHow: "Booked for five",
      about: "Twenty chairs, two guitars, no microphones. Silence while they sing.",
      hours: "Thu–Sat from 21:00",
      tags: ["indoor", "music"],
      want: ["anna", "noor"],
      plan: [1, "21:00"],
    },
  ],
  [
    "tram-dorminhoco",
    "tram",
    38.715,
    -9.1262,
    {
      name: "The sleepy tram",
      cat: "activity",
      sub: "rides",
      short: "Up the hills without walking",
      about: "The slow line around the old quarters. Stand at the back for the view.",
      tips: "Before 9:00 there are seats.",
      tags: ["indoor"],
      want: ["leo", "mia", "ben"],
    },
  ],
  [
    "azulejo-atelier",
    "tiles",
    38.7186,
    -9.1312,
    {
      name: "Paint your own tile",
      cat: "activity",
      sub: "tours",
      short: "Two hours, blue fingers",
      book: true,
      bookHow: "Online, a few days ahead",
      about: "You paint, they fire it, you carry it home in a sock.",
      hours: "Daily 10:00, 14:00 and 17:00",
      tags: ["indoor"],
      want: ["noor", "mia"],
    },
  ],
  [
    "boat-evening",
    "sea",
    38.7058,
    -9.134,
    {
      name: "Evening boat on the river",
      cat: "activity",
      sub: "tours",
      short: "Last evening, all of us",
      must: true,
      book: true,
      bookHow: "Ask for the small boat",
      about: "Out under the bridge and back with the lights on.",
      tags: ["outdoor", "sunset"],
      want: ["anna", "ben", "leo"],
      plan: [4, "19:30"],
    },
  ],
  [
    "river-beach",
    "beach",
    38.7056,
    -9.1413,
    {
      name: "Praia do Rio Manso",
      cat: "activity",
      sub: "beach",
      short: "The lazy afternoon",
      about: "A strip of sand by the river, deckchairs and a hut with grilled sardines.",
      tips: "Bring a hat for Leo.",
      tags: ["outdoor", "free"],
      want: ["leo", "mia", "noor"],
      plan: [2, "10:30"],
    },
  ],
  [
    "miradouro-gatos",
    "view",
    38.7168,
    -9.1318,
    {
      name: "Miradouro dos Três Gatos",
      cat: "sight",
      sub: "views",
      short: "The whole city, one bench",
      must: true,
      about: "Roofs, river, bridge. Best in the first hour of light.",
      tags: ["outdoor", "free", "sunset"],
      want: ["ben", "anna", "leo"],
      plan: [0, "18:30"],
      more: ["streets", "sea"],
    },
  ],
  [
    "escadas-musgo",
    "streets",
    38.7146,
    -9.1311,
    {
      name: "The mossy stairs",
      cat: "sight",
      sub: "towns",
      short: "Laundry, cats, 128 steps",
      about: "The nicest way up. Down is easier.",
      tags: ["outdoor", "free"],
      done: true,
    },
  ],
  [
    "torre-do-vento",
    "view",
    38.708,
    -9.1303,
    {
      name: "Torre do Vento",
      cat: "sight",
      sub: "landmarks",
      short: "White tower at the water",
      about: "Go for the walk along the river as much as for the tower.",
      hours: "Tue–Sun 10:00–17:30",
      crowd: "busy",
      tags: ["outdoor"],
      want: ["leo"],
    },
  ],
  [
    "casa-dos-mapas",
    "museum",
    38.7146,
    -9.1512,
    {
      name: "Casa dos Mapas",
      cat: "museum",
      sub: "museums",
      short: "Old maps, wrong in good ways",
      about: "Sea monsters, missing islands and one river drawn uphill.",
      hours: "Tue–Sun 10:00–18:00",
      tags: ["indoor"],
      want: ["ben", "noor"],
    },
  ],
  [
    "museu-das-colheres",
    "museum",
    38.7206,
    -9.152,
    {
      name: "Museum of Spoons",
      cat: "museum",
      sub: "fun",
      short: "Exactly what it says",
      about: "Four thousand spoons and a guide who loves each one.",
      hours: "Wed–Sun 11:00–17:00",
      tags: ["indoor"],
      want: ["leo"],
    },
  ],
  [
    "galeria-sal",
    "tiles",
    38.7072,
    -9.156,
    {
      name: "Galeria Sal",
      cat: "museum",
      sub: "galleries",
      short: "New art in a salt store",
      about: "Three rooms, one artist at a time.",
      hours: "Tue–Sat 14:00–19:00",
      tags: ["indoor", "free"],
    },
  ],
  [
    "jardim-baloico",
    "garden",
    38.7163,
    -9.1494,
    {
      name: "Garden with the swing",
      cat: "hidden",
      sub: "gardens",
      short: "Shade, kiosk, one swing",
      about: "Behind the green gate. The kiosk makes good lemonade.",
      tags: ["outdoor", "free"],
      want: ["mia", "anna"],
    },
  ],
  [
    "patio-limoeiro",
    "streets",
    38.7127,
    -9.1346,
    {
      name: "Lemon tree courtyard",
      cat: "hidden",
      sub: "places",
      short: "Through the third arch",
      about: "Looks private, isn't. Say good morning.",
      tags: ["outdoor", "free"],
      want: ["noor"],
    },
  ],
  [
    "mercado-manha",
    "market",
    38.7069,
    -9.1459,
    {
      name: "Mercado da Manhã",
      cat: "market",
      sub: "food",
      short: "Peaches, cheese, gossip",
      about: "Come hungry and before ten.",
      hours: "Mon–Sat 7:00–14:00",
      tags: ["indoor"],
      want: ["anna", "ben"],
      plan: [0, "09:30"],
    },
  ],
  [
    "feira-tralha",
    "market",
    38.716,
    -9.1246,
    {
      name: "Feira da Tralha",
      cat: "market",
      sub: "flea",
      short: "Two lanes of treasure",
      about: "Tiles, records, lamps without plugs.",
      hours: "Tue and Sat 9:00–16:00",
      tags: ["outdoor", "free"],
      want: ["mia", "noor"],
    },
  ],
  [
    "livraria-escada",
    "books",
    38.7101,
    -9.1445,
    {
      name: "Livraria da Escada",
      cat: "shopping",
      sub: "books",
      short: "Books up to the ceiling",
      about: "A ladder, a cat and a shelf of maps.",
      hours: "Mon–Sat 10:00–20:00",
      tags: ["indoor"],
      want: ["ben"],
    },
  ],
  [
    "loja-da-la",
    "market",
    38.71,
    -9.1362,
    {
      name: "Loja da Lã",
      cat: "shopping",
      sub: "souvenirs",
      short: "Blankets worth the suitcase",
      about: "Wool from the mountains, colours from the sixties.",
      hours: "Mon–Sat 10:00–19:00",
      tags: ["indoor"],
    },
  ],
];
/** The same hours on every day but Monday. */
function closedOnMonday(hours) {
  return {
    mon: [],
    tue: hours,
    wed: hours,
    thu: hours,
    fri: hours,
    sat: hours,
    sun: hours,
  };
}

const LISBON = { people: PEOPLE, config, brief: BRIEF, places: PLACES };
/** A trip as an exported zip file (docs/CONTRACTS.md), as of now. Another invented one is in hike.mjs. */
export async function demoArchive(now = Date.now(), trip = LISBON) {
  const parts = [];
  const zip = zipTo((c) => parts.push(new Blob([c])));
  const media = [];
  const photo = async (kind, i) => {
    const id = createHash("sha256").update(`${kind} ${i}`).digest("hex").slice(0, 32);
    const svg = Buffer.from(scene(kind, i));
    for (const [key, width] of [
      [id, 1200],
      [`${id}-s`, 256],
    ]) {
      const bytes = new Uint8Array(await sharp(svg).resize(width).webp({ quality: 80 }).toBuffer());
      zip.add(`media/${key}`, bytes);
      media.push({
        id: key,
        type: "image/webp",
        size: bytes.length,
        created_at: now - 9 * DAY,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    }
    return `asset:${id}`;
  };
  const docs = [];
  const history = [];
  const add = (col, id, at, data) => docs.push({ col, id, version: 1, updated_at: at, data });
  add("trip", "config", now - 20 * DAY, trip.config(now));
  add("trip", "brief", now - 19 * DAY, { text: trip.brief });
  const humans = trip.people.slice(0, 3);
  for (const [i, [id, kind, lat, lng, { want = [], more = [], plan, nights, ...rest }]] of trip.places.entries()) {
    const at = now - 15 * DAY + i * 9 * 3_600_000;
    const [who_id, who] = humans[i % humans.length];
    const data = {
      ...rest,
      lat,
      lng,
      order: i + 1,
      confidence: "high",
      img: await photo(kind, i),
      ...(more.length ? { imgs: await Promise.all(more.map((k, n) => photo(k, 100 + i * 10 + n))) } : {}),
      ...(plan ? { day: day(now, plan[0]), time: plan[1] } : {}),
      ...(nights ? { from: day(now, nights[0]), to: day(now, nights[1]) } : {}),
    };
    add("places", id, at, data);
    history.push({
      id: i + 1,
      at,
      who_id,
      who,
      action: "create",
      col: "places",
      doc_id: id,
      name: data.name,
      changes: {},
      version: 1,
      data,
    });
    for (const person of want) add("marks", `${id}.${person}`, at + 3_600_000, { want: true });
  }
  const people = trip.people.map(([id, name, role]) => ({ id, name, role, lang: "en", created_at: now - 20 * DAY }));
  addTexts(zip, { trip: { docs, media }, people, history, exportedAt: now });
  zip.end();
  return new Blob(parts, { type: "application/zip" });
}
