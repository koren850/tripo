// Finding where a place is, for Where.tsx: a search, a pasted link, or where the phone is. Each of them is a question whose
// answer takes a while; the person may have gone on by then, so only the answer to the last question counts.
import { useEffect, useRef, useState } from "react";
import { call } from "../../data/sync";
import { t } from "../../i18n";
import { GeocodeError, search, type Found } from "../../lib/geocode";
import { TRIP } from "../../lib/trip";
import type { At } from "./DropPin";
import { isLink, pageIn, readLink, shortLink } from "./link";

/** What was chosen. label: how, when it has no name of its own. */
export type Chosen = At & { name?: string; address?: string; tag?: string; label: string };

/** Results near the trip first (its middle, never where the phone is); a trip without an area has none. */
const near = () => (TRIP.bounds[1][1] - TRIP.bounds[0][1] < 60 ? TRIP.center : undefined);
/** To a tenth of a metre. */
const rounded = (degrees: number) => Number(degrees.toFixed(6));

/** Why a search found no answer, in words. */
function searchProblem(e: unknown) {
  const code = e instanceof GeocodeError ? e.code : "failed";
  if (code === "offline") return t("Search needs a connection. “I’m here” and “Pick on the map” work without one.");
  if (code === "busy") return t("The search service is busy. Try again in a minute, or use “Pick on the map”.");
  return t("The search didn’t answer. Try again, or use “Pick on the map”.");
}

/** Which question was the last one. */
function useQuestions() {
  const last = useRef(0);
  const drop = () => {
    last.current++;
  };
  useEffect(() => drop, []); // the form was left
  return {
    /** A new question. Call what it gives when the answer is there: whether that answer still counts. */
    ask: () => {
      const mine = ++last.current;
      return () => mine === last.current;
    },
    /** The answer to the last question isn't wanted any more. */
    drop,
  };
}

/** onPick: a point was found or chosen. onName: a link names a place, but not its position. onPage: a link to a page about
 *  it; it answers what to say, or null when there is no room for it. hasName: the place has a name already. isSet: there is a
 *  point already. sought: what the list was searched for before "Add … as a new place" was pressed: it is searched for at
 *  once. */
