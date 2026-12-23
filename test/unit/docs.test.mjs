// The tables in the docs that repeat what is in the code: fields, settings, limits, database tables, routes, tools and
// variables. Add a route or a limit without its line in the docs, or leave a line of something that is gone, and this fails.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./workers-stub.mjs"; // first: the Worker's files import "cloudflare:workers"
import { CODE, ERRORS, LIMITS, PLACE_FIELDS, PLACE_TR_FIELDS, REGISTRY_SQL, REMOVED_FIELDS, TABLES_SQL } from "../../lib/schema.js";
import { CONFIG_KEYS } from "../../lib/shared.js";

const { TRIP_ROUTES, HOST_ROUTES, TOOLS, RATES, TRASH_DAYS, MAX_PASSKEYS } = await (async () => ({
  TRIP_ROUTES: (await import("../../worker/trip/object.js")).ROUTES, HOST_ROUTES: (await import("../../worker/routes/setup.js")).ROUTES,
  TOOLS: (await import("../../worker/mcp/server.js")).TOOLS, RATES: (await import("../../worker/trip/object.js")).RATES,
  TRASH_DAYS: (await import("../../worker/trip/object.js")).TRASH_DAYS, MAX_PASSKEYS: (await import("../../worker/passkeys.js")).MAX_PASSKEYS,
}))();

const doc = (name) => readFileSync(new URL(`../../docs/${name}.md`, import.meta.url), "utf8");
/** The text under a heading, up to the next one of the same or a higher level. */
function section(name, title) {
  const lines = doc(name).split("\n"), from = lines.findIndex((l) => l.replace(/^#+ /, "") === title && l.startsWith("#"));
  assert.ok(from >= 0, `docs/${name}.md has no heading "${title}"`);
  const level = lines[from].indexOf(" "), to = lines.findIndex((l, i) => i > from && /^#+ /.test(l) && l.indexOf(" ") <= level);
  return lines.slice(from + 1, to < 0 ? undefined : to).join("\n");
}
/** The rows of the tables in a text, as lists of cells, without headings. ("\|" is a | inside a cell.) */
const rows = (text) => text.split("\n").filter((l, i, all) => l.startsWith("| ") && !/^\|[-|]+$/.test(all[i + 1] || "")).map((l) => l.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replaceAll("\\|", "|")));
/** The names in `code marks` in a cell. */
const names = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const same = (documented, real, where) => assert.deepEqual([...documented].sort(), [...real].sort(), where);
const n = (x) => x.toLocaleString("en-US");

/** What the table of place fields says about a rule. */
function holds(rule) {
  const range = rule.min === undefined ? "" : `, ${n(rule.min)} to ${n(rule.max)}`;
  switch (rule.type) {
    case "string": return rule.pattern ? "a person's id" : `text, ${n(rule.max)}`;
    case "boolean": return "true or false";
    case "number": return `number${range}`;
    case "integer": return `whole number${range}`;
    case "enum": return rule.values.map((v) => `\`${v}\``).join(", ");
    case "lang": return "language code";
    case "asset": return "`asset:<photo id>`";
    case "list": return `list, up to ${rule.max}: ${holds(rule.of)}`;
    case "sources": case "links": return `list, up to ${rule.max}: `;
    case "credits": return `up to ${rule.max}: `;
    default: return rule.type; // date, time, open, extra, tr
  }
}

test("CONTRACTS: every field of a place, with its type and limit", () => {
  const table = rows(section("CONTRACTS", "Fields of a place")), wrong = [];
  same(table.flatMap((r) => names(r[0])), Object.keys(PLACE_FIELDS));
  for (const [field, text, meaning] of table) for (const f of names(field)) {
    if (!text.startsWith(holds(PLACE_FIELDS[f]))) wrong.push(`${f}: "${text}", but the code says "${holds(PLACE_FIELDS[f])}"`);
    if (/\*\*Translated\.\*\*/.test(meaning) !== PLACE_TR_FIELDS.includes(f)) wrong.push(`${f}: translated or not?`);
  }
  assert.deepEqual(wrong, []);
  for (const f of REMOVED_FIELDS) assert.ok(names(section("CONTRACTS", "Read but no longer written")).includes(f), f);
});

test("CONTRACTS: every setting", () => {
  same(rows(section("CONTRACTS", "Settings")).flatMap((r) => names(r[0])), CONFIG_KEYS.filter((k) => k !== "name" && k !== "tr"));
});

test("CONTRACTS: the limits, with their values", () => {
  const table = rows(section("CONTRACTS", "Limits")), value = (name) => table.find((r) => names(r[0])[0] === name)?.[1] || "(missing)";
  same(table.flatMap((r) => names(r[0])).filter((k) => k.startsWith("LIMITS.")), Object.keys(LIMITS).map((k) => `LIMITS.${k}`));
  const minutes = (ms) => `${ms / 60_000} minutes`, range = (l) => `${l.min} to ${l.max}, normally ${l.default}`;
  const want = {
    "LIMITS.tripBytes": `${LIMITS.tripBytes / 1024 / 1024} MB`, "LIMITS.versions": LIMITS.versions.join(", then "), "LIMITS.docChars": `${n(LIMITS.docChars)} characters`,
    "LIMITS.requestBytes": `${n(LIMITS.requestBytes)} bytes`, "LIMITS.photoBytes": `${n(LIMITS.photoBytes)} bytes`, "LIMITS.thumbBytes": `${n(LIMITS.thumbBytes)} bytes`,
    "LIMITS.opDays": `${LIMITS.opDays} days`, "LIMITS.devices": range(LIMITS.devices), "LIMITS.inviteDays": range(LIMITS.inviteDays), "LIMITS.challengeMs": minutes(LIMITS.challengeMs),
    "LIMITS.freshMs": minutes(LIMITS.freshMs), "LIMITS.importMs": minutes(LIMITS.importMs), "LIMITS.idleDays": `${LIMITS.idleDays} days`, "LIMITS.note": `${LIMITS.note} characters`,
    "LIMITS.number": n(LIMITS.number), CODE: `${CODE.length} characters, ${minutes(CODE.ttlMs)}`, MAX_PASSKEYS: String(MAX_PASSKEYS), TRASH_DAYS: `${TRASH_DAYS} days`,
    ...Object.fromEntries(Object.entries(RATES).map(([k, r]) => [`RATES.${k}`, `${n(r.minute)} a minute, ${n(r.day)} a day`])),
  };
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, value(k)])), want);
});

