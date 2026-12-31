// What runs on demand and needs a connection: the history, "meet here" pins, the trip's settings, people, numbers and
// the interface's languages. Edits of places and the brief go through the outbox instead (edits.ts).
import { t } from "../i18n";
import { api, local } from "./here";
import { useApp } from "./store";
import { pull, refresh } from "./sync";

type Data = Record<string, unknown>;
/** Call this trip's API. Throws an Error with the server's error as `code`, its message as `detail`, and `current`. */
export async function call<T = any>(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  // Without a time limit, a button that waits for an answer would stay off for as long as a dead connection says nothing.
  const r = await fetch(api(path), {
    method,
    credentials: "same-origin",
    cache: "no-store",
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    signal: AbortSignal.timeout(60_000),
  }).catch(() => {
    throw Object.assign(new Error(t("That didn’t work. Try again.")), { code: "unavailable", detail: null });
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.error)
    throw Object.assign(new Error(j?.message || j?.error || t("That didn’t work. Try again.")), {
      code: j?.error || "unavailable",
      detail: j?.message || null,
      status: r.status,
      current: j?.current,
    });
  return j;
}
/** A change of a document that doesn't wait in the outbox: once, however often the request arrives. */
const once = () => ({ "x-op-id": crypto.randomUUID() });
/** After an answer: the catch-up brings what it changed. */
const pulled = <T>(answer: T) => {
  refresh();
  return answer;
};

/* ---------- history ---------- */
/** A row of the history (ActivityRow in lib/types.ts). */
export type Entry = {
  id: number;
  at: number;
  who_id: string | null;
  who: string;
  action: string;
  col: string;
  doc_id: string;
  name: string;
  version: number;
  restorable: boolean;
  changes: Record<string, [unknown, unknown]>;
};
/** Rows of the history, newest first. params: docs/API.md, GET activity. */
export function fetchActivity(params: Record<string, string | number | undefined>): Promise<Entry[]> {
  const q = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== "")
      .map(([k, v]) => [k, String(v)]),
  );
  return call("GET", `activity?${q}`);
}
/** Bring back the version in a row of the history. */
export const restoreEntry = (entry: number) => call("POST", "restore", { entry }, once()).then(pulled);

/** What undoing many changes does, or did (docs/API.md, GET undo). after, to: the rows of the history it is about. */
export type ManyUndone = {
  after: number;
  to: number;
  changed: number;
  deleted: number;
  added: number;
  stay: number;
  stays: { col: string; id: string; name: string }[];
};
/** Undo everything that someone changed, or everyone: what it would do, and doing it. who: a person's id, "" for everyone. */
export const undoMany = {
  look: (who: string, hours: number) =>
    call<ManyUndone>("GET", `undo?hours=${hours}${who ? `&who=${encodeURIComponent(who)}` : ""}`),
  run: (who: string, { after, to }: Pick<ManyUndone, "after" | "to">) =>
    call<ManyUndone>("POST", "undo", { ...(who ? { who } : {}), after, to }).then(pulled),
};

/* ---------- "meet here" pins ---------- */
/** "Meet here": share your pin, or remove one. */
export const meet = {
  share: (lat: number, lng: number, note: string, hours: number) =>
    call("POST", "meet", { lat, lng, note, hours }, once()).then(pulled),
  /** id: whose pin (a person's id). */
  remove: (id: string) => call("DELETE", `meet?id=${encodeURIComponent(id)}`, undefined, once()).then(pulled),
};

/* ---------- security alerts (owner) ---------- */
const secSeen = () => Number(local.get("secSeen")) || 0; // the newest row the owner has looked at
let secTop = 0; // the newest row there is
/** Refused sign-ins since the owner last looked (the badge on the admin button). */
export async function checkSecurity() {
  try {
    // Only what is new: to find 50 rows about sign-ins, the server would read much of a long history.
    const seen = secSeen();
    const rows = await fetchActivity(seen ? { kind: "access", limit: 50, after: seen } : { kind: "access", limit: 1 });
    secTop = Math.max(secTop, rows[0]?.id || 0);
    useApp.setState({ secUnseen: seen ? rows.filter((e) => e.action === "blocked" && e.id > seen).length : 0 });
    if (!seen && secTop) local.set("secSeen", String(secTop)); // first time: start from now
  } catch {}
}
/** The owner has seen the sign-ins up to this row, so the badge goes. */
export function markSecuritySeen(top?: number) {
  const newest = Math.max(top || 0, secTop);
  if (newest) local.set("secSeen", String(newest));
  useApp.setState({ secUnseen: 0 });
}

