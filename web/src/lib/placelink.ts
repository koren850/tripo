// A link to one place: /<slug>/#place/<id>. The part after # stays in the browser, and the page behind it asks for a
// sign-in like the rest of the trip, so the link shows nothing to anyone else.
import { useEffect, useState } from "react";
import { HERE } from "../data/here";
import { useApp } from "../data/store";
import { t } from "../i18n";

const MARK = "#place/";
/** The address that opens one place. */
export const placeLink = (id: string) => `${location.origin}/${HERE.slug}/${MARK}${encodeURIComponent(id)}`;
/** The place that the part after # names, or null. */
export function placeIn(hash: string): string | null {
  if (!hash.startsWith(MARK)) return null;
  try {
    return decodeURIComponent(hash.slice(MARK.length)) || null;
  } catch {
    return null;
  }
}

/* Someone who isn't in yet and opens such a link has to sign in first, often with an invitation, whose own link leads to
   the trip and not to the place. So the place is remembered here for a day, and opened once they are in. */
const KEPT = "tm.place";
const DAY = 86_400_000;
const slugHere = () => location.pathname.split("/")[1]?.toLowerCase() || "";
/** Remember the place in the address, for after signing in. */
export function keepPlaceLink() {
  const id = placeIn(location.hash);
  if (id)
    try {
      localStorage.setItem(KEPT, JSON.stringify({ slug: slugHere(), id, at: Date.now() }));
    } catch {}
}
/** The remembered place of this trip, once. */
function keptPlace(): string | null {
  try {
    const k = JSON.parse(localStorage.getItem(KEPT) || "null");
    if (!k) return null;
    const isFresh = Date.now() - k.at < DAY;
    const isOurs = k.slug === slugHere();
    if (isFresh && !isOurs) return null; // it waits for its own trip
    localStorage.removeItem(KEPT);
    return isFresh && typeof k.id === "string" ? k.id : null;
  } catch {
    return null;
  }
}

/** The phone's own share sheet, or else the link is copied. */
export async function sharePlace(id: string, name: string) {
  const url = placeLink(id);
  const { toast } = useApp.getState();
  if (navigator.share)
    try {
      await navigator.share({ title: name, url });
      return;
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
    }
  try {
    await navigator.clipboard.writeText(url);
    toast(t("Link copied. It opens for the people of this trip."));
  } catch {
    toast(url);
  }
}

/** Opens the place the address names, once it is here, and takes it out of the address. A form that is open comes first. */
export function usePlaceLink() {
  const [want, setWant] = useState(() => {
    const kept = keptPlace();
    return placeIn(location.hash) || kept;
  });
  const there = useApp((s) => !!want && s.places.has(want));
  const asked = useApp((s) => s.lastSync > 0);
  const busy = useApp((s) => s.view === "form");
  useEffect(() => {
    const on = () => {
      const id = placeIn(location.hash);
      if (id) setWant(id);
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    if (!want || busy || !(there || asked)) return;
    history.replaceState(history.state, "", location.pathname + location.search);
    setWant(null);
    const s = useApp.getState();
    if (there) s.openDetail(want);
    else s.toast(t("That place isn’t on this map any more."));
  }, [want, there, asked, busy]);
}
