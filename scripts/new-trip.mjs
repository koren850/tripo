// Set up a new trip's databases (after creating them and writing trips/<trip>.toml; see docs/NEW-TRIP.md):
//   node scripts/new-trip.mjs <trip> --owner "<name>" [--lang <code>] [--template city|nature|road|beach|ski] [--local]
// --template: the trip's starting categories, sub-categories, quick filters and search ideas (lib/presets.js; default
// city). Everything can be changed later in the app (Admin → Categories).
// For the live database and its test copy: creates the tables, the owner, and a "Claude" connector person.
// Their private links are written to .links-<trip>, and for scripts and tests .tokens-<trip>[-preview].json and
// .mcp_token-<trip>[-preview] (never committed, never printed). --local works on this
// computer's databases instead (for `wrangler pages dev`). Refuses to touch a database that already has people.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomBytes, createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { copyFileSync } from "node:fs";
import { PRESETS, presetConfig } from "../lib/presets.js";

const args = process.argv.slice(2), trip = args[0], opt = (k) => { const i = args.indexOf(k); return i > 0 ? args[i + 1] : null; };
const owner = opt("--owner"), lang = opt("--lang") || "en", local = args.includes("--local"), template = opt("--template") || "city";
if (!PRESETS[template]) { console.error(`--template: one of ${Object.keys(PRESETS).join(", ")}`); process.exit(1); }
if (!trip || !owner) { console.error('usage: node scripts/new-trip.mjs <trip> --owner "<name>" [--lang <code>] [--template city|nature|road|beach|ski] [--local]'); process.exit(1); }
const cfgFile = trip.endsWith(".toml") ? trip : `trips/${trip}.toml`; // a path works too (e.g. the local test trip)
const toml = readFileSync(cfgFile, "utf8");
const dbs = [...toml.matchAll(/database_name = "([^"]+)"/g)].map((m) => m[1]); // [live, test copy]
const site = /SITE_URL = "([^"]+)"/.exec(toml)?.[1];
if (dbs.length !== 2 || !site) throw new Error(`${cfgFile} needs SITE_URL and two databases (live + preview)`);
copyFileSync(cfgFile, "wrangler.toml"); // wrangler reads the databases from here
const project = /^name = "([^"]+)"/m.exec(toml)[1];
const preview = local ? "http://localhost:8788" : `https://v2.${new URL(site).host}`;

const token = () => randomBytes(24).toString("base64url");
const hash = (t) => createHash("sha256").update(t).digest("hex");
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const tmp = mkdtempSync(join(tmpdir(), "trip-"));
const d1 = (db, extra) => execFileSync("npx", ["wrangler", "d1", "execute", db, local ? "--local" : "--remote", "--yes", ...(db === dbs[1] ? ["--env", "preview"] : []), ...extra], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const name = trip.replace(/^.*\//, "").replace(/\.toml$/, "");
const lines = [`# ${name}: private links. Never share or commit this file.`];
try {
  for (const [i, db] of dbs.entries()) {
    // Only a database without the people table is new; any other error (login, network) must stop, not add a second owner.
    const count = (() => {
      try { return JSON.parse(d1(db, ["--json", "--command", "SELECT COUNT(*) n FROM people"]))[0].results[0].n; }
      catch (e) { if (/no such table/i.test(String(e.stderr || e.stdout || e.message))) return 0; throw e; }
    })();
    if (count > 0) { console.log(`${db}: already has people, left as it is`); continue; }
    d1(db, ["--file", "schema.sql"]);
    const o = token(), c = token(), now = Date.now();
    const sql = [[owner, "owner", o], ["Claude", "claude", c]].map(([n, r, t]) =>
      `INSERT INTO people (id, name, role, token_hash, created_at, created_by, lang, max_devices) VALUES (${q(randomUUID())}, ${q(n)}, ${q(r)}, ${q(hash(t))}, ${now}, 'setup', ${q(lang)}, ${r === "owner" ? 3 : 2});`).join("\n")
      // the template's categories (city: the built-in ones, nothing to write). Like any write: a history row, whose id is
      // the doc's seq (so phones sync it in order with everything after it).
      + (template === "city" ? "" : (() => {
        const cfg = q(JSON.stringify({ name: "Trip settings", ...Object.fromEntries(Object.entries(presetConfig(template)).filter(([, v]) => v !== null)), updatedAt: now, updatedBy: "Setup" }));
        return `\nINSERT INTO activity (at, who, action, col, doc_id, name, changes, version, data) VALUES (${now}, 'Setup', 'create', 'trip', 'config', 'Trip settings', ${q(JSON.stringify({ preset: [null, template] }))}, 1, ${cfg});`
          + `\nINSERT OR IGNORE INTO docs (col, id, data, version, updated_at, deleted, seq) VALUES ('trip', 'config', ${cfg}, 1, ${now}, 0, (SELECT MAX(id) FROM activity));`;
      })());
    const f = join(tmp, "people.sql"); writeFileSync(f, sql);
    d1(db, ["--file", f]);
    const base = i === 0 ? (local ? "http://localhost:8788" : site) : preview;
    lines.push(`${i === 0 ? "Live" : "Test copy"} (${db}):`, `  ${owner}: ${base}/join/${o}`, `  Claude connector: ${base}/mcp/${c}`);
    // Files the scripts and tests read (one token each, or {token: name}); never committed.
    const tag = i === 0 ? "" : "-preview";
    writeFileSync(`.tokens-${name}${tag}.json`, JSON.stringify({ [o]: owner }), { mode: 0o600 });
    writeFileSync(`.mcp_token-${name}${tag}`, c, { mode: 0o600 });
    console.log(`${db}: tables, ${owner} (owner) and Claude created${template !== "city" ? `, template ${template}` : ""}`);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
if (lines.length > 1) {
  writeFileSync(`.links-${name}${local ? "-local" : ""}`, lines.join("\n") + "\n", { mode: 0o600 });
  console.log(`links saved in .links-${name}${local ? "-local" : ""} (Pages project ${project})`);
}
