#!/usr/bin/env node
// Turn a backup of an old trip (one Cloudflare Pages project with its own D1 database) into the archive the new version
// imports (lib/archive.js):
//   node scripts/legacy-export.mjs <backup folder> <out.zip> [owner's name]
// The folder holds the raw rows of the old tables as JSON lists, docs.json, activity.json, people.json and
// blobs.json ({id, type, created_at, n, sha256}), and each photo as blobs/<id>.
// Whoever imports the zip becomes the old trip's owner. If it had several, say which one.
// The zip is as private as the trip: keep it out of the repo. Only counts and field names are printed. Everything
// that did not make it into the zip is listed in <out.zip>.refused.txt, by document and field, and the exit code is then 2.
import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { addTexts, cleanDoc, imageType, zipTo, ARCHIVED } from "../lib/archive.js";
import { BLOB_ID, PERSON_ID, REMOVED_FIELDS } from "../lib/schema.js";

const ROLE = { owner: "owner", editor: "editor", viewer: "viewer", claude: "assistant" };
const LISTS = ["for", "guests"]; // people by name, in the old version
const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const FILE = /^(photos\/[\w.-]+\.jpg)(\?v=\d+)?$/; // how the first, file-based version named a photo
const same = (name) => name.trim().toLowerCase();
const madeId = (kind, text) => `${kind}-${createHash("sha256").update(text).digest("hex").slice(0, 16)}`;
/** Older versions kept Instagram posts as codes: the address of one. */
export const reelUrl = (code) =>
  /^https?:\/\//i.test(code) ? code : `https://www.instagram.com/p/${encodeURIComponent(code)}/`;

/** Holds nothing: leaving it out loses nothing. */
const empty = (v) =>
  v === null || v === undefined || v === "" || (typeof v === "object" && Object.values(v).every(empty));
/** Whether `b` is `a`, or `a` with parts left out. */
const partOf = (b, a) =>
  Object.is(a, b) ||
  (Array.isArray(a)
    ? Array.isArray(b) && !dropped(a, b).changed
    : plain(a) && plain(b) && Object.entries(b).every(([k, v]) => Object.hasOwn(a, k) && partOf(v, a[k])));
/**
 * What of `before` is not in `after`: {paths: ["sources[1].date", "tr.ru.sub"], changed}. `changed`: `after` has something
 * that `before` had not, so it is not just `before` with parts left out. A list may have lost items anywhere.
 */
function dropped(before, after, path = "") {
  const paths = [];
  let changed = false;
  const inside = (a, b, at) => {
    const r = dropped(a, b, at);
    paths.push(...r.paths);
    changed ||= r.changed;
  };
  if (Array.isArray(before) && Array.isArray(after)) {
    let next = 0;
    before.forEach((item, i) => {
      if (next < after.length && partOf(after[next], item)) inside(item, after[next++], `${path}[${i}]`);
      else if (!empty(item)) paths.push(`${path}[${i}]`);
    });
    changed ||= next < after.length;
  } else if (plain(before) && plain(after)) {
    for (const [k, v] of Object.entries(before)) {
      const at = path ? `${path}.${k}` : k;
      if (Object.hasOwn(after, k)) inside(v, after[k], at);
      else if (path && plain(v))
        inside(v, {}, at); // tr.ru: say which of its texts
      else if (!empty(v)) paths.push(at);
    }
  } else if (!Object.is(before, after)) {
    paths.push(path);
    changed = true;
  }
  return { paths, changed };
}
/** The path for counting: without positions, languages, photo ids, dates and the app's texts. */
const countedAs = (col, path) =>
  (col === "places" ? "" : `${col}.`) +
  path
    .replace(/^tr\.[^.]+/, "tr")
    .replace(/^credits\.[^.]+/, "credits[]")
    .replace(/^open\.except\..*/s, "open.except[]")
    .replace(/^strings\..*/s, "strings[]")
    .replace(/\[\d+\]/g, "[]");

/**
 * The old rows as {trip, people, history} of an archive, and `report`, counts of what was changed or left out.
 * report.fieldsDropped: what documents of today lost, by field; oldFieldsDropped: the same for deleted documents and old
 * versions; report.dropped: each of them, with its document. Left out on purpose and not in there: REMOVED_FIELDS.
 * rows: {docs, activity, people, blobs}, as in the backup. owner: the name of the one who will import, if there are several.
 */
