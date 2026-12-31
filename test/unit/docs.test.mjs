// The tables in the docs that repeat what is in the code. Compared, in both directions: the fields of a place with their
// types; the names of the settings; the limits, with their values; the database tables and the keys in meta; the routes, and
// what the host's routes need; the error codes; the names of the tools; the variables of the Worker.
// In all guides: every link, also to a heading; every picture, with its alt text; and every name of a button in the guides
// for people.
// Not compared: the values a setting may have, who may call a route of a trip, what a tool needs, and any explaining text.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import "./workers-stub.mjs"; // first: the Worker's files import "cloudflare:workers"
import { CODE, ERRORS, LIMITS, PLACE_FIELDS, PLACE_TR_FIELDS, REMOVED_FIELDS } from "../../lib/schema.ts";
import { CONFIG_KEYS } from "../../lib/shared.ts";
import { textsOf } from "../../scripts/build/i18n-keys.ts";

const {
  TRIP_ROUTES,
  REGISTRY_MIGRATIONS,
  TRIP_MIGRATIONS,
  HOST_ROUTES,
  TOOLS,
  SITE_TOOLS,
  MAX_ASSISTANTS,
  RATES,
  TRASH_DAYS,
  MAX_PASSKEYS,
  HOST_VISIT_MS,
} = await (async () => ({
  TRIP_ROUTES: (await import("../../worker/trip/object.ts")).ROUTES,
  REGISTRY_MIGRATIONS: (await import("../../worker/registry.ts")).MIGRATIONS,
  TRIP_MIGRATIONS: (await import("../../worker/trip/migrations.ts")).MIGRATIONS,
  HOST_ROUTES: (await import("../../worker/host/handle.ts")).ROUTES,
  TOOLS: (await import("../../worker/mcp/server.ts")).TOOLS,
  SITE_TOOLS: (await import("../../worker/mcp/tools/create.ts")).creating,
  MAX_ASSISTANTS: (await import("../../worker/host/assistants.ts")).MAX_ASSISTANTS,
  RATES: (await import("../../worker/trip/object.ts")).RATES,
  TRASH_DAYS: (await import("../../worker/trip/object.ts")).TRASH_DAYS,
  MAX_PASSKEYS: (await import("../../worker/passkeys.ts")).MAX_PASSKEYS,
  HOST_VISIT_MS: (await import("../../worker/trip/sessions.ts")).HOST_VISIT_MS,
}))();

