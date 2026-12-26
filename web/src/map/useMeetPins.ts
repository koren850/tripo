// "Meet here" pins: who, and how long ago, in the person's colour; a tap opens the meeting point. Expired ones go (checked every
// minute).
import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { useApp, type Meet } from "../data/store";
import { t, useLangKey } from "../i18n";
import { ago } from "../lib/ago";
import { personColor } from "../lib/places";
import { nameOf, useRoster } from "../lib/roster";
import { labelWidth, opens, type Drawn } from "./markers";
import type { Fixed, MapParts } from "./parts";

/** The pin of ui/icons.tsx, filled: it stands on the map, and its tip is on the spot. */
const PIN =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s-7.5-6.5-7.5-12.3a7.5 7.5 0 0 1 15 0C19.5 15.5 12 22 12 22z"/><circle cx="12" cy="9.7" r="2.8"/></svg>';
/** The look of such a pin. named: with room for a name above it. */
export const meetIcon = (color: string, named = false) =>
  L.divIcon({
    className: "",
    html: `<div class="meetpin" style="--pc:${color}">${PIN}${named ? '<span dir="auto"></span>' : ""}</div>`,
    iconSize: [36, 44],
    iconAnchor: [18, 40],
  });
/** The words above it, and what a screen reader says. They change with every minute, the pin stays. */
function label({ marker }: Drawn, text: string) {
  const el = marker.getElement();
  if (!el || marker.options.title === text) return;
  marker.options.title = el.title = text;
  const above = el.querySelector(".meetpin span");
  if (above) above.textContent = text; // text, never HTML
  el.setAttribute("aria-label", `${t("Meet here")}: ${text}`);
}
/** The pin of someone who shares where to meet; pressing it opens the details. */
function addMeetPin(map: L.Map, meet: Meet) {
  const icon = meetIcon(personColor(meet.id), true);
  const marker = L.marker([meet.lat, meet.lng], { icon, zIndexOffset: 1200, keyboard: true }).addTo(map);
  opens(marker, () => useApp.getState().openMeet(meet.id));
  return marker;
}

/** What a pin keeps free: its head, and the label above it. */
const fixedBy = ({ marker }: Drawn): Fixed => ({
  at: marker.getLatLng(),
  r: 17,
  dy: -22,
  label: labelWidth(String(marker.options.title)),
  labelY: -60,
});

/** Draws them again when one is new, changed or expired. */
export function useMeetPins(parts: MapParts) {
  const meets = useApp((s) => s.meets);
  const people = useRoster();
  const langKey = useLangKey();
  const drawn = useRef(new Map<string, Drawn>()).current;
  const [minute, setMinute] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setMinute((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const now = Date.now();
    const live = new Set<string>();
    for (const meet of meets) {
      if (meet.until <= now) continue;
      live.add(meet.id);
      const who = nameOf(meet.id) || "";
      const key = [meet.lat, meet.lng, langKey].join();
      let pin = drawn.get(meet.id);
      if (pin?.key !== key) {
        pin?.marker.remove();
        pin = { marker: addMeetPin(parts.map, meet), key };
        drawn.set(meet.id, pin);
      }
      label(pin, `${who} · ${ago(meet.at)}`);
    }
    for (const [id, { marker }] of drawn)
      if (!live.has(id)) {
        marker.remove();
        drawn.delete(id);
      }
    if (!parts.meetFixed.length && !drawn.size) return;
    parts.meetFixed = [...drawn.values()].map(fixedBy);
    parts.pinLayer.paint();
  }, [meets, minute, people, langKey]);
}
