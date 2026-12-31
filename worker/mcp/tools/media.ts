// Photos from the web: downloaded once and kept in the trip (an outside address in a place would tell that server about
// everyone who opens the trip). Only from Wikimedia Commons, where every file is free to use, and from the hosts this
// install adds in the variable PHOTO_HOSTS ("images.example.org, *.example.net"). Every photo keeps who made it and its licence.
import { BRAND } from "../../../lib/brand.ts";
import { imageType } from "../../../lib/archive.ts";
import { type Failure, LIMITS, PLACE_FIELDS } from "../../../lib/schema.ts";
import { isObject, pick } from "../../../lib/util.ts";
import { httpsUrl, joinBytes } from "../../http.ts";
import { inBudget, lockedBecause } from "../../trip/db.ts";
import { savePhoto } from "../../trip/photos.ts";
import { read, write } from "../../trip/store.ts";
import { type McpCtx, type Tool, GONE, announce, errorAnswer, problem, stillHere, writeAnswer } from "../common.ts";

const GALLERY = PLACE_FIELDS.imgs.max!; // photos besides the main one
const FULL = `The gallery is full (${GALLERY} photos besides the main one). Remove one first: update_place {remove: {imgs: ["asset:<id>"]}}.`;
const TOO_LARGE = "image is larger than 1.8 MB; find a smaller version (≤1600 px)";
/** One answer for whatever is there instead of a photo: what another server says is not for the assistant to look
 *  at. */
const NO_PHOTO = "no photo there (it must be a public https address that leads to a JPEG, PNG or WebP image)";
const HOPS = 3; // times an address may lead to another one
const WAIT_MS = 20_000;
const SMALL_WAIT_MS = 8000;
/** What this server calls itself when it asks for a photo. */
const AGENT = `${BRAND.slug}/2.0 (private trip planner)`;

/* ---------- where photos may come from ---------- */
const COMMONS = "commons.wikimedia.org";
/** Whether this is one of Commons' files. Other Wikimedia projects keep files there that are not free: their paths
 *  are not /wikipedia/commons/. */
const isCommonsUrl = (url: Pick<URL, "hostname" | "pathname">) =>
  ["upload.wikimedia.org", "thumb.wikimedia.org"].includes(url.hostname) &&
  url.pathname.startsWith("/wikipedia/commons/");
/** The other sites that photos may come from. @param list the variable PHOTO_HOSTS; "*.example.net": every name
 *  under it */
