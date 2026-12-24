// "Where am I": the phone's own location as a blue dot. It never leaves the phone (nothing is sent to the server; only
// "Meet here" sends one point, and only when the person taps "Where I am now" and then Share),
// and it only shows inside the trip area (TRIP.bounds). Off until you tap the button; remembered per phone.
import { create } from "zustand";
import { useApp } from "../data/store";
import { local } from "../data/here";
import { t } from "../i18n";
import { TRIP, inArea, tripCity } from "./trip";
import { PHONE } from "./places";

/** Where the phone is. acc: how exact, in metres. at: when. old: the phone has lost it since. */
export type Pos = { lat: number; lng: number; acc: number; at: number; old?: boolean };
type At = { lat: number; lng: number };
// mode "wait": the phone is asked and there is nothing to show, because it hasn't answered yet or is outside the trip's area
type S = { mode: "off" | "wait" | "on"; pos: Pos | null; from: At | null; follow: number; centred: boolean };
// from: where distances and "Nearest" start (pos, moved only after a real walk) · follow: bump to centre the map on me · centred: the map stays on me (until something else moves it)
export const useLoc = create<S>(() => ({ mode: "off", pos: null, from: null, follow: 0, centred: false }));

// GPS readings wobble: the list only re-sorts after this many metres.
const RESORT_M = 75;
/** Known less exactly than this (metres), a position says nothing about what is near: a phone that shares only its rough
 *  position is off by kilometres. */
export const ROUGH_M = 1000;
const metres = (a: At, b: At) =>
  111_320 * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180));
function measureFrom(at: At | null) {
  const was = useLoc.getState().from;
  if (at && was && metres(was, at) < RESORT_M) return;
  PHONE.at = at; // before the state change: whatever re-renders must already measure from here
  useLoc.setState({ from: at });
}

const KEY = "locOn";
const remember = (on: boolean) => local.set(KEY, on ? "1" : "0");
let watch: number | null = null;
let centreNext = false;
let inside = false; // it was in the trip's area since it was switched on

function stop(msg?: string) {
  if (watch != null) navigator.geolocation.clearWatch(watch);
  watch = null;
  centreNext = inside = false;
  useLoc.setState({ mode: "off", pos: null, centred: false });
  measureFrom(null);
  if (msg) useApp.getState().toast(msg);
}

/** The person moved the map or opened a place while the phone still looked: the dot will show, but the map stays with them. */
export const letGo = () => {
  centreNext = false;
};

const outside = () =>
  TRIP.city
    ? t("Your location shows once you’re in {city}.", { city: tripCity() })
    : t("Your location shows once you’re in the trip area.");
// The trip got its area, or another one, while the location shows: what counted as inside may be far away.
useApp.subscribe((s, was) => {
  const { pos } = useLoc.getState();
  if (s.trip !== was.trip && pos && !inArea(pos.lat, pos.lng)) {
    remember(false);
    stop(outside());
  }
});

/** Ask the phone where it is, and keep following it. centre: move the map there once. */
export function startLocating(centre = true) {
  if (!("geolocation" in navigator)) return useApp.getState().toast(t("This phone can’t share its location."));
  if (watch != null) return;
  centreNext = centre;
  useLoc.setState({ mode: "wait" });
  watch = navigator.geolocation.watchPosition(
    (g) => {
      const { latitude: lat, longitude: lng, accuracy: acc } = g.coords;
      if (!inArea(lat, lng)) {
        // Phones often begin with a rough guess, kilometres off: if it may as well be inside, a better one decides.
        const off = acc > ROUGH_M ? acc / 111_320 : 0;
        const wide = off / Math.cos((lat * Math.PI) / 180);
        const [[s, w], [n, e]] = TRIP.bounds;
        if (
          off &&
          inArea(lat, lng, [
            [s - off, w - wide],
            [n + off, e + wide],
          ])
        )
          return;
        if (!inside) {
          remember(false);
          return stop(outside());
        }
        // A day trip out of the area, or one wrong reading: the dot goes, and comes back by itself.
        if (useLoc.getState().mode === "on") {
          useLoc.setState({ mode: "wait", pos: null, centred: false });
          measureFrom(null);
          useApp.getState().toast(outside());
        }
        return;
      }
      inside = true;
      remember(true);
      useLoc.setState((s) => ({
        mode: "on",
        pos: { lat, lng, acc, at: Date.now() },
        ...(centreNext || s.centred ? { centred: true, follow: s.follow + 1 } : {}),
      })); // keep following while the map is on me
      centreNext = false;
      if (acc <= ROUGH_M) measureFrom({ lat, lng });
    },
    (e) => {
      if (e.code === e.PERMISSION_DENIED) {
        remember(false);
        stop(t("Location is blocked. Allow it for this site in your phone’s settings."));
      } else if (!inside) stop(t("Couldn’t find your location. Try again outside."));
      else useLoc.setState((s) => (s.pos ? { pos: { ...s.pos, old: true } } : {}));
    },
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
  );
}

/** The button: off → start and centre; waiting → off, or (it looks by itself since the app opened) centre once it is found;
 *  on → centre on me again, or turn off if the map is already there. */
export function locateTap() {
  const s = useLoc.getState();
  const centred = s.centred;
  if (s.mode === "off") return startLocating(true);
  if (s.mode === "wait" && !centreNext && !inside) {
    centreNext = true;
    return;
  }
  if (s.mode === "wait" || centred) {
    remember(false);
    return stop(t("Location off"));
  }
  if (s.pos) useLoc.setState({ centred: true, follow: s.follow + 1 });
}

/** Turn it back on at start-up if it was on last time and the phone still allows it (no prompt). */
export async function resumeLocating() {
  try {
    if (local.get(KEY) !== "1") return;
    const p = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
    if (p && p.state !== "granted") return;
    startLocating(false);
  } catch {}
}
