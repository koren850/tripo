// Photos from the web: downloaded once and kept in the trip (an outside address in a place would tell that server about
// everyone who opens the trip). Only from Wikimedia Commons, where every file is free to use, and from the hosts this
// install adds in the variable PHOTO_HOSTS ("images.example.org, *.example.net"). Every photo keeps who made it and its licence.
import { BRAND } from "../../../lib/brand.js";
import { imageType } from "../../../lib/archive.js";
import { LIMITS, PLACE_FIELDS } from "../../../lib/schema.js";
import { addBytes, byteLength, getMeta, inBudget } from "../../trip/db.js";
import { read, write } from "../../trip/store.js";
import { GONE, announce, done, failed, plain, problem, stillHere } from "../common.js";

const GALLERY = PLACE_FIELDS.imgs.max; // photos besides the main one
const TOO_LARGE = "image is larger than 1.8 MB; find a smaller version (≤1600 px)";
/** One answer for whatever is there instead of a photo: what another server says is not for the assistant to look at. */
const NO_PHOTO = "no photo there (it must be a public https address that leads to a JPEG, PNG or WebP image)";
const HOPS = 3;
const WAIT_MS = 20_000;
const AGENT = `${BRAND.slug}/2.0 (private trip planner)`;

/* ---------- where photos may come from ---------- */
const COMMONS = "commons.wikimedia.org";
/** Commons' files. Other Wikimedia projects keep files there that are not free: their paths are not /wikipedia/commons/. */
const FILES = (u) =>
  (u.hostname === "upload.wikimedia.org" || u.hostname === "thumb.wikimedia.org") &&
  u.pathname.startsWith("/wikipedia/commons/");
