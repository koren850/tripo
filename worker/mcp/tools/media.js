// Photos from the web: downloaded once and kept in the trip (an outside address in a place would tell that server about
// everyone who opens the trip). Only from Wikimedia Commons, where every file is free to use, and from the hosts this
// install adds in the variable PHOTO_HOSTS ("images.example.org, *.example.net"). Every photo keeps who made it and its licence.
import { BRAND } from "../../../lib/brand.js";
import { imageType } from "../../../lib/archive.js";
import { LIMITS, PLACE_FIELDS } from "../../../lib/schema.js";
import { isObject } from "../../../lib/util.js";
import { httpsUrl, joinBytes } from "../../http.js";
import { newPhotoId } from "../../tokens.js";
import { addBytes, byteLength, getMeta, inBudget } from "../../trip/db.js";
import { read, write } from "../../trip/store.js";
import { GONE, announce, done, failed, problem, stillHere } from "../common.js";

const GALLERY = PLACE_FIELDS.imgs.max; // photos besides the main one
const FULL = `The gallery is full (${GALLERY} photos besides the main one). Remove one first: update_place {remove: {imgs: ["asset:<id>"]}}.`;
const TOO_LARGE = "image is larger than 1.8 MB; find a smaller version (≤1600 px)";
/** One answer for whatever is there instead of a photo: what another server says is not for the assistant to look at. */
const NO_PHOTO = "no photo there (it must be a public https address that leads to a JPEG, PNG or WebP image)";
const HOPS = 3; // times an address may lead to another one
const WAIT_MS = 20_000;
/** What this server calls itself when it asks for a photo. */
const AGENT = `${BRAND.slug}/2.0 (private trip planner)`;

/* ---------- where photos may come from ---------- */
const COMMONS = "commons.wikimedia.org";
/** Whether this is one of Commons' files. Other Wikimedia projects keep files there that are not free: their paths are not /wikipedia/commons/. */
const isCommonsUrl = (url) =>
  ["upload.wikimedia.org", "thumb.wikimedia.org"].includes(url.hostname) &&
  url.pathname.startsWith("/wikipedia/commons/");
/** The other sites that photos may come from. @param {string | undefined} list the variable PHOTO_HOSTS; "*.example.net": every name under it */
const hostsFrom = (list) =>
  String(list || "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((host) => /^(\*\.)?([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(host));
const onList = (url, hosts) =>
  hosts.some((host) => (host.startsWith("*.") ? url.hostname.endsWith(host.slice(1)) : url.hostname === host));
/** The name of the Commons file an address is about (the file, a thumbnail, or its page), or null. @param {URL} url */
function commonsFile({ hostname, pathname }) {
  let name;
  if (isCommonsUrl({ hostname, pathname }))
    name = /^\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/.exec(pathname)?.[1];
  else if (hostname === COMMONS)
    name = /^\/wiki\/(?:File:|Special:FilePath\/|Special:Redirect\/file\/)([^/]+)$/i.exec(pathname)?.[1];
  if (!name) return null;
  try {
    return decodeURIComponent(name)
      .replace(/_/g, " ")
      .replace(/^File:/i, "");
  } catch {
    return null;
  }
}

/* ---------- fetching ---------- */
/** The body, never more than max bytes of it: then it throws with the message given.
 *  @param {Response} res @param {number} max @param {string} message */
async function capped(res, max, message) {
  if (!res.ok || !res.body) {
    await res.body?.cancel().catch(() => {});
    throw new Error(NO_PHOTO);
  }
  if (Number(res.headers.get("content-length") || 0) > max) {
    await res.body.cancel();
    throw new Error(message);
  }
  const chunks = [];
  const reader = res.body.getReader();
  let size = 0;
  for (let part; !(part = await reader.read()).done;) {
    size += part.value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error(message);
    }
    chunks.push(part.value);
  }
  return joinBytes(chunks, size);
}
/** Download an image. Every address on the way is checked, not only the first. Throws with a message for the model.
 *  @param {URL} from @param {(url: URL) => boolean} isAllowed */
async function download(from, isAllowed) {
  const signal = AbortSignal.timeout(WAIT_MS);
  for (let url = from, hop = 0; ; hop++) {
    const res = await fetch(url.href, {
      headers: { "User-Agent": AGENT, Accept: "image/*" },
      redirect: "manual",
      signal,
    }).catch(() => null);
    if (!res) throw new Error(NO_PHOTO);
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      const location = res.headers.get("location");
      const next = location ? httpsUrl(location, url.href) : null;
      if (!next || !isAllowed(next)) throw new Error("the address leads to a site photos can't be taken from");
      if (hop >= HOPS) throw new Error("too many redirects");
      url = next;
      continue;
    }
    const bytes = await capped(res, LIMITS.photoBytes, TOO_LARGE);
    const type = imageType(bytes);
    if (!type) throw new Error(NO_PHOTO);
    return { bytes, type };
  }
}

