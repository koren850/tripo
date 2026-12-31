// What the home screen asks the server, and what this phone remembers of its trips for a start without a connection.
import { wipeDeleted } from "../../data/deleted-trips";
import { copyDb, known, markOut, myTrips, remember, type MyTrip } from "../../data/here";
import { hasDb } from "../../data/idb";
import { savedMap } from "../../map/offline";
import { t } from "../../i18n";
import type { CopyOptions } from "../../data/archive";
import { Problem, call } from "../people/api";

/** A trip as the site's host sees it. */
export type SiteTrip = {
  id: string;
  slug: string;
  name: string;
  status: string;
  created_at?: number; // not in a list that was remembered
  deleted_at: number | null;
} & Look;
/** How a trip looks in a list: of the site's trips, as far as they have told it. */
export type Look = Pick<MyTrip, "city" | "start" | "end" | "color" | "preset" | "local">;
export const lookOf = ({ city, start, end, color, preset, local }: Look): Look => ({
  city,
  start,
  end,
  color,
  preset,
  local,
});
export { TRASH_DAYS } from "./when";
/** The answer to making a trip. join: its owner's invitation. */
export type Made = { id: string; slug: string; join: string; expires_at: number };

const late = (e: unknown) => {
  throw e instanceof Problem && e.code === "trip_deleted"
    ? new Problem("said", t("It’s too late: this trip’s 30 days are over and it is being erased."))
    : e;
};
/** For the host, with a checked passkey. Deleting asks for it again: wrap it in sure(hostKeys, …). */
export const site = {
  trips: () => call<{ trips: SiteTrip[] }>("GET", "/api/trips").then((r) => r.trips),
  /** lang: the first language of the trip and its owner, English when left out. */
  create: (
    trip: { name: string; owner: string; slug?: string; lang?: string; config: Record<string, unknown> },
    op: string,
  ) => call<Made>("POST", "/api/trips", trip, { "x-op-id": op }),
  setStatus: (id: string, status: "active" | "archived") => call("PATCH", `/api/trips/${id}`, { status }).catch(late),
  remove: (id: string) => call("DELETE", `/api/trips/${id}`),
};
/* The request id of the trip being made. Asked again for the same trip (the answer got lost, the page was reloaded), the
   server finds the trip it made by it and answers with a new invitation, instead of making a second one. */
