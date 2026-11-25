// Make a trip's test copy (previews) look like the live trip: settings, languages, brief, places and history (database
// to database), then the photos and map tiles it doesn't have yet (through the import API: D1 can't take a whole photo
// in one SQL statement). The test copy keeps its own people and links.
//   node scripts/copy-to-preview.mjs <trip>       (trips/<trip>.toml, or a path to a .toml file)
// Uses the owner's links from .tokens-<trip>.json and .tokens-<trip>-preview.json (written by scripts/new-trip.mjs);
// override with LIVE_TOKENS=… PREVIEW_TOKENS=… and OWNER=<name>. Costs about two site requests per missing photo or tile.
// Afterwards, preview phones that were already signed in may need to reopen the app.
import { readFileSync, copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { pool, signOut } from "./lib/connector.mjs";

process.chdir(join(fileURLToPath(import.meta.url), "../.."));
const arg = process.argv[2];
if (!arg) { console.log("usage: node scripts/copy-to-preview.mjs <trip>"); process.exit(1); }
const cfgFile = arg.endsWith(".toml") ? arg : `trips/${arg}.toml`;
const name = arg.replace(/^.*\//, "").replace(/\.toml$/, "");
const toml = readFileSync(cfgFile, "utf8");
const [live, dev] = [...toml.matchAll(/database_name = "([^"]+)"/g)].map((m) => m[1]);
const site = /SITE_URL = "([^"]+)"/.exec(toml)[1].replace(/\/$/, "");
const preview = site.replace("https://", "https://v2.");

// 1. Documents and history, database to database
copyFileSync(cfgFile, "wrangler.toml");
const wr = (...a) => execFileSync("npx", ["wrangler", ...a], { stdio: ["ignore", "pipe", "inherit"] }).toString();
const tmp = mkdtempSync(join(tmpdir(), "trip-copy-"));
try {
  console.log(`copying settings, languages, brief, places and history: ${live} → ${dev}`);
  wr("d1", "export", live, "--remote", "--no-schema", "--table", "docs", "--table", "activity", "--output", join(tmp, "docs.sql"));
  wr("d1", "execute", dev, "--env", "preview", "--remote", "--yes", "--command", "DELETE FROM docs; DELETE FROM activity;");
  wr("d1", "execute", dev, "--env", "preview", "--remote", "--yes", "--file", join(tmp, "docs.sql"));
} finally { rmSync(tmp, { recursive: true, force: true }); }

// 2. Photos and tiles the test copy doesn't have yet
const ownerToken = (file) => {
  const t = JSON.parse(readFileSync(file, "utf8"));
  return Object.keys(t).find((k) => !process.env.OWNER || t[k] === process.env.OWNER);
};
const signInWith = async (base, token) => {
  const r = await fetch(`${base}/join/${token}`, { redirect: "manual" });
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  if (!cookie.startsWith("pt=")) throw new Error(`couldn't sign in to ${base}`);
  return { cookie, "content-type": "application/json" };
};
const L = await signInWith(site, ownerToken(process.env.LIVE_TOKENS || `.tokens-${name}.json`));
const P = await signInWith(preview, ownerToken(process.env.PREVIEW_TOKENS || `.tokens-${name}-preview.json`));
try {
  const have = async (base, h) => (await fetch(`${base}/api/admin/import`, { method: "POST", headers: h, body: JSON.stringify({ kind: "have" }) })).json();
  const [l, p] = await Promise.all([have(site, L), have(preview, P)]);
  const pb = new Set(p.blobs), pt = new Set(p.tiles);
  const jobs = [...l.blobs.filter((id) => !pb.has(id)).map((id) => ({ url: `/_blob/${id}`, body: { kind: "blob", id } })),
    ...l.tiles.filter((k) => !pt.has(k)).map((k) => { const [z, x, y] = k.split("/").map(Number); return { url: `/tiles/${k}.jpg`, body: { kind: "tile", z, x, y } }; })];
  console.log(`copying ${jobs.length} photos and tiles`);
  let failed = 0;
  await pool(jobs, 6, async (j) => {
    const r = await fetch(site + j.url, { headers: L });
    if (!r.ok) { failed++; return; }
    const data = Buffer.from(await r.arrayBuffer()).toString("base64");
    const w = await fetch(`${preview}/api/admin/import`, { method: "POST", headers: P, body: JSON.stringify({ ...j.body, type: r.headers.get("content-type") || "image/jpeg", data }) });
    if (!w.ok) failed++;
  });
  console.log(failed ? `done, ${failed} failed (run it again)` : `done: ${dev} has ${live}'s content`);
} finally { await Promise.all([signOut(site, L), signOut(preview, P)]); }