const doc = (name) => readFileSync(new URL(`../../docs/${name}.md`, import.meta.url), "utf8");
/** The text under a heading, up to the next one of the same or a higher level. */
function section(name, title) {
  const lines = doc(name).split("\n");
  const from = lines.findIndex((l) => l.replace(/^#+ /, "") === title && l.startsWith("#"));
  assert.ok(from >= 0, `docs/${name}.md has no heading "${title}"`);
  const level = lines[from].indexOf(" ");
  const to = lines.findIndex((l, i) => i > from && /^#+ /.test(l) && l.indexOf(" ") <= level);
  return lines.slice(from + 1, to < 0 ? undefined : to).join("\n");
}
/** The rows of the tables in a text, as lists of cells, without headings. ("\|" is a | inside a cell.) */
const rows = (text) =>
  text
    .split("\n")
    .filter((l, i, all) => l.startsWith("| ") && !/^\|[-|]+$/.test(all[i + 1] || ""))
    .map((l) =>
      l
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((c) => c.trim().replaceAll("\\|", "|")),
    );
/** The names in `code marks` in a cell. */
const names = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const same = (documented, real, where) => assert.deepEqual([...documented].sort(), [...real].sort(), where);
const n = (x) => x.toLocaleString("en-US");
const code = (file) => readFileSync(new URL(`../../worker/${file}`, import.meta.url), "utf8");
/** A constant that its file doesn't export: `const NAME = {…};` with plain values. */
function constant(file, name) {
  const text = new RegExp(`\\bconst ${name} = (\\{[^;]*\\});`).exec(code(file))?.[1];
  assert.ok(text, `worker/${file} has no constant ${name}`);
  return new Function(`return ${text}`)();
}

/** What the table of place fields says about a rule. */
function holds(rule) {
  const range = rule.min === undefined ? "" : `, ${n(rule.min)} to ${n(rule.max)}`;
  switch (rule.type) {
    case "string":
      return rule.pattern ? "a person's id" : `text, ${n(rule.max)}`;
    case "boolean":
      return "true or false";
    case "number":
      return `number${range}`;
    case "integer":
      return `whole number${range}`;
    case "enum":
      return rule.values.map((v) => `\`${v}\``).join(", ");
    case "lang":
      return "language code";
    case "asset":
      return "`asset:<photo id>`";
    case "list":
      return `list, up to ${rule.max}: ${holds(rule.of)}`;
    case "sources":
    case "links":
      return `list, up to ${rule.max}: `;
    case "credits":
      return `up to ${rule.max}: `;
    default:
      return rule.type; // date, time, open, extra, tr
  }
}

test("CONTRACTS: every field of a place, with its type and limit", () => {
  const table = rows(section("CONTRACTS", "Fields of a place"));
  const wrong = [];
  same(
    table.flatMap((r) => names(r[0])),
    Object.keys(PLACE_FIELDS),
  );
  for (const [field, text, meaning] of table)
    for (const f of names(field)) {
      if (!text.startsWith(holds(PLACE_FIELDS[f])))
        wrong.push(`${f}: "${text}", but the code says "${holds(PLACE_FIELDS[f])}"`);
      if (/\*\*Translated\.\*\*/.test(meaning) !== PLACE_TR_FIELDS.includes(f)) wrong.push(`${f}: translated or not?`);
    }
  assert.deepEqual(wrong, []);
  for (const f of REMOVED_FIELDS) assert.ok(names(section("CONTRACTS", "Read but no longer written")).includes(f), f);
});

test("CONTRACTS: every setting", () => {
  same(
    rows(section("CONTRACTS", "Settings")).flatMap((r) => names(r[0])),
    CONFIG_KEYS,
  );
});

test("CONTRACTS: the limits, with their values", () => {
  const table = rows(section("CONTRACTS", "Limits"));
  const value = (name) => table.find((r) => names(r[0])[0] === name)?.[1] || "(missing)";
  same(
    table.flatMap((r) => names(r[0])).filter((k) => k.startsWith("LIMITS.")),
    Object.keys(LIMITS).map((k) => `LIMITS.${k}`),
  );
  const HOURS = constant("routes/meet.ts", "HOURS");
  const GROUP_USES = constant("trip/invites.ts", "GROUP_USES");
  const NEW_TRIPS = constant("mcp/tools/create.ts", "NEW_TRIPS");
  const TRIES = constant("host/sign-in.ts", "TRIES");
  const minutes = (ms) => `${ms / 60_000} minutes`;
  const range = (l) => `${l.min} to ${l.max}, normally ${l.default}`;
  const want = {
    "LIMITS.tripBytes": `${LIMITS.tripBytes / 1024 / 1024} MB`,
    "LIMITS.versions": LIMITS.versions.join(", then "),
    "LIMITS.docChars": `${n(LIMITS.docChars)} characters`,
    "LIMITS.requestBytes": `${n(LIMITS.requestBytes)} bytes`,
    "LIMITS.photoBytes": `${n(LIMITS.photoBytes)} bytes`,
    "LIMITS.thumbBytes": `${n(LIMITS.thumbBytes)} bytes`,
    "LIMITS.opDays": `${LIMITS.opDays} days`,
    "LIMITS.devices": range(LIMITS.devices),
    "LIMITS.inviteDays": range(LIMITS.inviteDays),
    "LIMITS.challengeMs": minutes(LIMITS.challengeMs),
    "LIMITS.freshMs": minutes(LIMITS.freshMs),
    "LIMITS.importMs": minutes(LIMITS.importMs),
    "LIMITS.idleDays": `${LIMITS.idleDays} days`,
    "LIMITS.comment": `${n(LIMITS.comment)} characters`,
    "LIMITS.note": `${LIMITS.note} characters`,
    "LIMITS.number": n(LIMITS.number),
    CODE: `${CODE.length} characters, ${minutes(CODE.ttlMs)}`,
    HOST_VISIT_MS: `${HOST_VISIT_MS / 3_600_000} hours`,
    MAX_PASSKEYS: String(MAX_PASSKEYS),
    TRASH_DAYS: `${TRASH_DAYS} days`,
    HOURS: range(HOURS),
    GROUP_USES: range(GROUP_USES),
    NEW_TRIPS: `${NEW_TRIPS.max} a day`,
    MAX_ASSISTANTS: String(MAX_ASSISTANTS),
    ...Object.fromEntries(Object.entries(TRIES).map(([k, t]) => [`TRIES.${k}`, `${t.max} in ${t.minutes} minutes`])),
    ...Object.fromEntries(
      Object.entries(RATES).map(([k, r]) => [`RATES.${k}`, `${n(r.minute)} a minute, ${n(r.day)} a day`]),
    ),
  };
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, value(k)])), want);
  same(
    table.map((r) => names(r[0])[0]),
    Object.keys(want),
    "a line for a limit that is gone, or that this test doesn't know",
  );
});