const MAKING = "tm-making";
/** The id of the request that makes this trip: the same one when it is asked again. */
export function makingId(trip: object): string {
  const what = JSON.stringify(trip);
  try {
    const m = JSON.parse(sessionStorage.getItem(MAKING) || "null");
    if (m?.what === what && m.op) return m.op;
  } catch {}
  const op = crypto.randomUUID();
  try {
    sessionStorage.setItem(MAKING, JSON.stringify({ what, op }));
  } catch {}
  return op;
}
/** It arrived: the next trip gets another id. */
export const madeIt = () => {
  try {
    sessionStorage.removeItem(MAKING);
  } catch {}
};
/** Use an invitation on this device, as the button on its page does. */
export async function joinHere(link: string) {
  let r: Response;
  // Not followed: the answer sends to the trip's page, which isn't wanted here. The sign-in has arrived with it.
  try {
    r = await fetch(new URL(link).pathname, {
      method: "POST",
      body: new URLSearchParams(),
      credentials: "same-origin",
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Problem("offline");
  }
  if (r.type !== "opaqueredirect" && !r.ok) throw new Problem("unavailable");
}

/* ---------- the trips of this phone ---------- */
/** offline: this phone has the trip's places, and maybe its map. */
export type HomeTrip = MyTrip & { offline?: { copy: boolean; map: boolean } };
const CARD = (id: string) => `tm.${id}.card`; // goes with everything else of the trip (forget in data/here.ts)
const saved = (id: string): Partial<MyTrip> => {
  try {
    const c = JSON.parse(localStorage.getItem(CARD(id)) || "{}");
    return c && typeof c === "object" ? c : {};
  } catch {
    return {};
  }
};
/** Note whether the host only looks at this trip here: it is not one of their own then (tripsHere). */
export const noteVisit = (id: string, visiting: boolean) => {
  try {
    localStorage.setItem(CARD(id), JSON.stringify({ ...saved(id), visiting }));
  } catch {}
};
/** Remembers what this device noted of a trip. The answer puts it back, for a visit that leaves nothing here. */
export function noteOf(id: string) {
  const was = localStorage.getItem(CARD(id));
  return () => (was === null ? localStorage.removeItem(CARD(id)) : localStorage.setItem(CARD(id), was));
}
/** What is known here without asking anyone. */
export const tripsHere = (): HomeTrip[] =>
  Object.entries(known()).flatMap(([id, k]) => {
    const card = saved(id);
    return k.slug && !k.out && !card.visiting
      ? [{ status: "active", ...card, id, slug: k.slug, name: k.name || k.slug }]
      : [];
  });

/** Add to each trip what this phone has of it: a copy, a saved map. */
async function offlineOf(list: MyTrip[]): Promise<HomeTrip[]> {
  return Promise.all(
    list.map(async (x) => ({
      ...x,
      offline: {
        copy: await hasDb(copyDb(x.id)).catch(() => false),
        map: (await savedMap(x.id).catch(() => null))?.state === "saved",
      },
    })),
  );
}
/** online false: no answer, so these are the ones this phone has kept. */
export async function loadTrips(): Promise<{ online: boolean; trips: HomeTrip[] }> {
  const mine = await myTrips();
  if (!mine) return { online: false, trips: await offlineOf(tripsHere()) };
  const here = known();
  const out: MyTrip[] = [];
  for (const x of mine) {
    if (x.status === "deleted") {
      wipeDeleted(x.id); // (not waited for: the list is more urgent than cleaning up)
      continue;
    }
    if (x.status === "unavailable") {
      const k = here[x.id];
      out.push({ ...saved(x.id), id: x.id, slug: k?.slug || null, name: k?.name, status: "unavailable" });
      continue;
    }
    if (!x.slug) continue;
    remember(x.id, x.slug, x.name);
    out.push(x);
  }
  markOut(mine.map((x) => x.id));
  const trips = await offlineOf(out);
  for (const x of trips)
    if (x.status !== "unavailable" && known()[x.id])
      try {
        const { city, start, end, color, preset, local, role, person, status, visiting, offline } = x;
        localStorage.setItem(
          CARD(x.id),
          JSON.stringify({ city, start, end, color, preset, local, role, person, status, visiting, offline }),
        );
      } catch {}
  return { online: true, trips };
}
/** Someone went straight from "/" to their only trip, as this device remembers it: whether that still holds, for the next
 *  time. Nothing on the screen changes. */
export async function checkOnlyTrip() {
  await loadTrips();
  await call("GET", "/api/host").catch(() => {}); // (its answer is remembered: remembered.ts)
}
/** Which trip a new one is a copy of, until all of it has arrived: a copy that stopped can then be finished
 *  (Unfinished.tsx). */
export type CopyFrom = CopyOptions & { id: string };
/** Write down, read and forget which trip is being copied into this one. */
export const copyNote = {
  set: (id: string, from: CopyFrom) => {
    try {
      localStorage.setItem(`tm.${id}.copy`, JSON.stringify(from));
    } catch {}
  },
  get: (id: string): CopyFrom | null => {
    try {
      const c = JSON.parse(localStorage.getItem(`tm.${id}.copy`) || "null");
      return c?.id ? c : null;
    } catch {
      return null;
    }
  },
  drop: (id: string) => {
    try {
      localStorage.removeItem(`tm.${id}.copy`);
    } catch {}
  },
};
/** An owner gives up an import that stopped: the trip is as it was before it, and takes edits again. */
export const cancelImport = (id: string) => call("POST", `/t/${id}/api/import`, { step: "cancel" });
/** The trip was made on this phone: its list shows the first steps (Checklist.tsx). */
export const markNew = (id: string) => {
  try {
    localStorage.setItem(`tm.${id}.start`, "1");
  } catch {}
};