export function convertLegacy({ docs, activity, people, blobs }, { owner } = {}) {
  const report = {
    docs: {},
    history: 0,
    people: 0,
    photos: blobs.length,
    removedPeople: 0,
    signInRowsLeftOut: 0,
    meetPinsLeftOut: 0,
    creditsFound: 0,
    namedPhotosFound: 0,
    assistantRightsKept: false,
    photoSourcesCutShort: 0,
    photosReferredToButMissing: 0,
    fieldsDropped: {},
    oldFieldsDropped: {},
    dropped: [],
    refused: [],
  };

  /* people: names become ids */
  const byName = new Map();
  const idOf = new Map();
  const out = [];
  for (const p of [...people].sort((a, b) => a.created_at - b.created_at)) {
    const id = PERSON_ID.test(p.id) ? p.id : madeId("p", p.id);
    idOf.set(p.id, id);
    out.push({
      id,
      name: p.name,
      role: ROLE[p.role] || "viewer",
      lang: p.lang || "en",
      created_at: p.created_at,
      ...(p.revoked_at ? { removed: p.revoked_at } : {}),
    });
    if (!byName.has(same(p.name)) || !p.revoked_at) byName.set(same(p.name), id); // of two with one name, the one still here
  }
  // the importing person becomes the first owner in the list
  const owners = out.filter((p) => p.role === "owner" && !p.removed);
  const me = owner === undefined ? owners : owners.filter((p) => same(p.name) === same(owner));
  if (me.length !== 1)
    throw new Error(
      owner === undefined
        ? `the old trip has ${owners.length} owners: add the name of the one who will import it`
        : `${me.length} owners of the old trip have that name`,
    );
  out.unshift(...out.splice(out.indexOf(me[0]), 1));
  // the names people had before they were renamed
  for (const r of activity) {
    if (r.col !== "people" || r.action !== "rename") continue;
    const old = JSON.parse(r.changes || "{}").name?.[0];
    const id = idOf.get(r.doc_id);
    if (typeof old === "string" && id && !byName.has(same(old))) byName.set(same(old), id);
  }
  const first = Math.min(...activity.map((r) => r.at), ...people.map((p) => p.created_at));
  /** What the old importer wrote is nobody's: the history says "Import", without a person. */
  const byImport = (r) => r.action === "import" && same(r.who) === "import";
  /** Someone no longer in the table (renamed or removed long ago) becomes a removed person: never silently dropped. */
  const personId = (name) => {
    const known = byName.get(same(name));
    if (known) return known;
    const id = madeId("gone", same(name));
    const role = ["claude", "assistant"].includes(same(name)) ? "assistant" : "viewer";
    out.push({ id, name: name.trim().slice(0, 100), role, lang: "en", created_at: first, removed: first });
    byName.set(same(name), id);
    report.removedPeople++;
    return id;
  };
  const ids = (names) => [...new Set(names.filter((n) => typeof n === "string" && n.trim()).map(personId))];

  /* where photos came from: the old connector wrote it in the history of the upload */
  const source = new Map();
  for (const r of activity) {
    if (r.col !== "blobs" || r.action !== "upload") continue;
    const url = JSON.parse(r.changes || "{}").source?.[1];
    if (typeof url !== "string" || !/^https?:\/\/\S+$/.test(url)) continue;
    if (url.length < 200) source.set(r.doc_id, url);
    else report.photoSourcesCutShort++; // the old version kept 200 characters
  }
  // Photos were files once, and got an id later: the history says which. Older versions still name the file.
  const moved = new Map();
  for (const r of activity) {
    if (r.col !== "places") continue;
    const img = JSON.parse(r.changes || "{}").img;
    const file = Array.isArray(img) && FILE.exec(img[0])?.[1];
    if (file && /^asset:[0-9a-f]{32}$/.test(img[1]))
      moved.set(file, moved.has(file) && moved.get(file) !== img[1] ? null : img[1]); // null: two answers, so none
  }
  const photosOf = (p) =>
    [p.img, ...(Array.isArray(p.imgs) ? p.imgs : [])].map((x) => /^asset:([0-9a-f]{32})$/.exec(x)?.[1]).filter(Boolean);

  const have = new Set(blobs.map((b) => b.id));
  const missing = new Set();
  const credited = new Set();
  /** An old place in the new shape. What the new model doesn't know is dropped (by cleanDoc, as in any restore). */
  const place = (old, live, lost) => {
    const p = { ...old };
    for (const k of REMOVED_FIELDS) delete p[k];
    for (const k of LISTS)
      if (Array.isArray(p[k])) {
        p[k].forEach((n, i) => {
          if (typeof n !== "string" && !empty(n)) lost.push(`${k}[${i}]`);
        });
        p[k] = ids(p[k]);
      }
    if (Array.isArray(p.reels)) {
      p.reels.forEach((c, i) => {
        if (typeof c !== "string" && !empty(c)) lost.push(`reels[${i}]`);
      });
      if (!Array.isArray(p.links) && !empty(p.links)) lost.push("links");
      const links = p.reels
        .filter((c) => typeof c === "string" && c.trim())
        .map((c) => ({ url: reelUrl(c.trim()), kind: "reel" }));
      const known = new Set((Array.isArray(p.links) ? p.links : []).map((l) => l?.url));
      const all = [...(Array.isArray(p.links) ? p.links : []), ...links.filter((l) => !known.has(l.url))];
      if (all.length) p.links = all;
      delete p.reels;
    }
    const file = typeof p.img === "string" && FILE.exec(p.img)?.[1];
    const found = file && moved.get(file);
    if (found && have.has(found.slice(6))) {
      p.img = found;
      report.namedPhotosFound++;
    }
    for (const id of photosOf(p)) {
      if (live && !have.has(id)) missing.add(id);
      if (!source.has(id)) continue;
      const own = plain(p.credits?.[id]) ? p.credits[id] : {};
      if (!empty(p.credits?.[id]) && !plain(p.credits[id])) lost.push(`credits.${id}`);
      p.credits = { ...p.credits, [id]: { source: source.get(id), ...own } };
      credited.add(id);
    }
    return p;
  };
  /** where: what the private list calls it. */
  const convert = (col, id, old, live, where) => {
    if (!plain(old)) return { error: "invalid_argument", message: "not an object" };
    const lost = [];
    const data = col === "places" ? place(old, live, lost) : old;
    const r = cleanDoc(col, id, data);
    if (!r.data) return r;
    // "claude" is called "assistant" now
    lost.push(...dropped(col === "places" && data.by === "claude" ? { ...data, by: "assistant" } : data, r.data).paths);
    const counts = live ? report.fieldsDropped : report.oldFieldsDropped;
    for (const path of lost) {
      const k = countedAs(col, path);
      counts[k] = (counts[k] || 0) + 1;
      report.dropped.push(`${where}: ${JSON.stringify(path).slice(1, -1)}`);
    }
    return r;
  };

  const newDocs = [];
  for (const d of docs) {
    if (d.col === "meet") {
      report.meetPinsLeftOut++;
      continue;
    }
    const row = {
      col: d.col,
      id: d.id,
      version: d.version,
      updated_at: d.updated_at,
      ...(d.deleted ? { deleted: true } : {}),
    };
    if (d.deleted && !d.data) {
      newDocs.push({ ...row, data: null });
      continue;
    }
    const r = ARCHIVED.includes(d.col)
      ? convert(d.col, d.id, JSON.parse(d.data), !d.deleted, `${d.col}/${d.id}${d.deleted ? " (deleted)" : ""}`)
      : { error: "not a collection" };
    if (r.error) {
      report.refused.push(`${d.col}/${d.id}: ${r.message || r.error}`);
      continue;
    }
    // The old connector could always delete, and change settings and languages. Now a setting allows it, off by default.
    if (
      d.col === "trip" &&
      d.id === "config" &&
      !r.data.assistant &&
      people.some((p) => p.role === "claude" && !p.revoked_at)
    ) {
      r.data.assistant = { delete: true, settings: true };
      report.assistantRightsKept = true;
    }
    newDocs.push({ ...row, data: r.data });
    report.docs[d.col] = (report.docs[d.col] || 0) + 1;
  }

  const history = [];
  for (const r of [...activity].sort((a, b) => a.id - b.id)) {
    if (r.col === "people") {
      report.signInRowsLeftOut++;
      continue;
    }
    const changes = JSON.parse(r.changes || "{}");
    if (r.col === "places") {
      for (const k of LISTS)
        if (Array.isArray(changes[k])) changes[k] = changes[k].map((v) => (Array.isArray(v) ? ids(v) : v)); // long lists were cut to text
      if (Array.isArray(changes.by)) changes.by = changes.by.map((v) => (v === "claude" ? "assistant" : v));
      for (const k of REMOVED_FIELDS) delete changes[k];
    }
    let data = null;
    if (r.data && r.col !== "meet") {
      const c = ARCHIVED.includes(r.col)
        ? convert(r.col, r.doc_id, JSON.parse(r.data), false, `history row ${r.id} (${r.col}/${r.doc_id})`)
        : { error: "not a collection" };
      if (c.error) report.refused.push(`history row ${r.id}: ${c.message || c.error}`);
      else data = c.data;
    }
    history.push({
      id: r.id,
      at: r.at,
      who_id: r.who && !byImport(r) ? personId(r.who) : null,
      who: r.who,
      action: r.action,
      col: r.col,
      doc_id: r.doc_id,
      name: r.name,
      changes: r.col === "meet" ? {} : changes,
      version: r.version ?? null,
      data,
    });
  }

  const media = blobs.map((b) => {
    if (!BLOB_ID.test(b.id)) throw new Error("blobs.json: an id that is not a photo's");
    return { id: b.id, type: b.type, size: b.n, created_at: b.created_at, sha256: b.sha256 };
  });
  Object.assign(report, {
    history: history.length,
    people: out.length,
    creditsFound: credited.size,
    photosReferredToButMissing: missing.size,
  });
  return { trip: { docs: newDocs, media }, people: out, history, report };
}

