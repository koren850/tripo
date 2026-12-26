// What this phone has saved of the trip's map, and saving, stopping and removing it. The panel (OfflinePanel.tsx) and the
// button on the map (MapFoot.tsx) show it; the files themselves are offline.ts. Saving starts only when the person asks.
import { useMemo } from "react";
import { create } from "zustand";
import { local } from "../data/here";
import { laterIsNow } from "../data/later";
import { useApp } from "../data/store";
import { lang, t, tk } from "../i18n";
import { holdDraft } from "../lib/editing";
import { SaveError, planAreas, removeMap, saveArea, savedMap, type Area, type Progress, type Saved } from "./offline";
import { OFFLINE_RULES } from "./provider";

type SavedMap = {
  saved: Saved | null;
  progress: Progress | null; // of a save that is running; it goes on when the panel is closed
  error: string | null; // why the last one didn't work, in English (a key for t)
  looked: boolean; // it is known whether there is one
  drawable: boolean | null; // whether this phone can draw the map at all; null: not known yet
  dismissed: boolean; // the button on the map was closed: from then on it is in the menu
  drawn: boolean; // the map has been on screen once, which makes the size a better guess
  opens: boolean | null; // whether the app itself opens without a connection; null: not known yet
};
/** What this phone has saved of the trip's map, and a save that is running. */
export const useSavedMap = create<SavedMap>(() => ({
  saved: null,
  progress: null,
  error: null,
  looked: false,
  drawable: null,
  dismissed: false,
  drawn: false,
  opens: null,
}));

/* ---------- what there is ---------- */
let looks = 0;
/** Look again what is saved. Only the last look counts: one from before "Remove" may answer after it. */
export async function lookAgain() {
  const mine = ++looks;
  const saved = await savedMap();
  if (mine === looks) useSavedMap.setState({ saved, looked: true, dismissed: local.get(DISMISSED) === "1" });
}
const DISMISSED = "offlineOff";
/** The button on the map is closed, for this trip on this phone. */
export function dismissButton() {
  local.set(DISMISSED, "1");
  useSavedMap.setState({ dismissed: true });
}

/** The part of the map that this phone could save; nothing when it can't, or while there is none. */
export function useOfflineArea(): Area | undefined {
  const places = useApp((s) => s.places);
  const trip = useApp((s) => s.trip);
  const loaded = useApp((s) => s.loaded);
  const drawn = useSavedMap((s) => s.drawn); // (its size is guessed better then)
  const drawable = useSavedMap((s) => s.drawable !== false || !!s.saved);
  const area = useMemo(() => planAreas(places.values(), trip)[0], [places, trip, drawn]);
  return loaded && drawable && OFFLINE_RULES.allowed && "caches" in window ? area : undefined;
}
/** Opens the panel of the offline map, from the menu (MapFoot.tsx). */
export const OPEN_PANEL = "map:offline";

const pageLoaded = () =>
  new Promise<void>((done) => {
    if (document.readyState === "complete") done();
    else addEventListener("load", () => done(), { once: true });
  });
/** So long the service worker may take to be there after the page has loaded. */
const WORKER_TRIES = 12;
const WORKER_WAIT_MS = 500;
/** Without a service worker (a browser inside another app, some private windows) the page itself can't open without a
 *  connection, and a saved map would be of no use. */
async function appOpensOffline() {
  const workers = navigator.serviceWorker;
  if (!workers) return false;
  await pageLoaded();
  laterIsNow(); // it is registered then (main.tsx), if that was still ahead
  for (let i = 0; i < WORKER_TRIES; i++) {
    if (workers.controller || (await workers.getRegistration().catch(() => undefined))) return true;
    await new Promise((go) => setTimeout(go, WORKER_WAIT_MS));
  }
  return false;
}
let asking = false;
/** Find out whether the app opens without a connection. Asked again each time until the answer is yes. */
export async function askWhetherAppOpens() {
  if (asking || useSavedMap.getState().opens) return;
  asking = true;
  const opens = await appOpensOffline();
  asking = false;
  useSavedMap.setState({ opens });
}