/* ---------- trip settings (owner) ---------- */
/** Save trip settings: patch = merge (null removes a setting), replace = the whole settings. base: the version the form
 *  started from. The server checks them; a problem comes back as an error whose message says what's wrong, and `code`
 *  "conflict" with `current` when someone else has changed the same setting since. */
export async function saveTripConfig(
  body: Data,
  replace = false,
  base?: number,
): Promise<{ data: Data; version: number }> {
  const j = await call(replace ? "PUT" : "PATCH", "doc/trip/config", body, {
    ...once(),
    ...(base === undefined ? {} : { "x-base-version": String(base) }),
  });
  await pull().catch(() => {});
  return j;
}

/* ---------- people, numbers, languages ---------- */
/** A device where a person is signed in. */
export type Device = {
  id: string;
  created_at: number;
  last_seen: number | null;
  device: string | null;
  place?: string | null;
};
/** The answer of GET stats. */
export type Stats = {
  people: {
    id: string;
    name: string;
    role: string;
    max_devices: number;
    devices: number;
    last_active: number | null;
  }[];
  edits: { who_id: string | null; who: string; changes: number; added: number; deleted: number; last: number }[];
  places: {
    total: number;
    done: number;
    must: number;
    to_book: number;
    booked: number;
    assistant: number;
    photos: number;
  };
  cats: { cat: string; n: number; done: number }[];
  days: { day: string; changes: number; signins: number; blocked: number }[];
  photos: number;
  bytes: number;
  limit: number;
  importing?: boolean; // an import has begun and not finished: until then nothing can be changed
};
/** The answer of GET attention: what a trip's owner should look at. */
export type Attention = {
  outside: { id: string; name: string }[];
  late: { id: string; name: string }[];
  refused: { id: string; name: string }[];
  deleted: { id: string; name: string; n: number }[];
  onePasskey: boolean;
  bytes: number;
  limit: number;
};
/** A person as GET people shows them to an owner, as far as these screens need it. */
export type Person = {
  id: string;
  name: string;
  role: string;
  lang?: string;
  max_devices?: number;
  created_at?: number;
  created_by?: string | null;
  revoked_at?: number | null;
  devices?: Device[];
};
/** For Admin's devices, numbers and languages, and the history. The People screen has its own (ui/people/api.ts). */
export const people = {
  list: () => call<Person[]>("GET", "people"),
  signOutDevice: (id: string, device: string) => call("POST", `people/${encodeURIComponent(id)}/signout`, { device }),
  stats: () => call<Stats>("GET", "stats"),
  attention: () => call<Attention>("GET", "attention"),
  setStatus: (status: "active" | "archived") => call("POST", "status", { status }),
  freeSpace: () => call<{ freed: number }>("POST", "admin/free-space", {}),
  /** keys: every English text of the interface (a file made by the build). */
  strings: async (lang: string) => {
    const [d, keys] = await Promise.all([
      call<{ lang: string; name: string | null; strings: Record<string, string> }>(
        "GET",
        `admin/strings?lang=${encodeURIComponent(lang)}`,
      ),
      fetch("/i18n-keys.json").then((r) => r.json()) as Promise<string[]>,
    ]);
    return { ...d, keys };
  },
  saveStrings: (lang: string, strings: Record<string, string>, name?: string) =>
    call("POST", "admin/strings", { lang, strings, ...(name ? { name } : {}) }, once()).then((r) => {
      pull(true).catch(() => {});
      return r;
    }),
};