export function useFindPlace({
  onPick,
  onName,
  onPage,
  hasName,
  isSet,
  sought = "",
}: {
  onPick: (chosen: Chosen) => void;
  onName: (name: string) => void;
  onPage: (url: string) => string | null;
  hasName: boolean;
  isSet: boolean;
  sought?: string;
}) {
  const [q, setQ] = useState(sought); // what is in the box
  const [results, setResults] = useState<{ asked: string; found: Found[] } | null>(null);
  const [busy, setBusy] = useState<"" | "search" | "link" | "here">("");
  const [msg, setMsg] = useState<{ text: string; failed?: boolean } | null>(null);
  const questions = useQuestions();
  const latest = useRef({ q, hasName }); // (a position comes later than the drawing that asked for it)
  latest.current = { q, hasName };
  const fail = (text: string) => setMsg({ text, failed: true });

  /** A point was found or chosen. note: something to know about it. */
  const choose = (point: Chosen, note?: string) => {
    // A point has no name of its own: what was typed to search for it is one, as long as the place has none.
    const typed = latest.current.q.trim();
    const isName = !latest.current.hasName && /\p{L}/u.test(typed) && !isLink(typed) && !readLink(typed).at;
    const chosen = point.name || !isName ? point : { ...point, name: typed };
    questions.drop();
    setBusy("");
    setResults(null);
    setQ("");
    setMsg(note ? { text: note } : null);
    onPick({ ...chosen, lat: rounded(chosen.lat), lng: rounded(chosen.lng) });
  };

  /** Read a pasted link. A short one says nothing by itself: the server is asked where it leads. */
  const openLink = async (text: string) => {
    const short = shortLink(text);
    let read = readLink(text);
    const page = read.at ? "" : pageIn(text);
    const said = page && onPage(page);
    if (said) {
      setQ("");
      setResults(null);
      return setMsg({ text: said });
    }
    if (!read.at && short) {
      if (!navigator.onLine)
        return fail(t("Opening a short link needs a connection. “I’m here” and “Pick on the map” work without one."));
      const counts = questions.ask();
      setBusy("link");
      setMsg({ text: t("Opening the link…") });
      const long = await call<{ url: string }>("POST", "resolve-link", { url: short }).catch(() => null);
      if (!counts()) return;
      setBusy("");
      if (!long)
        return fail(
          t("That link didn’t open. Open it in a browser and copy the long address, or use “Pick on the map”."),
        );
      read = readLink(long.url);
    }
    if (read.at) return choose({ ...read.at, name: read.name || undefined, label: read.name || t("From the link") });
    if (read.name) {
      onName(read.name);
      setQ(read.name);
      return setMsg({ text: t("The link has a name but no position. Search for it, or use “Pick on the map”.") });
    }
    fail(t("No pin in that link. Open it in a browser and copy the long address, or use “Pick on the map”."));
  };

  /** Something was typed or pasted into the box. */
  const type = (text: string) => {
    setQ(text);
    setMsg(null);
    if (busy !== "here") {
      questions.drop();
      setBusy("");
    }
    // Pasted: nobody types a link, and a half-typed one must not be opened letter by letter.
    if (text.length - q.length > 5 && (isLink(text) || readLink(text).at)) openLink(text);
  };

  /** Search was pressed. */
  const submit = async () => {
    const words = q.trim();
    if (busy === "search" || busy === "link") return; // (a pasted link is read at once)
    if (!words && isSet) return setMsg(null); // nothing is missing
    if (isLink(words) || readLink(words).at) return openLink(words);
    if (words.length < 2) return fail(t("Type a name or an address first."));
    if (!navigator.onLine)
      return fail(t("Search needs a connection. “I’m here” and “Pick on the map” work without one."));
    const counts = questions.ask();
    setBusy("search");
    setMsg(null);
    setResults(null);
    try {
      const found = await search(words, near());
      if (!counts()) return;
      setResults({ asked: words, found });
    } catch (e) {
      if (!counts()) return;
      fail(searchProblem(e));
    }
    setBusy("");
  };

  useEffect(() => {
    if (sought.trim().length > 1 && navigator.onLine) submit();
  }, []);

  /** Where the phone is now. */
  const here = () => {
    if (!("geolocation" in navigator)) return fail(t("This device can’t share its location."));
    const counts = questions.ask();
    setBusy("here");
    setResults(null);
    setMsg({ text: t("Finding you…") });
    const found = ({ coords }: GeolocationPosition) => {
      if (!counts()) return;
      const metres = Math.round(coords.accuracy / 10) * 10;
      choose(
        { lat: coords.latitude, lng: coords.longitude, label: t("Where you are now") },
        coords.accuracy > 60
          ? t("Your device is only sure to about {n} m. Move the pin if it’s off.", { n: metres })
          : undefined,
      );
    };
    const failed = (e: GeolocationPositionError) => {
      if (!counts()) return;
      setBusy("");
      fail(
        e.code === e.PERMISSION_DENIED
          ? t("Location is blocked. Allow it for this site in your device’s settings, or use “Pick on the map”.")
          : t("Couldn’t find your location. Try again outside, or use “Pick on the map”."),
      );
    };
    const options = { enableHighAccuracy: true, timeout: 15_000, maximumAge: 20_000 };
    navigator.geolocation.getCurrentPosition(found, failed, options);
  };

  /** The person goes another way (Pick on the map): nothing that is still on its way counts. */
  const stop = () => {
    questions.drop();
    setBusy("");
    setMsg(null);
  };
  return { q, type, submit, here, stop, choose, busy, msg, results };
}
