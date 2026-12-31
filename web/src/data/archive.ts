// A whole trip out of the browser and into it: the zip file of lib/archive.ts, a copy of a trip as the start of another,
// and giving someone a file. The reading and writing of zips loads only when it is needed.
import type { Archive, ArchivedDoc, ImportResult } from "../../../lib/archive.ts";
import { t } from "../i18n";
import { photoIdOf } from "../lib/links";
import { localWithout } from "../lib/trip";

const lib = () => import("../../../lib/archive.ts");
type Progress = (p: { done: number; total: number }) => void;
/** A request of one trip's API, as this device. No answer in three minutes counts as lost, and lib/archive.ts asks again. */
const requestOf =
  (tripId: string) =>
  (path: string, init: RequestInit = {}) =>
    fetch(`/t/${tripId}/api/${path}`, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
      signal: AbortSignal.timeout(180_000),
    });

/** For an owner whose passkey was just checked, else the error "passkey_needed" (ui/people/sure.tsx asks for it). */
export const exportTrip = async (tripId: string, onProgress?: Progress) =>
  (await lib()).exportTrip(requestOf(tripId), { onProgress });
/** Open an exported file (openArchive in lib/archive.ts, loaded when it is first needed). */
export const openArchive = async (file: Blob) => (await lib()).openArchive(file);
/** Into an empty trip, by its owner. It can be run again after it stopped anywhere, and goes on from there. */
export const importTrip = async (tripId: string, archive: Archive, onProgress?: Progress): Promise<ImportResult> =>
  (await lib()).importTrip(requestOf(tripId), archive, { onProgress });

/* ---------- another trip from this one ---------- */
type Data = Record<string, any>;
const strip = (o: Data, fields: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !fields.includes(k)));
const STAMPS = ["updatedAt", "updatedBy"];
// Fields of a place about the people who went, or that time.
const PERSONAL = [
  ...STAMPS,
  "done",
  "booked",
  "bookedAt",
  "bookedFor",
  "bookRef",
  "day",
  "time",
  "for",
  "guests",
  "notes",
];
/** A place as it was found, without what one trip's people made of it. */
function placeAgain(p: Data): Data {
  const out: Data = strip(p, PERSONAL);
  if (out.by && !["assistant", "claude"].includes(out.by)) delete out.by;
  if (out.tr)
    out.tr = Object.fromEntries(Object.entries(out.tr as Data).map(([l, v]) => [l, strip(v || {}, ["notes"])]));
  return out;
}
const isStay = (p: Data) => p.cat === "stay" || p.cat === "trip";
/** What a copy of a trip gets: its places or not, its name and its dates. */
export type CopyOptions = { places: boolean; title: string; start?: string; end?: string };
/** An opened archive as the start of a new trip: its settings and languages, with `places` also the places as they were
 *  found. Never people, marks, stays, the trip info (flights, bookings) or the history. */
export async function copyOf(from: Archive, { places, title, start, end }: CopyOptions): Promise<Archive> {
  const docs = from.docs.flatMap((d): ArchivedDoc[] => {
    const data = d.data as Data | null;
    const fresh = (data: Data) => [{ ...d, version: 1, data }];
    if (d.deleted || !data) return [];
    if (d.col === "i18n") return fresh(strip(data, STAMPS));
    if (d.col === "places") return places && !isStay(data) ? fresh(placeAgain(data)) : [];
    if (d.col !== "trip" || d.id !== "config") return [];
    const { local, ...rest } = strip(data, [...STAMPS, "title", "start", "end", "assistant"]) as Data;
    const names = localWithout(local, { title: true }); // the old name in other languages is not this trip's
    return fresh({
      ...rest,
      title,
      ...(start ? { start } : {}),
      ...(end ? { end } : {}),
      ...(names ? { local: names } : {}),
    });
  });
  const used = new Set(
    docs
      .flatMap(({ data }) => {
        const p = data as Data;
        return [p.img, ...(Array.isArray(p.imgs) ? p.imgs : [])];
      })
      .map(photoIdOf),
  );
  const media = from.media.filter((m) => used.has(m.id.replace(/-s$/, "")));
  const { sha256 } = await lib();
  const key = await sha256(new TextEncoder().encode(JSON.stringify([docs, media.map((m) => m.id)])));
  return {
    key,
    manifest: from.manifest,
    docs,
    media,
    people: [],
    history: [],
    last: 0,
    skipped: [],
    bytes: media.reduce((s, m) => s + m.size, 0),
    photo: from.photo,
  };
}

/* ---------- words and files ---------- */
/** What went wrong with an export or import, in plain words. null: not one of its errors (or the passkey is needed). */
export function whyArchive(e: unknown): string | null {
  if ((e as Error)?.name !== "ArchiveError") return null;
  const { code, message } = e as { code: string; message: string };
  switch (code) {
    case "bad_archive":
      return t("This file can’t be used: {why}.", { why: message });
    case "offline":
      return t("The connection broke. Nothing is lost: try again and it goes on from there.");
    case "exists":
      return t("This trip already has places, or another file was begun here. Bring the file into a new, empty trip.");
    case "quota":
      return t("This is more than one trip may hold (750 MB).");
    case "trip_deleted":
      return t("This trip was deleted.");
    case "read_only":
      return t("This trip is archived, or a file is still being brought into it.");
    case "owner_only":
      return t("Only an owner of the trip can do this.");
    case "unauthorized":
      return t("You’re signed out of this trip.");
    case "passkey_needed":
      return null;
    default:
      return t("That didn’t work. Try again.");
  }
}
/** Give the person a file to download. */
export function saveFile(content: Blob | string, name: string, type = "application/octet-stream") {
  const url = URL.createObjectURL(typeof content === "string" ? new Blob([content], { type }) : content);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
/** "lisbon-2027-2027-01-31.zip" */
export const fileName = (slug: string | null | undefined, ext: string) =>
  `${slug || "trip"}-${new Date().toISOString().slice(0, 10)}.${ext}`;