/** @param {string | undefined} list the variable PHOTO_HOSTS; "*.example.net": every name under it */
const hostsFrom = (list) =>
  String(list || "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((h) => /^(\*\.)?([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(h));
const onList = (u, hosts) =>
  hosts.some((h) => (h.startsWith("*.") ? u.hostname.endsWith(h.slice(1)) : u.hostname === h));
/** An https address without a user name or port of its own, or null. @param {string} url @param {string} [base] */
function parse(url, base) {
  try {
    const u = new URL(url, base);
    return u.protocol === "https:" && !u.port && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}
/** The name of the Commons file an address is about (the file, a thumbnail, or its page), or null. @param {URL} u */
function commonsFile(u) {
  const name = FILES(u)
    ? /^\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/.exec(u.pathname)?.[1]
    : u.hostname === COMMONS
      ? /^\/wiki\/(?:File:|Special:FilePath\/|Special:Redirect\/file\/)([^/]+)$/i.exec(u.pathname)?.[1]
      : null;
  try {
    return name
      ? decodeURIComponent(name)
          .replace(/_/g, " ")
          .replace(/^File:/i, "")
      : null;
  } catch {
    return null;
  }
}

/* ---------- fetching ---------- */
/** The body, never more than max bytes of it. @param {Response} r */
async function capped(r, max, message) {
  if (!r.ok || !r.body) {
    await r.body?.cancel().catch(() => {});
    throw new Error(NO_PHOTO);
  }
  if (Number(r.headers.get("content-length") || 0) > max) {
    await r.body.cancel();
    throw new Error(message);
  }
  const chunks = [];
  const reader = r.body.getReader();
  let size = 0;
  for (let part; !(part = await reader.read()).done;) {
    size += part.value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error(message);
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.length;
  }
  return bytes;
}
/** Download an image. Every address on the way is checked, not only the first. Throws with a message for the model.
 *  @param {URL} from @param {(u: URL) => boolean} allowed */
async function download(from, allowed) {
  const signal = AbortSignal.timeout(WAIT_MS);
  for (let u = from, hop = 0; ; hop++) {
    const r = await fetch(u.href, {
      headers: { "User-Agent": AGENT, Accept: "image/*" },
      redirect: "manual",
      signal,
    }).catch(() => null);
    if (!r) throw new Error(NO_PHOTO);
    if (r.status >= 300 && r.status < 400) {
      await r.body?.cancel().catch(() => {});
      const next = r.headers.get("location");
      const to = next ? parse(next, u.href) : null;
      if (!to || !allowed(to)) throw new Error("the address leads to a site photos can't be taken from");
      if (hop >= HOPS) throw new Error("too many redirects");
      u = to;
      continue;
    }
    const bytes = await capped(r, LIMITS.photoBytes, TOO_LARGE);
    const type = imageType(bytes);
    if (!type) throw new Error(NO_PHOTO);
    return { bytes, type };
  }
}

/** Text of a small piece of HTML (Commons gives authors as links). */
const plainText = (html) =>
  String(html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(
      /&(amp|lt|gt|quot|nbsp|#0?39);/g,
      (m, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " })[e] ?? "'",
    )
    .replace(/\s+/g, " ")
    .trim();
/** What Commons says about a file: a size that fits a phone, who made it and the licence. null when it can't be asked now. @param {string} name */
async function askCommons(name) {
  const q = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiextmetadatafilter: "Artist|LicenseShortName",
    iiurlwidth: "1280",
    titles: `File:${name}`,
  });
  try {
    const r = await fetch(`https://${COMMONS}/w/api.php?${q}`, {
      headers: { "User-Agent": AGENT, Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(WAIT_MS / 2),
    });
    const info = JSON.parse(new TextDecoder().decode(await capped(r, 200_000, "too long")))?.query?.pages?.[0]
      ?.imageinfo?.[0];
    const file = info && parse(info.thumburl || info.url);
    if (!file || !FILES(file)) return null;
    file.search = "";
    return {
      file,
      author: plainText(info.extmetadata?.Artist?.value),
      license: plainText(info.extmetadata?.LicenseShortName?.value),
      source: String(info.descriptionurl || ""),
    };
  } catch {
    return null;
  }
}

/**
 * Where to get the photo and whom to credit. Throws with a message for the model.
 * @param {string} asked @param {any} credit what the tool was sent @param {string[]} hosts
 */
async function find(asked, credit, hosts) {
  const u = parse(asked);
  const name = u && commonsFile(u);
  const allowed = (x) => FILES(x) || onList(x, hosts);
  if (!u) throw new Error("url must be https, without a port or user name");
  if (!name && !allowed(u))
    throw new Error(
      `photos can only come from Wikimedia Commons (${["the file, or its page commons.wikimedia.org/wiki/File:…", ...hosts].join("; ")}). People can upload their own photos in the app`,
    );
  const known = name ? await askCommons(name) : null;
  const own = (k) => (typeof credit?.[k] === "string" ? plainText(credit[k]) : "");
  const from = FILES(u) && (u.pathname.includes("/thumb/") || !known) ? u : (known?.file ?? (allowed(u) ? u : null)); // a thumbnail is taken as asked; a whole file is often too large
  if (!from) throw new Error("Wikimedia Commons doesn't know this file, or can't be asked now");
  const about = {
    author: known?.author || own("author"),
    license: known?.license || own("license"),
    source: known?.source || own("source") || u.href,
  };
  if (!about.author || !about.license)
    throw new Error(
      "a photo needs its credit: send credit {author, license, source} as the page it comes from gives them",
    );
  return {
    from,
    allowed,
    credit: {
      author: about.author.slice(0, 300),
      license: about.license.slice(0, 100),
      source: about.source.slice(0, 2000),
    },
  };
}

const newId = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

class Refused extends Error {
  constructor(failure) {
    super(failure.error);
    this.failure = failure;
  }
}
/** Keep a photo with its credit, note the upload in the history and put it in its place: all of it, or (when the trip is
 *  full or the place can't take it) nothing. Returns the place's write or a failure.
 *  @param {import("../common.js").McpCtx} X @param {any} place as it is now */
function addPhoto({ db, actor, now }, id, place, add, { bytes, type }, url, credit) {
  const pid = newId();
  const asset = `asset:${pid}`;
  const shown = [asset, ...(add ? [place.img] : []), ...(place.imgs || [])];
  // credits is one value: the ones of photos the place no longer shows go (the history still has them)
  const credits = {
    ...Object.fromEntries(
      Object.entries(plain(place.credits) ? place.credits : {}).filter(([k]) => shown.includes(`asset:${k}`)),
    ),
    [pid]: credit,
  };
  const changes = JSON.stringify({ source: [null, url.slice(0, 200)] });
  try {
    return inBudget(db, () => {
      db.run(
        "INSERT INTO blobs (id, type, size, created_at, data) VALUES (?, ?, ?, ?, ?)",
        pid,
        type,
        bytes.length,
        now,
        bytes,
      );
      db.run(
        "INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes) VALUES (?, ?, ?, 'upload', 'blobs', ?, 'Photo upload', ?)",
        now,
        actor.id,
        actor.name,
        pid,
        changes,
      );
      addBytes(db, bytes.length + byteLength(changes));
      const r = write(db, {
        actor,
        col: "places",
        id,
        mode: "patch",
        body: { credits, ...(add ? { $add: { imgs: [asset] } } : { img: asset }) },
      });
      if ("error" in r) throw new Refused(r); // undoes the photo too
      return { ...r, asset };
    });
  } catch (e) {
    if (e instanceof Refused) return e.failure;
    throw e;
  }
}

/** @type {Record<string, import("../common.js").Tool>} */
export const media = {
  set_place_photo: {
    kind: { title: "Set a place's photo", web: true },
    description: `Give a place a photo from Wikimedia Commons: send the file's address or its page (https://commons.wikimedia.org/wiki/File:…). The server downloads it (JPEG/PNG/WebP, ≤1.8 MB), keeps it in the trip, and notes the author and licence Commons gives. Without add it becomes the main photo; add:true adds it to the place's gallery (up to ${GALLERY} photos that show what the place offers: the inside, a dish, the view; one call per photo).`,
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        url: { type: "string", description: "https; only from Wikimedia Commons, or a site this install allows" },
        add: { type: "boolean", description: "add to the gallery instead of replacing the main photo" },
        credit: {
          type: "object",
          description: "who made the photo and its licence. Needed when it is not from Commons; never made up",
          properties: {
            author: { type: "string" },
            license: { type: "string", description: "e.g. CC BY-SA 4.0" },
            source: { type: "string", description: "the page that says so" },
          },
        },
      },
      required: ["id", "url"],
    },
    async run(a, X) {
      const id = String(a.id);
      const url = String(a.url || "");
      const full = `The gallery is full (${GALLERY} photos besides the main one). Remove one first: update_place {remove: {imgs: ["asset:<id>"]}}.`;
      /** The place now, or why the photo can't be added. Asked again after the download: the trip, the place or this assistant may be gone by then. */
      const look = () => {
        if (getMeta(X.db, "status") === "deleted") return { why: "trip_deleted: this trip was deleted" };
        if (getMeta(X.db, "status") !== "active" || getMeta(X.db, "importing"))
          return { why: "read_only: this trip can't be changed now" };
        if (!stillHere(X)) return { why: GONE };
        const place = /** @type {any} */ (read(X.db, "places", id)?.data);
        if (!place) return { why: `No place with id "${id}"` };
        const add = a.add === true && !!place.img; // a place without a main photo gets this one as its main photo
        return add && (place.imgs?.length || 0) >= GALLERY ? { why: full } : { add, place };
      };
      const before = look();
      if (before.why) return failed(before.why);
      let photo, found;
      try {
        found = await find(url, a.credit, hostsFrom(X.env?.PHOTO_HOSTS));
        photo = await download(found.from, found.allowed);
      } catch (e) {
        return failed(`Couldn't add the photo: ${e.message}`);
      }
      const { why, add, place } = look();
      if (why) return failed(why);
      // from here to the end nothing waits, so no other request comes in between
      const r = addPhoto(X, id, place, add, photo, url, found.credit);
      if ("error" in r)
        return failed(
          `Couldn't add the photo: ${problem(r)}${r.error === "quota" ? ": the trip's space is full" : ""}`,
        );
      announce(X, "places", id, r);
      return done(X, id, r, { more: { photo: /** @type {any} */ (r).asset, credit: found.credit } });
    },
  },
};
