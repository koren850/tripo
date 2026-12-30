// The words of the history: what the server's names for actions, fields and roles are called on screen.
import { t, tk } from "../../i18n";
import { own } from "../../lib/own";
import { CATS, CROWD, SUBS, catName, niceDate, stayKind, subName } from "../../lib/places";

/** What was done, before the name of what it was done to: "changed", "gave access to". Any other action is "changed". */
export const VERB: Record<string, string> = {
  create: tk("added"),
  delete: tk("deleted"),
  upload: tk("uploaded a photo"),
  restore: tk("restored"),
  import: tk("original version of"),
  cleanup: tk("made room in"),
  archive: tk("archived"),
  reopen: tk("made active again:"),
  invite: tk("gave access to"),
  revoke: tk("removed access for"),
  "new-link": tk("made a new link for"),
  signout: tk("signed out"),
  blocked: tk("blocked a new device for"),
  signin: tk("signed in on a new device"),
  lockdown: tk("locked everything for"),
  rename: tk("renamed"),
  unrevoke: tk("brought back"),
  role: tk("changed access for"),
  joined: tk("joined with the group link:"),
  "end-link": tk("cancelled the link for"),
  passkey: tk("changed the passkeys of"),
  update: tk("changed"),
};

/** What of an entry the words are chosen by. */
type Done = { action: string; col: string; doc_id: string };
/** The trip's settings: one document, which the server has no name for. */
export const isSettings = ({ col, doc_id }: Done) => col === "trip" && doc_id === "config";
/** What was done, in English: t() translates it. */
export function verbOf(entry: Done) {
  const { col, action } = entry;
  if (isSettings(entry) && action === "create") return tk("changed"); // the first setting that was ever saved
  if (col === "comments") return action === "delete" ? tk("deleted a comment on") : tk("commented on");
  if (col !== "marks") return own(VERB, action) || tk("changed");
  return action === "delete" ? tk("no longer wants to go to") : tk("wants to go to");
}
/** Whether the verb says it all: "uploaded a photo". */
export const hasSubject = ({ action }: Done) => action !== "upload" && action !== "signin";
/** What it was done to, where that is no place and no person: "the trip’s settings". "" for those. */
export function wordFor(entry: Done) {
  if (entry.col === "people")
    return entry.doc_id === "group" ? t("the group link") : entry.doc_id === "all" ? t("everyone") : "";
  if (isSettings(entry))
    return ["cleanup", "archive", "reopen"].includes(entry.action) ? t("the trip") : t("the trip’s settings");
  return entry.doc_id === "brief" ? t("Trip info") : "";
}

/** The fields that a change lists. A field that is not here shows its own name. */
export const LABEL: Record<string, string> = {
  device: tk("device"),
  role: tk("access"),
  must: tk("recommended"),
  done: tk("been there"),
  fav: tk("♥ favourite"),
  booked: tk("booked"),
  img: tk("photo"),
  text: tk("text"),
  restoredFrom: tk("restored from"),
  name: tk("name"),
  about: tk("description"),
  tips: tk("tips"),
  hours: tk("hours"),
  notes: tk("notes"),
  address: tk("address"),
  cat: tk("category"),
  tags: tk("keywords"),
  guests: tk("who stays here"),
  tr: tk("translations"),
  lang: tk("language"),
  max_devices: tk("devices allowed"),
  links: tk("links"),
  for: tk("good for"),
  sub: tk("sub-category"),
  book: tk("book ahead"),
  bookHow: tk("how to book"),
  bookUrl: tk("booking link"),
  imgs: tk("more photos"),
  credits: tk("photo credits"),
  extra: tk("details"),
  from: tk("check-in"),
  to: tk("check-out"),
  gmaps: tk("map link"),
  lat: tk("position"),
  lng: tk("position"),
  day: tk("Day"),
  time: tk("Time"),
  bookRef: tk("Booking reference"),
  stayType: tk("Type"),
  veg: tk("For vegetarians"),
  crowd: tk("How crowded"),
  open: tk("Hours"),
  devices: tk("devices signed out"),
  // what mostly assistants fill in
  rating: tk("rating"),
  ratingCount: tk("rating"),
  ratingSrc: tk("rating"),
  status: tk("what was checked"),
  verified: tk("what was checked"),
  confidence: tk("what was checked"),
  sources: tk("what was checked"),
  note: tk("Check before you go"),
  why: tk("Why go"),
  whyFrom: tk("Why go"),
  vegDish: tk("For vegetarians"),
  crowdTimes: tk("How crowded"),
  short: tk("description"),
  reels: tk("links"),
  bookPri: tk("book ahead"),
  bookedAt: tk("booked"),
  bookedFor: tk("booked"),
  srcLang: tk("language"),
};
/** Fields that only add to another one with the same name: beside that one they aren't listed. */
export const ADDS_TO: Record<string, string[]> = {
  ratingCount: ["rating"],
  ratingSrc: ["rating", "ratingCount"],
  confidence: ["status", "verified"],
  verified: ["status"],
  sources: ["status", "verified", "confidence"],
  whyFrom: ["why"],
  crowdTimes: ["crowd"],
  bookPri: ["book"],
  bookedAt: ["booked"],
  bookedFor: ["booked", "day", "time"],
};

