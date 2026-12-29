#!/usr/bin/env node
// Turn a backup of an old trip (one Cloudflare Pages project with its own D1 database) into the archive the new version
// imports (lib/archive.ts):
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
import { addTexts, cleanDoc, imageType, zipTo, ARCHIVED } from "../lib/archive.ts";
import { BLOB_ID, PERSON_ID, REMOVED_FIELDS } from "../lib/schema.ts";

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

/* ---------- people: names become ids ---------- */
/**
 * The old people, with ids where the old version had only names.
 * list: the people of the archive. It grows while places and history are converted, by those who are in no table any more.
 * personId(name), idsOf(names): the id of a name, or of each name in a list.
 */
function convertPeople({ people, activity }, owner, report) {
  const list = [];
  const idByName = new Map();
  const newIds = new Map(); // old id → new id
  for (const old of [...people].sort((a, b) => a.created_at - b.created_at)) {
    const id = PERSON_ID.test(old.id) ? old.id : madeId("p", old.id);
    newIds.set(old.id, id);
    list.push({
      id,
      name: old.name,
      role: ROLE[old.role] || "viewer",
      lang: old.lang || "en",
      created_at: old.created_at,
      ...(old.revoked_at ? { removed: old.revoked_at } : {}),
    });
    // of two with one name, the one still here
    if (!idByName.has(same(old.name)) || !old.revoked_at) idByName.set(same(old.name), id);
  }
  putFirst(list, importingOwner(list, owner));

  // the names people had before they were renamed
  for (const row of activity) {
    if (row.col !== "people" || row.action !== "rename") continue;
    const oldName = JSON.parse(row.changes || "{}").name?.[0];
    const id = newIds.get(row.doc_id);
    if (typeof oldName === "string" && id && !idByName.has(same(oldName))) idByName.set(same(oldName), id);
  }

  const firstTime = Math.min(...activity.map((row) => row.at), ...people.map((p) => p.created_at));
  /** Someone no longer in the table (renamed or removed long ago) becomes a removed person: never silently dropped. */
  const personId = (name) => {
    const known = idByName.get(same(name));
    if (known) return known;
    const id = madeId("gone", same(name));
    const role = ["claude", "assistant"].includes(same(name)) ? "assistant" : "viewer";
    list.push({ id, name: name.trim().slice(0, 100), role, lang: "en", created_at: firstTime, removed: firstTime });
    idByName.set(same(name), id);
    report.removedPeople++;
    return id;
  };
  const idsOf = (names) => [...new Set(names.filter((n) => typeof n === "string" && n.trim()).map(personId))];
  return { list, personId, idsOf };
}

/** The owner who will import. name: which one, if there are several. */
function importingOwner(list, name) {
  const owners = list.filter((p) => p.role === "owner" && !p.removed);
  const fitting = name === undefined ? owners : owners.filter((p) => same(p.name) === same(name));
  if (fitting.length === 1) return fitting[0];
  throw new Error(
    name === undefined
      ? `the old trip has ${owners.length} owners: add the name of the one who will import it`
      : `${fitting.length} owners of the old trip have that name`,
  );
}
/** The importing person becomes the first owner in the list. */
const putFirst = (list, person) => list.unshift(...list.splice(list.indexOf(person), 1));

/* ---------- photos: what only the history knows ---------- */
/** Where photos came from: the old connector wrote it in the history of the upload. Photo id → address. */
function photoSources(activity, report) {
  const sources = new Map();
  for (const row of activity) {
    if (row.col !== "blobs" || row.action !== "upload") continue;
    const url = JSON.parse(row.changes || "{}").source?.[1];
    if (typeof url !== "string" || !/^https?:\/\/\S+$/.test(url)) continue;
    if (url.length < 200) sources.set(row.doc_id, url);
    else report.photoSourcesCutShort++; // the old version kept 200 characters
  }
  return sources;
}
/**
 * Photos were files once, and got an id later: the history says which. Older versions still name the file.
 * File → "asset:<id>", or null when the history has two answers.
 */