test("CONTRACTS: every table of the databases, with its columns", () => {
  for (const [title, sql] of [["A trip", TABLES_SQL], ["The Registry", REGISTRY_SQL]]) {
    const table = rows(section("CONTRACTS", title)), all = {};
    for (const s of sql) {
      const m = /^CREATE TABLE IF NOT EXISTS (\w+) \((.*)\)$/.exec(s);
      if (m) all[m[1]] = m[2].split(/, (?![^(]*\))/).map((c) => c.split(" ")[0]).filter((c) => /^[a-z]/.test(c));
    }
    same(table.flatMap((r) => names(r[0])), Object.keys(all), title);
    for (const [name, columns] of table) if (!columns.startsWith("as in a trip")) assert.deepEqual(names(columns), all[names(name)[0]], `${title}: ${name}`);
  }
});

test("CONTRACTS: every single value in a trip's meta", () => {
  const code = ["db", "store", "people", "object", "space", "migrations"].map((f) => `trip/${f}`).concat("routes/archive", "auth").map((f) => readFileSync(new URL(`../../worker/${f}.js`, import.meta.url), "utf8")).join("\n");
  const used = new Set([...code.matchAll(/\b(?:setMeta|getMeta)\(\w+(?:\.\w+)?, "(\w+)"/g)].map((m) => m[1]));
  const documented = rows(section("CONTRACTS", "Meta: single values of a trip")).flatMap((r) => names(r[0]));
  assert.deepEqual([...used].filter((k) => !documented.includes(k)), []);
});

test("API: every route, no other, and every error code", () => {
  const listed = (title) => rows(section("API", title)).flatMap((r) => names(r[0])).filter((x) => /^(GET|PUT|POST|PATCH|DELETE) /.test(x)).map((x) => x.split("?")[0]);
  const real = (routes) => routes.map((r) => `${r.method} ${r.parts.join("/")}`);
  same(new Set(listed("Routes of a trip")), new Set(real(TRIP_ROUTES)), "Routes of a trip");
  same(new Set(listed("Routes of the site").map((x) => x.replace(" /", " "))), new Set([...real(HOST_ROUTES), ...["GET setup", "GET api/me/trips", "GET api/at/:slug", "GET t/:id/", "GET t/:id/manifest.webmanifest", "GET join/:token", "POST join/:token", "POST mcp"]]), "Routes of the site");
  const errors = Object.fromEntries(rows(section("API", "Errors")).map((r) => [names(r[1])[0], Number(r[0])]));
  assert.deepEqual(errors, { ...ERRORS, unavailable: 503 });
});

test("CONNECTOR: every tool", () => {
  const table = rows(section("CONNECTOR", "Tools"));
  same(table.map((r) => names(r[0])[0]), Object.keys(TOOLS));
});

test("OPERATIONS: every variable of the Worker", () => {
  const env = /@typedef \{\{([^\n]*)\}\} Env/.exec(readFileSync(new URL("../../worker/index.js", import.meta.url), "utf8"))?.[1] || "";
  const vars = [...env.matchAll(/\b([A-Z_]+)\??: string/g)].map((m) => m[1]);
  assert.ok(vars.includes("SETUP_SECRET"), "the Env type in worker/index.js names the variables");
  same(rows(section("OPERATIONS", "Settings of the Worker")).flatMap((r) => names(r[0])), vars);
});