const SIGNS = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };
/** Text of a small piece of HTML (Commons gives authors as links). */
const plainText = (html) =>
  String(html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|nbsp|#0?39);/g, (entity, name) => SIGNS[name] ?? "'")
    .replace(/\s+/g, " ")
    .trim();
/** What Commons says about a file: a size that fits a phone, who made it and the licence. null when it can't be asked now. @param {string} name */
async function askCommons(name) {
  const query = new URLSearchParams({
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
    const res = await fetch(`https://${COMMONS}/w/api.php?${query}`, {
      headers: { "User-Agent": AGENT, Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(WAIT_MS / 2),
    });
    const said = JSON.parse(new TextDecoder().decode(await capped(res, 200_000, "too long")));
    const info = said?.query?.pages?.[0]?.imageinfo?.[0];
    const file = info && httpsUrl(info.thumburl || info.url);
    if (!file || !isCommonsUrl(file)) return null;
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
  const url = httpsUrl(asked);
  const name = url && commonsFile(url);
  const isAllowed = (address) => isCommonsUrl(address) || onList(address, hosts);
  if (!url) throw new Error("url must be https, without a port or user name");
  if (!name && !isAllowed(url))
    throw new Error(
      `photos can only come from Wikimedia Commons (${["the file, or its page commons.wikimedia.org/wiki/File:…", ...hosts].join("; ")}). People can upload their own photos in the app`,
    );
  const known = name ? await askCommons(name) : null;
  // a thumbnail is taken as asked; a whole file is often too large
  const asIs = isCommonsUrl(url) && (url.pathname.includes("/thumb/") || !known);
  const from = asIs ? url : (known?.file ?? (isAllowed(url) ? url : null));
  if (!from) throw new Error("Wikimedia Commons doesn't know this file, or can't be asked now");
  const sent = (key) => (typeof credit?.[key] === "string" ? plainText(credit[key]) : "");
  const author = known?.author || sent("author");
  const license = known?.license || sent("license");
  const source = known?.source || sent("source") || url.href;
  if (!author || !license)
    throw new Error(
      "a photo needs its credit: send credit {author, license, source} as the page it comes from gives them",
    );
  return {
    from,
    isAllowed,
    credit: { author: author.slice(0, 300), license: license.slice(0, 100), source: source.slice(0, 2000) },
  };
}

/** Thrown inside addPhoto's transaction, so that what it did so far is undone. */
class Refused extends Error {
  constructor(failure) {
    super(failure.error);
    this.failure = failure;
  }
}
/** The place now, and whether the photo is added to its gallery; or {why} it can't have one. Asked again after the
 *  download: the trip, the place or this assistant may be gone by then.
 *  @param {import("../common.js").McpCtx} ctx @param {string} id @param {boolean} wantsAdd */
function placeForPhoto(ctx, id, wantsAdd) {
  const status = getMeta(ctx.db, "status");
  if (status === "deleted") return { why: "trip_deleted: this trip was deleted" };
  if (status !== "active" || getMeta(ctx.db, "importing")) return { why: "read_only: this trip can't be changed now" };
  if (!stillHere(ctx)) return { why: GONE };
  const place = /** @type {any} */ (read(ctx.db, "places", id)?.data);
  if (!place) return { why: `No place with id "${id}"` };
  const add = wantsAdd && !!place.img; // a place without a main photo gets this one as its main photo
  return add && (place.imgs?.length || 0) >= GALLERY ? { why: FULL } : { add, place };
}
/** Keep a photo with its credit, note the upload in the history and put it in its place: all of it, or (when the trip is
 *  full or the place can't take it) nothing. Returns the place's write or a failure.
 *  @param {import("../common.js").McpCtx} ctx @param {string} id
 *  @param {{place: any, add: boolean | undefined, photo: {bytes: Uint8Array, type: string}, url: string, credit: object}} o
 *    place: as it is now; url: where the photo was asked from */
function addPhoto({ db, actor, now }, id, { place, add, photo, url, credit }) {
  const { bytes, type } = photo;
  const photoId = newPhotoId();
  const asset = `asset:${photoId}`;
  const shown = [asset, ...(add ? [place.img] : []), ...(place.imgs || [])];
  // credits is one value: the ones of photos the place no longer shows go (the history still has them)
  const kept = Object.entries(isObject(place.credits) ? place.credits : {}).filter(([key]) =>
    shown.includes(`asset:${key}`),
  );
  const credits = { ...Object.fromEntries(kept), [photoId]: credit };
  const changes = JSON.stringify({ source: [null, url.slice(0, 200)] });
  try {
    return inBudget(db, () => {
      db.run(
        "INSERT INTO blobs (id, type, size, created_at, data) VALUES (?, ?, ?, ?, ?)",
        photoId,
        type,
        bytes.length,
        now,
        bytes,
      );
      db.run(
        `INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes)
         VALUES (?, ?, ?, 'upload', 'blobs', ?, 'Photo upload', ?)`,
        now,
        actor.id,
        actor.name,
        photoId,
        changes,
      );
      addBytes(db, bytes.length + byteLength(changes));
      const body = { credits, ...(add ? { $add: { imgs: [asset] } } : { img: asset }) };
      const written = write(db, { actor, col: "places", id, mode: "patch", body });
      if ("error" in written) throw new Refused(written);
      return { ...written, asset };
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
    async run(args, ctx) {
      const id = String(args.id);
      const url = String(args.url || "");
      const wantsAdd = args.add === true;
      const refused = placeForPhoto(ctx, id, wantsAdd).why;
      if (refused) return failed(refused);
      let photo, credit;
      try {
        const found = await find(url, args.credit, hostsFrom(ctx.env?.PHOTO_HOSTS));
        photo = await download(found.from, found.isAllowed);
        credit = found.credit;
      } catch (e) {
        return failed(`Couldn't add the photo: ${e.message}`);
      }
      const { why, add, place } = placeForPhoto(ctx, id, wantsAdd);
      if (why) return failed(why);
      // from here to the end nothing waits, so no other request comes in between
      const written = addPhoto(ctx, id, { place, add, photo, url, credit });
      if ("error" in written) {
        const hint = written.error === "quota" ? ": the trip's space is full" : "";
        return failed(`Couldn't add the photo: ${problem(written)}${hint}`);
      }
      announce(ctx, "places", id, written);
      return done(ctx, id, written, { more: { photo: /** @type {any} */ (written).asset, credit } });
    },
  },
};