function movedPhotos(activity) {
  const moved = new Map();
  for (const row of activity) {
    if (row.col !== "places") continue;
    const img = JSON.parse(row.changes || "{}").img;
    const file = Array.isArray(img) && FILE.exec(img[0])?.[1];
    if (file && /^asset:[0-9a-f]{32}$/.test(img[1]))
      moved.set(file, moved.has(file) && moved.get(file) !== img[1] ? null : img[1]);
  }
  return moved;
}
const photosOf = (place) =>
  [place.img, ...(Array.isArray(place.imgs) ? place.imgs : [])]
    .map((x) => /^asset:([0-9a-f]{32})$/.exec(x)?.[1])
    .filter(Boolean);

/* ---------- documents ---------- */
/**
 * convertDoc(col, id, old, isLive, where) → {data} or {error, message}. where: what the private list calls the document.
 * countPhotos() writes into the report what was found out about photos on the way.
 */
function docConverter({ activity, blobs, idsOf, report }) {
  const sources = photoSources(activity, report);
  const moved = movedPhotos(activity);
  const have = new Set(blobs.map((b) => b.id));
  const missing = new Set();
  const credited = new Set();

  // Each of these changes `place`, and adds to `lost` the paths of what the new version can't hold.
  const peopleToIds = (place, lost) => {
    for (const key of LISTS) {
      if (!Array.isArray(place[key])) continue;
      place[key].forEach((name, i) => {
        if (typeof name !== "string" && !empty(name)) lost.push(`${key}[${i}]`);
      });
      place[key] = idsOf(place[key]);
    }
  };
  const reelsToLinks = (place, lost) => {
    if (!Array.isArray(place.reels)) return;
    place.reels.forEach((code, i) => {
      if (typeof code !== "string" && !empty(code)) lost.push(`reels[${i}]`);
    });
    if (!Array.isArray(place.links) && !empty(place.links)) lost.push("links");
    const links = Array.isArray(place.links) ? place.links : [];
    const known = new Set(links.map((link) => link?.url));
    const reels = place.reels
      .filter((code) => typeof code === "string" && code.trim())
      .map((code) => ({ url: reelUrl(code.trim()), kind: "reel" }))
      .filter((link) => !known.has(link.url));
    if (links.length + reels.length) place.links = [...links, ...reels];
    delete place.reels;
  };
  const fileToPhoto = (place) => {
    const file = typeof place.img === "string" && FILE.exec(place.img)?.[1];
    const asset = file && moved.get(file);
    if (!asset || !have.has(asset.slice("asset:".length))) return;
    place.img = asset;
    report.namedPhotosFound++;
  };
  const addCredits = (place, isLive, lost) => {
    for (const id of photosOf(place)) {
      if (isLive && !have.has(id)) missing.add(id);
      if (!sources.has(id)) continue;
      const own = plain(place.credits?.[id]) ? place.credits[id] : {};
      if (!empty(place.credits?.[id]) && !plain(place.credits[id])) lost.push(`credits.${id}`);
      place.credits = { ...place.credits, [id]: { source: sources.get(id), ...own } };
      credited.add(id);
    }
  };
  /** An old place in the new shape. What the new model doesn't know is dropped later (by cleanDoc, as in any restore). */
  const convertPlace = (old, isLive, lost) => {
    const place = { ...old };
    for (const key of REMOVED_FIELDS) delete place[key];
    peopleToIds(place, lost);
    reelsToLinks(place, lost);
    fileToPhoto(place);
    addCredits(place, isLive, lost);
    return place;
  };

  const convertDoc = (col, id, old, isLive, where) => {
    if (!plain(old)) return { error: "invalid_argument", message: "not an object" };
    const lost = [];
    const data = col === "places" ? convertPlace(old, isLive, lost) : old;
    const cleaned = cleanDoc(col, id, data);
    if (!cleaned.data) return cleaned;
    // "claude" is called "assistant" now: that is no loss
    const expected = col === "places" && data.by === "claude" ? { ...data, by: "assistant" } : data;
    lost.push(...dropped(expected, cleaned.data).paths);
    const counts = isLive ? report.fieldsDropped : report.oldFieldsDropped;
    for (const path of lost) {
      const field = countedAs(col, path);
      counts[field] = (counts[field] || 0) + 1;
      report.dropped.push(`${where}: ${JSON.stringify(path).slice(1, -1)}`);
    }
    return cleaned;
  };
  const countPhotos = () => {
    report.creditsFound = credited.size;
    report.photosReferredToButMissing = missing.size;
  };
  return { convertDoc, countPhotos };
}