/** An iPhone or iPad with the app open in the browser. The app on its home screen keeps files of its own, so a map saved in
 *  the browser would not be found there. */
export const inIosBrowser = () => {
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  const fromHomeScreen =
    (navigator as { standalone?: boolean }).standalone === true || matchMedia("(display-mode: standalone)").matches;
  return ios && !fromHomeScreen;
};

/* ---------- saving and removing ---------- */
/** Why it didn't work, in words. */
const WHY: Record<SaveError["code"], string> = {
  too_big: tk("This trip’s area is too big to save. The owner can choose a smaller one in the settings."),
  busy: tk("Another tab is saving a map. Wait until it is done."),
  no_space: tk("This device has no room left for the map."),
  offline: tk("The connection broke. What was saved so far is kept: try again to go on."),
  refused: tk("The map service didn’t send the whole map. What was saved so far is kept: try again later to go on."),
  unsupported: tk("This browser can’t save the map."),
  removed: "", // the person did that, or signed out: nothing to say
};
const UNKNOWN = tk("Something went wrong while saving the map. What was saved so far is kept: try again to go on.");
/** The area is over the limit of the map service. */
export const TOO_BIG = WHY.too_big;

/** The save that is under way. */
let running: { stop: AbortController; done: Promise<void> } | null = null;
/** Saves an area. */
export function startSaving(area: Area) {
  if (running) return;
  const stop = new AbortController();
  const release = holdDraft(); // a new version of the app must not break this off
  // Ask the browser not to clear it when the phone runs low on space (it may say no; the map is saved all the same).
  navigator.storage?.persist?.().catch(() => {});
  useSavedMap.setState({ error: null, progress: { done: 0, total: area.tiles, bytes: 0 } });
  const show = (progress: Progress) => {
    if (!stop.signal.aborted) useSavedMap.setState({ progress });
  };
  const saved = () => useApp.getState().toast(t("The map is saved on this device"));
  const failed = (e: unknown) => {
    const why = e instanceof SaveError ? e.code : null;
    if (stop.signal.aborted || why === "removed") return;
    if (!why) console.warn("saving the map", e);
    useSavedMap.setState({ error: why ? WHY[why] : UNKNOWN });
  };
  const over = () => {
    running = null;
    release();
    useSavedMap.setState({ progress: null });
    useApp.setState({}); // (sw-register.ts waits for it)
  };
  const done = saveArea(area, show, stop.signal, lang()).then(saved, failed).then(lookAgain).finally(over);
  running = { stop, done };
}
/** Stops the save that is under way. What it has so far stays. */
export const stopSaving = () => running?.stop.abort();
/** Stops a save, and deletes what is there. */
export async function removeSaved() {
  running?.stop.abort();
  await running?.done; // or a file under way would bring the cache back
  await removeMap();
  useSavedMap.setState({ error: null });
  await lookAgain();
}

/* ---------- how big it will be ---------- */
const sizes = new Map<string, number>(); // by area, as it was first said
/** The size of an area. null until the map has been drawn: before that it is a guess that is often far off. Once said, it
 *  stays the same. */
export function useSize(area: Area | undefined) {
  const drawn = useSavedMap((s) => s.drawn);
  return area && drawn ? sizeOf(area) : null;
}
/** The same for any area, once the map has been drawn (`drawn`): wherever a size is said, it is this one. */
export function sizeOf(area: Pick<Area, "bounds" | "estBytes">) {
  const key = JSON.stringify(area.bounds);
  if (!sizes.has(key)) sizes.set(key, area.estBytes);
  return sizes.get(key)!;
}

/* ---------- in words ---------- */
/** A size: "12 MB". */
export const mb = (bytes: number) => t("{n} MB", { n: Math.max(1, Math.round(bytes / 1e6)) });
/** Whether an area is over the limit of the map service. */
export const tooBig = (area: Area) => area.tiles > OFFLINE_RULES.maxTiles;
/** How far a save is. (100 is for when it is done.) */
export const percent = (p: Progress) => Math.min(99, Math.floor((100 * p.done) / p.total));
