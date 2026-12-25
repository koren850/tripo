// What Claude does with a trip in the recordings, done by the script that anyone can use for it (scripts/mcp.mjs).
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

/** Send them to a trip. address: what "Make its address" gave, which is a key. */
export async function sendAsAssistant(site, address) {
  const folder = mkdtempSync(join(tmpdir(), "tripopotamus-shots-"));
  try {
    const key = join(folder, "key");
    const jobs = join(folder, "jobs.json");
    writeFileSync(key, address, { mode: 0o600 });
    writeFileSync(jobs, JSON.stringify([{ tool: "upsert_places", args: { places: FOUND } }]));
    await promisify(execFile)(process.execPath, [join(ROOT, "scripts/mcp.mjs"), site.url, key, "--batch", jobs]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
