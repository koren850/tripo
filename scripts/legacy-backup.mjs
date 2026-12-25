#!/usr/bin/env node
// Copy an old trip (Cloudflare Pages with a D1 database) into a folder for scripts/legacy-export.mjs. It only reads.
//   node scripts/legacy-backup.mjs <trip.toml> <database name> <folder>           take the backup into a new folder
//   node scripts/legacy-backup.mjs <trip.toml> <database name> <folder> --check   has the trip changed since that backup?
// trip.toml: the old trip's wrangler file, which names the database. Signed in with `npx wrangler login`.
// LOCAL=<folder> reads a local wrangler state instead (for tests). The backup is as private as the trip.
// Exit code 2: the trip changed (since the backup, or while it was made: then take it again).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
const [toml, name, dir, mode] = process.argv.slice(2);
if (!dir || (mode && mode !== "--check")) {
  console.error("node scripts/legacy-backup.mjs <trip.toml> <database name> <folder> [--check]");
  process.exit(1);
}
if (!relative(repo, resolve(dir)).startsWith("..")) {
  console.error("Keep the backup outside the repo: it holds the trip's private data.");
  process.exit(1);
}
process.umask(0o077);

const where = process.env.LOCAL ? ["--local", "--persist-to", resolve(process.env.LOCAL)] : ["--remote"];
/** Ask the database once, with wrangler. Gives the rows. */
const askOnce = (sql) =>
  new Promise((yes, no) =>
    execFile(
      process.execPath,
      [
        join(repo, "node_modules/wrangler/bin/wrangler.js"),
        "d1",
        "execute",
        name,
        ...where,
        "--json",
        "-c",
        resolve(toml),
        "--command",
        sql,
      ],
      { cwd: repo, maxBuffer: 1 << 29 },
      (e, out, err) => {
        try {
          if (e) throw e;
          yes(JSON.parse(out)[0].results);
        } catch {
          no(new Error(`the database did not answer: ${(out || err || String(e)).slice(0, 300)}`));
        }
      },
    ),
  );
/** Everything here only reads, so it can be asked again. */
async function ask(sql) {
  for (let attempt = 1; ; attempt++)
    try {
      return await askOnce(sql);
    } catch (e) {
      if (attempt >= 4) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
}
/** Do the work for every item, a few at a time. */
async function pool(items, atOnce, work) {
  let next = 0;
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}
const sha256 = (b) => createHash("sha256").update(b).digest("hex");
/** The rows of a table, as the backup has them. */
const rows = (f) => JSON.parse(readFileSync(join(dir, `${f}.json`), "utf8"));
const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
const highest = (list, f) => list.reduce((m, x) => Math.max(m, f(x)), 0);

/** What tells whether anything changed. Sign-ins and changes of people's access are not part of what moves. */
const STATE = `SELECT (SELECT COUNT(*) FROM docs) docs, (SELECT COALESCE(SUM(version), 0) FROM docs) versions, (SELECT COALESCE(MAX(seq), 0) FROM docs) seq,
  (SELECT COUNT(*) FROM activity WHERE col != 'people') history, (SELECT COALESCE(MAX(id), 0) FROM activity WHERE col != 'people') last,
  (SELECT COUNT(*) FROM blobs) photos, (SELECT COALESCE(SUM(LENGTH(data)), 0) FROM blobs) bytes, (SELECT COUNT(*) FROM people) people`;
/** The same counts as STATE, taken from the files in the folder. */
function stateOf() {
  const docs = rows("docs");
  const activity = rows("activity").filter((r) => r.col !== "people");
  const blobs = rows("blobs");
  return {
    docs: docs.length,
    versions: sum(docs, (d) => d.version),
    seq: highest(docs, (d) => d.seq),
    history: activity.length,
    last: highest(activity, (r) => r.id),
    photos: blobs.length,
    bytes: sum(blobs, (b) => b.n),
    people: rows("people").length,
  };
}
/** Compare the folder with the database as it is now; prints counts only. */
async function check() {
  const was = stateOf();
  const now = (await ask(STATE))[0];
  const changed = Object.keys(was).filter((k) => was[k] !== now[k]);
  for (const k of Object.keys(was))
    console.log(`${changed.includes(k) ? "NOT" : "ok "} ${k}: ${was[k]} in the backup, ${now[k]} in the trip`);
  if (changed.length) process.exitCode = 2;
  return !changed.length;
}

/** The history up to the row `last`, in parts: one answer can only be so long. */
async function readHistory(last) {
  const PART = 150;
  const activity = [];
  const starts = Array.from({ length: Math.ceil(last / PART) }, (_, i) => i * PART);
  await pool(starts, 4, async (start) => {
    activity.push(...(await ask(`SELECT * FROM activity WHERE id > ${start} AND id <= ${start + PART}`)));
  });
  return activity.sort((a, b) => a.id - b.id);
}

/** Photos to ask for together: at most 25, and about 1.5 MB. Gives lists of ids. */
function photoGroups(photos) {
  const groups = [];
  let size = Infinity; // so that the first photo starts a group
  for (const photo of photos) {
    if (!/^[0-9a-f]{32}(-s)?$/.test(photo.id)) throw new Error("a photo has an id of another kind");
    if (size + photo.n > 1_500_000 || groups.at(-1).length >= 25) {
      groups.push([]);
      size = 0;
    }
    groups.at(-1).push(photo.id);
    size += photo.n;
  }
  return groups;
}

/** Save every photo as blobs/<id>. Gives the list with the hash of each. */
async function savePhotos(photos) {
  const file = (id) => join(dir, "blobs", id);
  const hashes = new Map();
  await pool(photoGroups(photos), 4, async (ids) => {
    const list = ids.map((id) => `'${id}'`).join(",");
    for (const { id, h } of await ask(`SELECT id, HEX(data) AS h FROM blobs WHERE id IN (${list})`)) {
      const bytes = Buffer.from(h, "hex");
      writeFileSync(file(id), bytes);
      hashes.set(id, sha256(bytes));
    }
  });
  const blobs = photos.map((photo) => ({ ...photo, sha256: hashes.get(photo.id) }));
  if (blobs.some((b) => !b.sha256 || readFileSync(file(b.id)).length !== b.n))
    throw new Error("a photo did not arrive whole: take the backup again");
  return blobs;
}

/** Save every table and photo into the folder. A folder with docs.json holds a finished backup and is left alone. */
async function backup() {
  if (existsSync(join(dir, "docs.json"))) throw new Error("there is a backup in this folder already: use a new one");
  mkdirSync(join(dir, "blobs"), { recursive: true });
  const docs = await ask("SELECT * FROM docs");
  const people = await ask("SELECT * FROM people");
  const photos = await ask("SELECT id, type, created_at, LENGTH(data) AS n FROM blobs ORDER BY id");
  const [{ last }] = await ask("SELECT COALESCE(MAX(id), 0) AS last FROM activity");
  const activity = await readHistory(last);
  const blobs = await savePhotos(photos);
  for (const [name, list] of Object.entries({ activity, people, blobs, docs }))
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(list)); // docs last: it marks a finished backup
}

try {
  if (!mode) await backup();
  if (await check()) console.log(mode ? "The trip has not changed since this backup." : "The backup is complete.");
  else
    console.error(
      mode
        ? "The trip has changed since this backup: take a new one."
        : "The trip changed while the backup was made: take it again, into a new folder.",
    );
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