const VEG: Record<string, string> = {
  great: tk("Great (mostly vegetarian)"),
  ok: tk("Good options"),
  limited: tk("Little choice"),
  no: tk("Not really"),
};
const STATUS: Record<string, string> = { check: tk("Check before you go"), closed: tk("Closed"), ok: "✓" };
/** A field whose value is a word of the app's or the trip's own: what that is called on screen. null: it is shown as it is,
 *  as is the key of a category that the trip no longer has. cat: the place's category, which its sub-category belongs to. */
export function wordOf(key: string, value: unknown, cat?: string): string | null {
  if (typeof value !== "string" || !value) return null;
  switch (key) {
    case "cat":
      return Object.hasOwn(CATS, value) ? catName(value) : null;
    case "sub": {
      const holds = (c?: string) => !!c && !!own(SUBS, c)?.some(([sub]) => sub === value);
      return subName(holds(cat) ? cat : Object.keys(SUBS).find(holds), value) || null;
    }
    case "veg":
      return own(VEG, value) ? t(VEG[value]) : null;
    case "crowd":
      return own(CROWD, value) ? t(CROWD[value][0]) : null;
    case "status":
      return own(STATUS, value) ? t(STATUS[value]) : null;
    case "stayType":
      return stayKind(value);
    case "day":
    case "from":
    case "to":
      return niceDate(value);
  }
  return null;
}

/** What each role may do, for a change of access. */
export const ACCESS: Record<string, string> = {
  owner: tk("Owner"),
  member: tk("can mark places and write comments"),
  assistant: tk("assistant"),
  editor: tk("can edit"),
  viewer: tk("can only view"),
};

/** The kinds of entries to choose from, as the server knows them, and what they are called. */
export const KINDS: [string, string][] = [
  ["", tk("All")],
  ["access", tk("Access")],
  ["places", tk("Places")],
  ["deleted", tk("Deleted")],
  ["settings", tk("Settings")],
];

/** The server's name for a device that doesn't say what it is. */
const UNKNOWN_DEVICE = "Device";
/** The name of a device; "" when there is nothing to say about it. */
export const deviceText = (name: unknown) => (typeof name === "string" && name !== UNKNOWN_DEVICE ? name : "");
/** The name of a device, or the word "Device" when there is none. */
export const deviceName = (name: unknown) => deviceText(name) || t("Device");

/** What only the app itself needs, and what stands under an entry in words of its own. */
const NOT_SHOWN = ["order", "by", "restoredFrom", "undeleted"];
/** The fields that a change lists: [its key, [before, after]]. */
export function fieldsOf(entry: Done & { changes?: Record<string, unknown> }) {
  const changes = Object.entries(entry.changes || {}).filter((change): change is [string, [unknown, unknown]] =>
    Array.isArray(change[1]),
  );
  const keys = changes.map(([key]) => key);
  /** Said once: by another one with the same name (the categories, the quick filters, the position), which comes with it. */
  const isSaid = (key: string) => {
    if (!isSettings(entry))
      return (key === "lng" && keys.includes("lat")) || !!own(ADDS_TO, key)?.some((other) => keys.includes(other));
    return (key === "base" && keys.includes("categories")) || (key === "quick" && keys.includes("filters"));
  };
  return changes.filter(([key]) => !NOT_SHOWN.includes(key) && !isSaid(key));
}