/** The SQL of all migrations, in order. */
const statements = (list) => list.flatMap((m) => (Array.isArray(m) ? m : m.sql));
test("CONTRACTS: every table of the databases, with its columns", () => {
  for (const [title, sql] of [
    ["A trip", statements(TRIP_MIGRATIONS)],
    ["The Registry", statements(REGISTRY_MIGRATIONS)],
  ]) {
    const table = rows(section("CONTRACTS", title));
    const all = {};
    for (const s of sql) {
      const m = /^CREATE TABLE IF NOT EXISTS (\w+) \((.*)\)$/.exec(s);
      if (m)
        all[m[1]] = m[2]
          .split(/, (?![^(]*\))/)
          .map((c) => c.split(" ")[0])
          .filter((c) => /^[a-z]/.test(c));
      const added = /^ALTER TABLE (\w+) ADD COLUMN (\w+)/.exec(s);
      if (added) all[added[1]].push(added[2]);
    }
    same(
      table.flatMap((r) => names(r[0])),
      Object.keys(all),
      title,
    );
    for (const [name, columns] of table)
      if (!columns.startsWith("as in a trip"))
        assert.deepEqual(names(columns), all[names(name)[0]], `${title}: ${name}`);
  }
});

test("CONTRACTS: every single value in a trip's meta", () => {
  const all = readdirSync(new URL("../../worker/", import.meta.url), { recursive: true })
    .filter((f) => f.endsWith(".ts") && f !== "registry.ts" && !f.startsWith("host")) // those are the Registry's
    .map(code)
    .join("\n");
  // The key is a text, or a constant that holds one ("was:", "used:" and "rate:" are the start of many keys).
  const uses = [...all.matchAll(/\b(?:setMeta|getMeta|getJson)\(\s*[\w.]+,\s*(?:"(\w+)"|(?:`\$\{)?([A-Z_]+)\b)/g)];
  const used = new Set(
    uses.map(([, text, name]) => text ?? new RegExp(`\\bconst ${name} = "([^"]+)"`).exec(all)?.[1] ?? name),
  );
  same(
    rows(section("CONTRACTS", "Meta: single values of a trip"))
      .flatMap((r) => names(r[0]))
      .map((k) => k.replace(/^(was|used|rate):.*/, "$1:")),
    used,
  );
});

test("API: every route, no other, and every error code", () => {
  const listed = (title) =>
    rows(section("API", title))
      .flatMap((r) => names(r[0]))
      .filter((x) => /^(GET|PUT|POST|PATCH|DELETE) /.test(x))
      .map((x) => x.split("?")[0]);
  // The Worker's front door has no list of routes, so this one is kept by hand. A new address in it changes the names compared there.
  same(
    new Set([...code("index.ts").matchAll(/\b(?:top|second|path) === "([^"]+)"/g)].map((m) => m[1])),
    ["mcp", "join", "t", "/api/me/trips", "api", "at", "/setup"],
    "worker/index.ts: add a new address to docs/API.md and to this test",
  );
  const real = (routes) => routes.map((r) => `${r.method} ${r.parts.join("/")}`);
  same(new Set(listed("Routes of a trip")), new Set(real(TRIP_ROUTES)), "Routes of a trip");
  same(
    new Set(listed("Routes of the site").map((x) => x.replace(" /", " "))),
    new Set([
      ...real(HOST_ROUTES),
      ...[
        "GET setup",
        "GET api/me/trips",
        "GET api/at/:slug",
        "GET t/:id/",
        "GET t/:id/manifest.webmanifest",
        "GET join/:token",
        "POST join/:token",
        "POST mcp",
      ],
    ]),
    "Routes of the site",
  );
  const errors = Object.fromEntries(rows(section("API", "Errors")).map((r) => [names(r[1])[0], Number(r[0])]));
  assert.deepEqual(errors, { ...ERRORS, unavailable: 503 });
});

test("API: what the host's routes need", () => {
  const says = [
    ["anyone", "the setup secret"],
    ["any host session", "after the setup secret, or fresh"],
    ["host"],
    ["host, fresh"],
  ];
  const table = rows(section("API", "Routes of the site"));
  const wrong = [];
  for (const { method, parts, handler } of HOST_ROUTES) {
    const route = `${method} /${parts.join("/")}`;
    const who = table.find((r) => names(r[0])[0] === route)?.[1];
    if (!says[handler.need].includes(who))
      wrong.push(`${route}: "${who}", but the code needs "${says[handler.need].join('" or "')}"`);
  }
  assert.deepEqual(wrong, []);
});

test("CONNECTOR: every tool", () => {
  same(
    rows(section("CONNECTOR", "The connector of the site")).map((r) => names(r[0])[0]),
    Object.keys(SITE_TOOLS),
  );
  const table = rows(section("CONNECTOR", "Tools of a trip"));
  same(
    table.map((r) => names(r[0])[0]),
    Object.keys(TOOLS),
  );
});

test("OPERATIONS: every variable of the Worker", () => {
  const env =
    /export type Env = \{([^}]*)\};/.exec(
      readFileSync(new URL("../../worker/index.ts", import.meta.url), "utf8"),
    )?.[1] || "";
  const vars = [...env.matchAll(/\b([A-Z_]+)\??: string/g)].map((m) => m[1]);
  assert.ok(vars.includes("SETUP_SECRET"), "the Env type in worker/index.ts names the variables");
  same(
    rows(section("OPERATIONS", "Settings of the Worker")).flatMap((r) => names(r[0])),
    vars,
  );
});

const root = new URL("../../", import.meta.url);
const guides = ["", "docs/", "translations/"].flatMap((dir) =>
  readdirSync(new URL(dir, root))
    .filter((f) => f.endsWith(".md") && f !== "THIRD-PARTY-NOTICES.md")
    .map((f) => dir + f),
);
const guide = (path) => readFileSync(new URL(path, root), "utf8");
/** A guide without its blocks of code. */
const prose = (path) => guide(path).replace(/^ *```[\s\S]*?^ *```$/gm, "");

/** The ids GitHub gives to the headings of a guide. */
function headingsOf(path) {
  const seen = new Map();
  return new Set(
    [...prose(path).matchAll(/^#{1,6} (.+)$/gm)].map(([, title]) => {
      const id = title
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_ -]/gu, "")
        .replaceAll(" ", "-");
      const before = seen.get(id) || 0;
      seen.set(id, before + 1);
      return before ? `${id}-${before}` : id;
    }),
  );
}