/** The documents as they are now, deleted ones too. hadAssistant: a connector was in use. */
function convertDocs(docs, convertDoc, hadAssistant, report) {
  const converted = [];
  for (const doc of docs) {
    if (doc.col === "meet") {
      report.meetPinsLeftOut++;
      continue;
    }
    const row = {
      col: doc.col,
      id: doc.id,
      version: doc.version,
      updated_at: doc.updated_at,
      ...(doc.deleted ? { deleted: true } : {}),
    };
    if (doc.deleted && !doc.data) {
      converted.push({ ...row, data: null });
      continue;
    }
    const where = `${doc.col}/${doc.id}${doc.deleted ? " (deleted)" : ""}`;
    const result = ARCHIVED.includes(doc.col)
      ? convertDoc(doc.col, doc.id, JSON.parse(doc.data), !doc.deleted, where)
      : { error: "not a collection" };
    if (result.error) {
      report.refused.push(`${doc.col}/${doc.id}: ${result.message || result.error}`);
      continue;
    }
    // The old connector could always delete, and change settings and languages. Now a setting allows it, off by default.
    if (doc.col === "trip" && doc.id === "config" && !result.data.assistant && hadAssistant) {
      result.data.assistant = { delete: true, settings: true };
      report.assistantRightsKept = true;
    }
    converted.push({ ...row, data: result.data });
    report.docs[doc.col] = (report.docs[doc.col] || 0) + 1;
  }
  return converted;
}

/* ---------- history ---------- */
/** What the old importer wrote is nobody's: the history says "Import", without a person. */
const byImport = (row) => row.action === "import" && same(row.who) === "import";

/** The changed fields of a history row, with ids for people and today's names. */
function convertChanges(row, idsOf) {
  const changes = JSON.parse(row.changes || "{}");
  if (row.col === "meet") return {};
  if (row.col !== "places") return changes;
  for (const key of LISTS)
    // (long lists were cut to text: those stay as they are)
    if (Array.isArray(changes[key])) changes[key] = changes[key].map((v) => (Array.isArray(v) ? idsOf(v) : v));
  if (Array.isArray(changes.by)) changes.by = changes.by.map((v) => (v === "claude" ? "assistant" : v));
  for (const key of REMOVED_FIELDS) delete changes[key];
  return changes;
}

/** The history in today's format, oldest first. Sign-in rows are left out, and a version that can't be converted keeps its
 *  row without the snapshot. Both are counted in the report. */
function convertHistory(activity, convertDoc, { personId, idsOf }, report) {
  const history = [];
  for (const row of [...activity].sort((a, b) => a.id - b.id)) {
    if (row.col === "people") {
      report.signInRowsLeftOut++;
      continue;
    }
    const changes = convertChanges(row, idsOf);
    let data = null;
    if (row.data && row.col !== "meet") {
      const where = `history row ${row.id} (${row.col}/${row.doc_id})`;
      const result = ARCHIVED.includes(row.col)
        ? convertDoc(row.col, row.doc_id, JSON.parse(row.data), false, where)
        : { error: "not a collection" };
      if (result.error) report.refused.push(`history row ${row.id}: ${result.message || result.error}`);
      else data = result.data;
    }
    history.push({
      id: row.id,
      at: row.at,
      who_id: row.who && !byImport(row) ? personId(row.who) : null,
      who: row.who,
      action: row.action,
      col: row.col,
      doc_id: row.doc_id,
      name: row.name,
      changes,
      version: row.version ?? null,
      data,
    });
  }
  return history;
}

/* ---------- the whole trip ---------- */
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
  const persons = convertPeople({ people, activity }, owner, report);
  const { convertDoc, countPhotos } = docConverter({ activity, blobs, idsOf: persons.idsOf, report });
  const hadAssistant = people.some((p) => p.role === "claude" && !p.revoked_at);
  const newDocs = convertDocs(docs, convertDoc, hadAssistant, report);
  const history = convertHistory(activity, convertDoc, persons, report);
  const media = blobs.map((b) => {
    if (!BLOB_ID.test(b.id)) throw new Error("blobs.json: an id that is not a photo's");
    return { id: b.id, type: b.type, size: b.n, created_at: b.created_at, sha256: b.sha256 };
  });
  report.history = history.length;
  report.people = persons.list.length;
  countPhotos();
  return { trip: { docs: newDocs, media }, people: persons.list, history, report };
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
