// A link to one place: /<slug>/#place/<id>. The part after # stays in the browser, and the page behind it asks for a
// sign-in like the rest of the trip, so the link shows nothing to anyone else.
import { useEffect, useState } from "react";
import { HERE } from "../data/here";
import { useApp } from "../data/store";
import { t } from "../i18n";
import { gmapsUrl, hasPos, isStay } from "./places";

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
  // (Not one that the app put there while the trip was open: after signing out nothing of the trip stays on the phone.)
  if (id && location.hash !== written)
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

/** What goes along with the link: someone who isn't on the trip can do nothing with that one, but with these. Not for a stay:
 *  where somebody sleeps is for the people of the trip. */
function wordsFor(id: string, name: string) {
  const p = useApp.getState().places.get(id);
  if (!p || isStay(p)) return undefined;
  const lines = [
    name,
    p.address,
    hasPos(p) && gmapsUrl(p),
    "",
    t("On our trip map (only for the people of the trip):"),
  ];
  return lines.filter((line) => typeof line === "string").join("\n");
}
/** The phone's own share sheet, or else the link is copied. */
export async function sharePlace(id: string, name: string) {
  const url = placeLink(id);
  const { toast } = useApp.getState();
  if (navigator.share)
    try {
      await navigator.share({ title: name, text: wordsFor(id, name), url });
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

/* While a place is open the address names it, so that loading the page again comes back to it, and copying the address
   shares it. It stands only in the entry that the phone's Back button takes away (useBackButton in App.tsx): the list's own
   entry stays clean. */
let written = ""; // the part after # that we put there
/** The address for what is open now. Only for a history entry that is written with it at once. */
export function addressNow() {
  const { view, sel } = useApp.getState();
  written = view === "detail" && sel ? MARK + encodeURIComponent(sel) : "";
  return location.pathname + location.search + written;
}
/** The address follows what is open. A link that somebody just followed (or #settings) is left for whoever reads it. */
export function writeAddress() {
  const { hash } = location;
  if (hash && hash !== written) return;
  const next = addressNow();
  if (hash !== written) history.replaceState(history.state, "", next);
}
/** No place in this entry's address, whoever put it there. */
export function cleanAddress() {
  written = "";
  if (placeIn(location.hash)) history.replaceState(history.state, "", location.pathname + location.search);
}

let linked: string | null = null;
/** The place that a link asks for and that isn't open yet. */
export const linkedPlace = () => linked;

/** Opens the place the address names, once it is here. A form that is open comes first. */
export function usePlaceLink() {
  const [want, setWant] = useState(() => {
    const kept = keptPlace();
    return placeIn(location.hash) || kept;
  });
  linked = want;
  const there = useApp((s) => !!want && s.places.has(want));
  const asked = useApp((s) => s.lastSync > 0);
  const busy = useApp((s) => s.view === "form");
  useEffect(() => {
    const on = () => {
      const id = placeIn(location.hash);
      if (id && location.hash !== written) setWant(id); // (what we wrote is open already)
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    if (!want || busy || !(there || asked)) return;
    cleanAddress();
    linked = null;
    setWant(null);
    const s = useApp.getState();
    if (there) s.openDetail(want);
    else s.toast(t("That place isn’t on this map any more."));
  }, [want, there, asked, busy]);
}
