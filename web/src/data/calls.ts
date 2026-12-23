// What runs on demand and needs a connection: the history, "meet here" pins, the trip's settings, people, numbers and
// the interface's languages. Edits of places and the brief go through the outbox instead (sync.ts).
import { t } from "../i18n";
import { api, local } from "./here";
import { useApp } from "./store";
import { pull } from "./sync";

type Data = Record<string, unknown>;
/** Call this trip's API. Throws an Error with the server's error as `code`, its message as `detail`, and `current`. */
export async function call<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const r = await fetch(api(path), {
    method, credentials: "same-origin", cache: "no-store", body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.error) throw Object.assign(new Error(j?.message || j?.error || t("That didn’t work. Try again.")), { code: j?.error || "unavailable", detail: j?.message || null, status: r.status, current: j?.current });
  return j;
}
/** A change of a document that doesn't wait in the outbox: once, however often the request arrives. */
const once = () => ({ "x-op-id": crypto.randomUUID() });
const pulled = <T,>(j: T) => { pull().catch(() => {}); return j; };

/* ---------- history ---------- */
export type Entry = { id: number; at: number; who_id: string | null; who: string; action: string; col: string; doc_id: string; name: string; version: number; restorable: boolean; changes: Record<string, [unknown, unknown]> };
export function fetchActivity(params: Record<string, string | number | undefined>): Promise<Entry[]> {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
  return call("GET", `activity?${q}`);
}
export const restoreEntry = (entry: number) => call("POST", "restore", { entry }, once()).then(pulled);

/* ---------- "meet here" pins ---------- */
export const meet = {
  share: (lat: number, lng: number, note: string, hours: number) => call("POST", "meet", { lat, lng, note, hours }, once()).then(pulled),
  /** id: whose pin (a person's id). */
  remove: (id: string) => call("DELETE", `meet?id=${encodeURIComponent(id)}`, undefined, once()).then(pulled),
};

/* ---------- security alerts (owner) ---------- */
const secSeen = () => Number(local.get("secSeen")) || 0;
let secTop = 0;
/** Refused sign-ins since the owner last looked (the badge on the admin button). */
export async function checkSecurity() {
  try {
    const r = await fetchActivity({ kind: "access", limit: 50 });
    secTop = Math.max(secTop, r[0]?.id || 0);
    const seen = secSeen();
    useApp.setState({ secUnseen: seen ? r.filter((e) => e.action === "blocked" && e.id > seen).length : 0 });
    if (!seen && secTop) local.set("secSeen", String(secTop)); // first time: start from now
  } catch {}
}
export function markSecuritySeen(top?: number) {
  const v = Math.max(top || 0, secTop);
  if (v) local.set("secSeen", String(v));
  useApp.setState({ secUnseen: 0 });
}

/* ---------- trip settings (owner) ---------- */
/** Save trip settings: patch = merge (null removes a setting), replace = the whole settings. The server checks them; a
 *  problem comes back as an error whose message says what's wrong. */
export async function saveTripConfig(body: Data, replace = false) {
  const j = await call(replace ? "PUT" : "PATCH", "doc/trip/config", body, once());
  await pull().catch(() => {});
  return j;
}

/* ---------- people, numbers, languages ---------- */
export type Device = { id: string; created_at: number; last_seen: number | null; device: string | null; place?: string | null };
export type Stats = {
  people: { id: string; name: string; role: string; max_devices: number; devices: number; last_active: number | null }[];
  edits: { who_id: string | null; who: string; changes: number; added: number; deleted: number; last: number }[];
  places: { total: number; done: number; must: number; to_book: number; booked: number; claude: number; photos: number };
  cats: { cat: string; n: number; done: number }[];
  days: { day: string; changes: number; signins: number; blocked: number }[];
  media: { photos: number; tiles: number }; dbBytes: number | null; dbLimit: number;
};
export type Person = { id: string; name: string; role: string; lang?: string; max_devices?: number; created_at?: number; created_by?: string | null; revoked_at?: number | null; devices?: Device[] };
const one = (id: string) => `people/${encodeURIComponent(id)}`;
type Link = { link: string };
const link = (r: { join: string }): Link => ({ link: r.join });
/** For the People and Admin screens as they are now, in their words; new screens use call(). */
export const people = {
  list: () => call<Person[]>("GET", "people"),
  add: (name: string, role: string, lang: string, max_devices = 3) => call("POST", "people", { name, role, lang, max_devices }).then((r) => ({ person: r.person as Person, ...link(r) })),
  rename: (id: string, name: string) => call("PATCH", one(id), { name }),
  setRole: (id: string, role: string) => call("PATCH", one(id), { role }),
  setLang: (id: string, lang: string) => call("PATCH", one(id), { lang }),
  setMaxDevices: (id: string, max: number) => call("PATCH", one(id), { max_devices: max }),
  newLink: async (id: string, signout = false) => { if (signout) await people.signOutAll(id); return link(await call("POST", "invites", { person: id })); },
  revoke: (id: string) => call("DELETE", one(id)),
  restore: async (id: string) => { await call("POST", `${one(id)}/restore`, {}); return people.newLink(id); },
  signOutAll: (id: string) => call("POST", `${one(id)}/signout`, {}),
  signOutDevice: (id: string, device: string) => call("POST", `${one(id)}/signout`, { device }),
  lockdown: (_mine: boolean, assistants: boolean) => call<{ signedOut: number }>("POST", "admin/lockdown", { assistants }).then((r) => ({ signedOut: r.signedOut, links: [] as { id: string; name: string; role: string; link: string }[] })),
  stats: () => call("GET", "stats").then((s): Stats => ({ ...s, places: { ...s.places, claude: s.places.assistant }, media: { photos: s.photos, tiles: 0 }, dbBytes: s.bytes, dbLimit: s.limit })),
  /** keys: every English text of the interface (a file made by the build). */
  strings: async (lang: string) => {
    const [d, keys] = await Promise.all([
      call<{ lang: string; name: string | null; strings: Record<string, string> }>("GET", `admin/strings?lang=${encodeURIComponent(lang)}`),
      fetch("/i18n-keys.json").then((r) => r.json()) as Promise<string[]>,
    ]);
    return { ...d, keys };
  },
  saveStrings: (lang: string, strings: Record<string, string>, name?: string) =>
    call("POST", "admin/strings", { lang, strings, ...(name ? { name } : {}) }, once()).then((r) => { pull(true).catch(() => {}); return r; }),
};