const hostsFrom = (list: string | undefined) =>
  String(list || "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((host) => /^(\*\.)?([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(host));
const onList = (url: URL, hosts: string[]) =>
  hosts.some((host: string) => (host.startsWith("*.") ? url.hostname.endsWith(host.slice(1)) : url.hostname === host));
/** The name of the Commons file an address is about (the file, a thumbnail, or its page), or null. */
function commonsFile({ hostname, pathname }: URL) {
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
/** The body, never more than max bytes of it: then it throws with the message given. */
async function capped(res: Response, max: number, message: string) {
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
/** Download an image. Every address on the way is checked, not only the first. Throws with a message for the model. */
async function download(
  from: URL,
  isAllowed: (url: URL) => boolean,
  { max = LIMITS.photoBytes, wait = WAIT_MS }: { max?: number; wait?: number } = {},
) {
  const signal = AbortSignal.timeout(wait);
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
    const bytes = await capped(res, max, TOO_LARGE);
    const type = imageType(bytes);
    if (!type) throw new Error(NO_PHOTO);
    return { bytes, type };
  }
}

/** The small version for the list, 250 pixels wide as Commons makes it (the app makes its own of 256): without one, every
 *  phone would show and keep the whole photo in its place. null: it can't be had now, or the photo isn't from Commons. */
async function smallOf(photo: URL, isAllowed: (url: URL) => boolean) {
  const [, thumb, at, name] =
    /^\/wikipedia\/commons\/(thumb\/)?([0-9a-f]\/[0-9a-f]{2}\/([^/]+))/.exec(photo.pathname) || [];
  if (!name || !isCommonsUrl(photo)) return null;
  const from = new URL(photo);
  // (the last part of a thumbnail's address is "1280px-<name>", for some kinds of files with more around the name)
  const last = thumb
    ? photo.pathname
        .split("/")
        .pop()!
        .replace(/\d+px-/, "250px-")
    : `250px-${name}`;
  from.pathname = `/wikipedia/commons/thumb/${at}/${last}`;
  return download(from, isAllowed, { max: LIMITS.thumbBytes, wait: SMALL_WAIT_MS }).catch(() => null);
}

const SIGNS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };
/** Text of a small piece of HTML (Commons gives authors as links). */
const plainText = (html: string) =>
  String(html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|nbsp|#0?39);/g, (entity, name) => SIGNS[name] ?? "'")
    .replace(/\s+/g, " ")
    .trim();
/** What Commons says about a file: a size that fits a phone, who made it and the licence. null when it can't be
 *  asked now. */
async function askCommons(name: string) {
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
 * @param credit what the tool was sent
 */
async function find(asked: string, credit: any, hosts: string[]) {
  const url = httpsUrl(asked);
  const name = url && commonsFile(url);
  const isAllowed = (address: URL) => isCommonsUrl(address) || onList(address, hosts);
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
  const sent = (key: string) => (typeof credit?.[key] === "string" ? plainText(credit[key]) : "");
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

type Image = { bytes: Uint8Array; type: string };
/** Thrown inside addPhoto's transaction, so that what it did so far is undone. */
class Refused extends Error {
  failure: Failure;
  constructor(failure: Failure) {
    super(failure.error);
    this.failure = failure;
  }
}
/** Why a trip takes no photo now (lockedBecause), for the model. */
const LOCKED = {
  trip_deleted: "trip_deleted: this trip was deleted",
  read_only: "read_only: this trip can't be changed now",
};
/** The place now, and whether the photo is added to its gallery; or {why} it can't have one. Asked again after the
 *  download: the trip, the place or this assistant may be gone by then. */
function placeForPhoto(ctx: McpCtx, id: string, wantsAdd: boolean) {
  const locked = lockedBecause(ctx.db);
  if (locked) return { why: LOCKED[locked] };
  if (!stillHere(ctx)) return { why: GONE };
  const place = read(ctx.db, "places", id)?.data as any;
  if (!place) return { why: `No place with id "${id}"` };
  const add = wantsAdd && !!place.img; // a place without a main photo gets this one as its main photo
  return add && (place.imgs?.length || 0) >= GALLERY ? { why: FULL } : { add, place };
}
/** The credits of the photos a place goes on showing. (credits is one value, sent whole. Those of photos that go
 *  stay in the history.) @param shown "asset:<id>" of each */
const creditsOf = ({ credits }: any, shown: string[]) =>
  pick(isObject(credits) ? credits : {}, (photoId) => shown.includes(`asset:${photoId}`));
/** Keep a photo with its credit, note the upload in the history and put it in its place: all of it, or (when the
 *  trip is full or the place can't take it) nothing. Returns the place's write or a failure.
 *  @param o place: as it is now; url: where the photo was asked from */
function addPhoto(
  { db, actor, now }: McpCtx,
  id: string,
  {
    place,
    add,
    photo,
    small,
    url,
    credit,
  }: { place: any; add: boolean | undefined; photo: Image; small: Image | null; url: string; credit: object },
) {
  try {
    return inBudget(db, () => {
      const changes = { source: [null, url.slice(0, 200)] };
      const photoId = savePhoto(db, {
        actor,
        now,
        files: [photo, ...(small ? [{ ...small, isSmall: true }] : [])],
        changes,
      });
      const asset = `asset:${photoId}`;
      const shown = [asset, ...(add ? [place.img] : []), ...(place.imgs || [])];
      const credits = { ...creditsOf(place, shown), [photoId]: credit };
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

export const media: Record<string, Tool> = {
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
      if (refused) return errorAnswer(refused);
      let photo, small, credit;
      try {
        const found = await find(url, args.credit, hostsFrom(ctx.env?.PHOTO_HOSTS));
        photo = await download(found.from, found.isAllowed);
        small = await smallOf(found.from, found.isAllowed);
        credit = found.credit;
      } catch (e: any) {
        return errorAnswer(`Couldn't add the photo: ${e.message}`);
      }
      const { why, add, place } = placeForPhoto(ctx, id, wantsAdd);
      if (why) return errorAnswer(why);
      // from here to the end nothing waits, so no other request comes in between
      const written = addPhoto(ctx, id, { place, add, photo, small, url, credit });
      if ("error" in written) {
        const hint = written.error === "quota" ? ": the trip's space is full" : "";
        return errorAnswer(`Couldn't add the photo: ${problem(written)}${hint}`);
      }
      announce(ctx, "places", id, written);
      return writeAnswer(ctx, id, written, { more: { photo: (written as any).asset, credit } });
    },
  },
};