/** Convert a backup folder. Photos go through one at a time, each checked against its hash. */
export function legacyExport(dir, file, options) {
  const rows = (name) => JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8"));
  const { report, ...archive } = convertLegacy(
    { docs: rows("docs"), activity: rows("activity"), people: rows("people"), blobs: rows("blobs") },
    options,
  );
  const part = `${file}.part`;
  const fd = openSync(part, "w", 0o600);
  try {
    const zip = zipTo((chunk) => {
      for (let at = 0; at < chunk.length;) at += writeSync(fd, chunk, at);
    });
    for (const m of archive.trip.media) {
      const bytes = readFileSync(join(dir, "blobs", m.id));
      if (bytes.length !== m.size || createHash("sha256").update(bytes).digest("hex") !== m.sha256)
        throw new Error(`the photo ${m.id} is not what blobs.json says`);
      if (!imageType(bytes)) throw new Error(`the photo ${m.id} is not a JPEG, PNG or WebP picture`);
      zip.add(`media/${m.id}`, new Uint8Array(bytes));
    }
    addTexts(zip, { ...archive, exportedAt: Date.now() });
    zip.end();
    closeSync(fd);
  } catch (e) {
    rmSync(part, { force: true });
    throw e;
  }
  renameSync(part, file);
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, file, owner] = process.argv.slice(2);
  const repo = fileURLToPath(new URL("..", import.meta.url));
  if (!dir || !file) {
    console.error("node scripts/legacy-export.mjs <backup folder> <out.zip> [owner's name]");
    process.exit(1);
  }
  if (!relative(repo, resolve(file)).startsWith("..")) {
    console.error("Write the zip outside the repo: it holds the trip's private data.");
    process.exit(1);
  }
  try {
    const { refused, dropped: fields, ...report } = legacyExport(dir, file, { owner });
    const list = `${file}.refused.txt`;
    rmSync(list, { force: true });
    console.log(JSON.stringify({ ...report, refused: refused.length }, null, 1));
    if (refused.length || fields.length) {
      writeFileSync(
        list,
        [...refused.map((x) => `not converted: ${x}`), ...fields.map((x) => `left out: ${x}`)].join("\n") + "\n",
        { mode: 0o600 },
      );
      console.error(
        `Not in the zip: ${refused.length} documents or old versions, and ${fields.length} fields or list items of others. They are listed in ${list}`,
      );
      process.exitCode = 2;
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
