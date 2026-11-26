// "Where am I": the phone's own location as a blue dot. It never leaves the phone (nothing is sent to the server; only
// "Meet here" sends one point, and only when the person taps "Where I am now" and then Share),
// and it only shows inside the trip area (TRIP.bounds). Off until you tap the button; remembered per phone.
import { create } from "zustand";
import { useApp } from "../data/store";
import { t } from "../i18n";
import { TRIP, inArea, tripCity } from "./trip";

export type Pos = { lat: number; lng: number; acc: number; at: number };
type S = { mode: "off" | "wait" | "on"; pos: Pos | null; follow: number; centred: boolean };
// follow: bump to centre the map on me · centred: the map is still where it centred (no drag since)
export const useLoc = create<S>(() => ({ mode: "off", pos: null, follow: 0, centred: false }));


const KEY = "locOn";
const remember = (on: boolean) => { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch {} };
let watch: number | null = null, centreNext = false;

function stop(msg?: string) {
  if (watch != null) navigator.geolocation.clearWatch(watch);
  watch = null; useLoc.setState({ mode: "off", pos: null, centred: false });
  if (msg) useApp.getState().toast(msg);
}

export function startLocating(centre = true) {
  if (!("geolocation" in navigator)) return useApp.getState().toast(t("This phone can’t share its location."));
  if (watch != null) return;
  centreNext = centre;
  useLoc.setState({ mode: "wait" });
  watch = navigator.geolocation.watchPosition(
    (g) => {
      const { latitude: lat, longitude: lng, accuracy: acc } = g.coords;
      if (!inArea(lat, lng)) { remember(false); return stop(TRIP.city ? t("Your location shows once you’re in {city}.", { city: tripCity() }) : t("Your location shows once you’re in the trip area.")); }
      remember(true);
      useLoc.setState((s) => ({ mode: "on", pos: { lat, lng, acc, at: Date.now() }, follow: centreNext || s.centred ? s.follow + 1 : s.follow })); // keep following while the map is on me
      centreNext = false;
    },
    (e) => {
      if (e.code === e.PERMISSION_DENIED) { remember(false); stop(t("Location is blocked. Allow it for this site in your phone’s settings.")); }
      else if (useLoc.getState().mode === "wait") stop(t("Couldn’t find your location. Try again outside."));
    },
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
  );
}

/** The button: off → start and centre; on → centre on me again, or turn off if the map is already there. */
export function locateTap() {
  const s = useLoc.getState(), centred = s.centred;
  if (s.mode === "off") return startLocating(true);
  if (s.mode === "on" && centred) { remember(false); return stop(t("Location off")); }
  if (s.pos) useLoc.setState({ follow: s.follow + 1 });
}

/** Turn it back on at start-up if it was on last time and the phone still allows it (no prompt). */
export async function resumeLocating() {
  try {
    if (localStorage.getItem(KEY) !== "1") return;
    const p = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
    if (p && p.state !== "granted") return;
    startLocating(false);
  } catch {}
}
