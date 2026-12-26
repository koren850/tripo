// What Claude does in the pictures, done by the script that anyone can use for it (scripts/mcp.mjs): it adds places to a trip,
// or makes a whole one.
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { ROOT } from "../demo/site.mjs";

/** What an assistant could have found for the group. Made up, like the rest of the trip. */
const FOUND = [
  {
    name: "Café da Sesta",
    cat: "sweets",
    sub: "coffee",
    lat: 38.7131,
    lng: -9.1331,
    short: "Good coffee, late breakfast, no hurry",
    about: "A corner room with a long bench. Opens at eight, and nobody looks at the clock.",
    must: true,
  },
  {
    name: "Horta da Avenida",
    cat: "food",
    sub: "veggie",
    lat: 38.7154,
    lng: -9.1388,
    short: "Vegetarian lunch in a garden",
    about: "Three dishes a day, all of them without meat. Noor can eat everything.",
  },
  {
    name: "Miradouro da Última Luz",
    cat: "sight",
    sub: "views",
    lat: 38.7178,
    lng: -9.1296,
    short: "The sun goes down behind the bridge",
    about: "A small wall to sit on. Free, and quiet on weekdays.",
  },
];

/** The sentence in the guide says "10 to 15 April": the next ones. */
const april = () => {
  const now = new Date();
  const year = now.getUTCFullYear() + (now.getUTCMonth() >= 3 ? 1 : 0);
  return (day) => `${year}-04-${day}`;
};

/** A trip as Claude makes one from a sentence: "Lisbon for four friends, 10 to 15 April. We like good food and viewpoints."
 *  @returns {{trip: Record<string, unknown>, places: Record<string, unknown>[]}} */
function wholeTrip() {
  const on = april();
  const lisbon = { lat: 38.7139, lng: -9.1394 };
  const friends = ["Ben", "Carla", "Noor"];
  const place = (name, cat, sub, lat, lng, day, time, short) => ({
    ...{ name, cat, sub, lat, lng, short },
    ...{ day: on(day), time, about: `${short}.` },
  });
  return {
    trip: {
      name: "Lisbon in April",
      destinations: ["Lisbon, Portugal"],
      center: lisbon, // the trip can be made even when the place search doesn't answer
      start: on(10),
      end: on(15),
      tz: "Europe/Lisbon",
      owner: "Anna",
      travellers: friends,
    },
    places: [
      {
        ...{ name: "Casa das Andorinhas", cat: "stay", stayType: "apartment", lat: 38.7126, lng: -9.1391 },
        ...{ short: "Four beds and a balcony", guests: ["Anna", ...friends] },
      },
      place("Café da Sesta", "sweets", "coffee", 38.7131, -9.1331, 10, "10:00", "Good coffee and a late breakfast"),
      place("Mercado da Laranja", "food", "local", 38.7098, -9.1442, 10, "13:00", "Lunch between the fruit stalls"),
      place("Miradouro da Última Luz", "sight", "views", 38.7178, -9.1296, 10, "19:30", "The sun goes down here"),
      place("Museu dos Botões", "sight", "museums", 38.7159, -9.1466, 11, "11:00", "Four thousand buttons, one guide"),
      place("Horta da Avenida", "food", "veggie", 38.7154, -9.1388, 11, "13:30", "Vegetarian lunch in a garden"),
      place("Terraço da Maré", "drinks", "views", 38.7088, -9.1351, 12, "18:30", "A drink above the river"),
      place("Forno da Tia Alda", "sweets", "bakery", 38.7117, -9.1301, 13, "09:30", "Rolls with too much cinnamon"),
      place("Escadas do Limoeiro", "sight", "towns", 38.7143, -9.1318, 14, "16:00", "Up the hill, slowly"),
    ],
  };
}

/** Run scripts/mcp.mjs with an assistant's address, and give what it printed. */
async function ask(site, address, ...args) {
  const folder = mkdtempSync(join(tmpdir(), "tripopotamus-shots-"));
  try {
    const key = join(folder, "key");
    writeFileSync(key, address, { mode: 0o600 });
    const script = join(ROOT, "scripts/mcp.mjs");
    return (await promisify(execFile)(process.execPath, [script, site.url, key, ...args])).stdout;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Send what was found to a trip. address: what "Make its address" gave, which is a key. */
export const sendAsAssistant = (site, address) =>
  ask(site, address, "upsert_places", JSON.stringify({ places: FOUND }));

/** Make a whole trip. address: what "Connect Claude" on the Admin page gave, a key too. Returns the link for its owner. */
export async function makeWholeTrip(site, address) {
  const { trip, places } = wholeTrip();
  const made = JSON.parse(await ask(site, address, "create_trip", JSON.stringify(trip)));
  await ask(site, address, "upsert_places", JSON.stringify({ trip: made.trip, places }));
  return made.ownerLink;
}
