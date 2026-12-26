// When the drawn map (streets and names, base.ts) is loaded, and in which style. It is big, so it comes after the list is on
// screen, in a file of its own. Without it (no WebGL, or its file didn't load) pins and list still work.
import type L from "leaflet";
import { useApp } from "../data/store";
import { lang } from "../i18n";
import type { Look, addBaseMap } from "./base";
import { useSavedMap } from "./savedMapState";

/* ---------- light or dark ---------- */
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
/** The theme chosen for the page (<html data-theme>), else the phone's. */
const isDark = () => {
  const theme = document.documentElement.dataset.theme;
  return theme ? theme === "dark" : darkQuery.matches;
};
/** Calls back when it switches between light and dark. Returns how to stop that. */
export function onThemeChange(changed: () => void) {
  darkQuery.addEventListener("change", changed);
  const forced = new MutationObserver(changed); // <html data-theme="dark">
  forced.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => {
    forced.disconnect();
    darkQuery.removeEventListener("change", changed);
  };
}

/* ---------- loading it ---------- */
/** Whether this phone can draw the map at all. */
const canDraw = () => {
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return !!gl;
};
/** Once the page has nothing more urgent to do. */
const whenIdle = (work: () => void) => {
  if ("requestIdleCallback" in window) requestIdleCallback(work, { timeout: 1500 });
  else setTimeout(work, 300);
};
/** The trip is here. Until then nobody knows where to look, also when it can't be had now: the ground's plain colour is
 *  better than a map of the whole world. */
const isHere = (s = useApp.getState()) => s.loaded;
const currentLook = (): Look => ({ dark: isDark(), topo: useApp.getState().trip.mapStyle === "topo", lang: lang() });
/** So often it is loaded again after the connection came back. */
const RETRIES = 3;

/** Loads the drawn map as soon as the places are there, and draws it under the pins. onMissing: says whether it is missing.
 *  restyle: call it when the theme changed; the trip's map style and the language are followed here. */
export function startDrawnMap(map: L.Map, onMissing: (missing: boolean) => void) {
  let base: ReturnType<typeof addBaseMap> | null = null;
  let stopped = false;
  const restyle = () => base?.setLook(currentLook());

  const load = async (tries = 0) => {
    try {
      const drawable = canDraw();
      useSavedMap.setState({ drawable });
      if (!drawable) throw new Error("no WebGL 2"); // (before fetching a megabyte for nothing)
      const { addBaseMap } = await import("./base");
      if (stopped) return;
      base = addBaseMap(map, currentLook());
      (window as any).__gl = base.gl; // for the tests
      base.gl.once("idle", () => useSavedMap.setState({ drawn: true }));
      onMissing(false);
    } catch (e) {
      if (stopped) return;
      console.warn("map", e);
      onMissing(true);
      if (tries >= RETRIES) return;
      // Not loaded for lack of a connection: when it is back. (A phone that can't draw it fails the same way again.)
      const again = () => {
        if (!stopped) load(tries + 1);
      };
      addEventListener("online", again, { once: true });
    }
  };
  const begin = () =>
    whenIdle(() => {
      if (!stopped) load();
    });

  // Not before the places are there: on a phone's first visit both come over the same slow connection, and the map is the
  // larger one by far.
  let stopWaiting: (() => void) | null = null;
  if (isHere()) begin();
  else
    stopWaiting = useApp.subscribe((s) => {
      if (!isHere(s)) return;
      stopWaiting!();
      begin();
    });
  // The owner switched the map style, or this person the language: drawn anew at once.
  const stopFollowing = useApp.subscribe((s, was) => {
    if (s.trip !== was.trip || s.lang !== was.lang) restyle();
  });

  return {
    restyle,
    /** Before map.remove(). */
    stop() {
      stopped = true;
      stopWaiting?.();
      stopFollowing();
      base?.stop();
    },
  };
}
