// Which tests there are. A new file in test/ or test/api/ is one from the moment it exists: test/local.sh, test/api.sh and
// GitHub (.github/workflows/ci.yml) all take their list from here, so none can be forgotten.
//   node test/list.mjs app            the app's tests, for test/local.sh
//   node test/list.mjs api            the server's, for test/api.sh
//   node test/list.mjs shard 2/3      the second of three parts of about the same length, as api=…, app=…, webkit=… lines
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Files in test/ that are not tests, or only run by name because they measure or draw instead of checking. */
export const PARTS = ["evidence", "helpers", "host", "list", "stubs"];
export const BY_NAME = ["perf", "latency", /^shots/, "webkit"];
const not = (list, name) => !list.some((x) => (x instanceof RegExp ? x.test(name) : x === name));
const files = (dir) =>
  readdirSync(new URL(dir, import.meta.url))
    .filter((f) => f.endsWith(".mjs"))
    .map((f) => f.slice(0, -4))
    .sort();
/** The names of the app's tests. */
export const app = () => files("./").filter((n) => not(PARTS, n) && not(BY_NAME, n));
/** The names of the server's tests. */
export const api = () => files("./api/").filter((n) => n !== "helpers" && !n.endsWith("-harness"));

/** Seconds on GitHub, only to make the parts even; a test that isn't here counts as 20. */
const SECONDS = {
  "api client": 100,
  "api import": 34,
  "api isolation": 16,
  "api data": 10,
  "api mcp": 5,
  "api setup": 2,
  "webkit webkit": 50, // (with its download)
  drawer: 75,
  home: 95,
  "form-edges": 45,
  easier: 9,
  reach: 12,
  underway: 5,
  booking: 5,
  access: 25,
  screens: 45,
  walk: 45,
  sync: 45,
  slow: 27,
  requests: 22,
  people: 19,
  "two-trips": 18,
  pins: 15,
  locate: 15,
  address: 14,
  passkeys: 14,
  days: 25,
  "list-now": 30,
  edit: 11,
  pinch: 30,
  motion: 30,
  desktop: 15,
  admin: 9,
  e2e: 9,
  languages: 45,
  "stays-lang": 9,
  categories: 7,
  "offline-map": 7,
  "new-trip": 6,
  look: 45,
  "mixed-files": 35,
  start: 45,
  ratings: 6,
  templates: 5,
  meet: 4,
  "photo-blob": 4,
  "trip-config": 4,
  "action-cat": 2,
};
/** Every test once, in n parts: the longest first, each into the part that is shortest so far. */
export function shards(n) {
  const all = [...api().map((name) => ["api", name]), ...app().map((name) => ["app", name]), ["webkit", "webkit"]]
    .map(([kind, name]) => ({ kind, name, s: SECONDS[kind === "app" ? name : `${kind} ${name}`] ?? 20 }))
    .sort((a, b) => b.s - a.s || (a.name < b.name ? -1 : 1));
  const parts = Array.from({ length: n }, () => ({ s: 0, api: [], app: [], webkit: [] }));
  for (const t of all) {
    const p = parts.reduce((a, b) => (b.s < a.s ? b : a));
    p.s += t.s;
    p[t.kind].push(t.name);
  }
  return parts;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, which = ""] = process.argv.slice(2);
  const [i, n] = which.split("/").map(Number);
  if (what === "app") console.log(app().join(" "));
  else if (what === "api") console.log(api().join(" "));
  else if (what === "shard" && i >= 1 && i <= n) {
    const p = shards(n)[i - 1];
    for (const k of ["api", "app", "webkit"]) console.log(`${k}=${p[k].join(" ")}`);
  } else {
    console.error("node test/list.mjs app | api | shard 1/3");
    process.exit(1);
  }
}