test("every link and picture in the guides that points into the project leads to a file, and to a heading that is there", () => {
  const broken = [];
  for (const g of guides)
    for (const [, a, b] of prose(g).matchAll(/\]\(([^)\s]+)\)|(?:src|href|srcset)="([^"]+)"/g)) {
      const [to, id] = (a || b).split("#");
      if (/^[a-z]+:/.test(to)) continue;
      const file = to ? new URL(to, new URL(g, root)) : new URL(g, root);
      if (!existsSync(file)) broken.push(`${g}: ${to}`);
      else if (id && file.href.endsWith(".md") && !headingsOf(file.href.slice(root.href.length)).has(id))
        broken.push(`${g}: ${to}#${id}`);
    }
  assert.ok(guides.includes("README.md") && guides.includes("docs/GUIDE.md"));
  assert.deepEqual(broken, []);
});

test("every picture says what it shows, and one that moves has a still one for people who asked for less motion", () => {
  const wrong = [];
  for (const g of guides) {
    const text = prose(g);
    for (const [img] of text.matchAll(/<img\b[^>]*>/g))
      if (!/\balt="[^"]{15,}"/.test(img)) wrong.push(`${g}: no alt text: ${img.slice(0, 80)}`);
    for (const [, name] of text.matchAll(/<img\b[^>]*src="[^"]*shots\/([\w-]+)\.webp"/g)) {
      const still = `shots/${name}-still.webp`;
      if (existsSync(new URL(`docs/${still}`, root)) && !new RegExp(`reduce\\)" srcset="(docs/)?${still}"`).test(text))
        wrong.push(`${g}: ${name} without its still picture`);
    }
  }
  assert.deepEqual(wrong, []);
});

/* In the guides for people, bold text is the name of a button, a heading or a choice in the app, unless it ends with a
   mark like . or : (then it starts or stresses a sentence). Names in other programs are in italics. */
const FOR_PEOPLE = ["README.md", "docs/GUIDE.md", "docs/NEW-TRIP.md", "docs/OPERATIONS.md", "docs/SECURITY.md"];
/** Names that are not among the app's texts: signs, and what only WhatsApp and the phone's own app are called. */
const SIGNS = ["⋯", "+", "WhatsApp", "SMS"];

test("every button that the guides for people name is in the app", () => {
  const app = new Set([...textsOf(fileURLToPath(root)).flatMap((text) => text.split("|")), ...SIGNS]);
  // /setup is English only, and its texts stand in the page and its program
  const setup = guide("worker/host/page.ts") + guide("static/setup.js");
  const isThere = (name) => app.has(name) || setup.includes(`>${name}<`) || setup.includes(`"${name}"`);
  const gone = [];
  let found = 0;
  for (const g of FOR_PEOPLE)
    for (const [, bold] of prose(g).matchAll(/\*\*([^*]+)\*\*/g)) {
      const text = bold.replace(/\s+/g, " ");
      if (/[.:!?,]$/.test(text)) continue;
      for (const name of text.split(" → ")) {
        found++;
        if (!isThere(name)) gone.push(`${g}: ${name}`);
      }
    }
  assert.ok(found > 100, `only ${found} names were found`);
  assert.deepEqual(gone, []);
});
