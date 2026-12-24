// Where a place is, in one tap: search for it, paste a map link (or coordinates) into the same box, "Here", or "Drop pin".
// Only a search and a short link need a connection; the outside search is asked when the person presses Search, never
// while they type.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../../data/store";
import { call } from "../../data/sync";
import { GEOCODER } from "../../../../lib/geo.js";
import { GeocodeError, search, type Found } from "../../lib/geocode";
import { walk, walkTxt, type Place } from "../../lib/places";
import { TRIP, inArea } from "../../lib/trip";
import { t as tt, tn, useT } from "../../i18n";
import { fromText, useFrom } from "../list/from";
import { Icon } from "../icons";
import { DropPin, type At } from "./DropPin";
import { isLink, readLink, shortLink } from "./link";

/** What was chosen. label: how, when it has no name of its own. */
export type Chosen = At & { name?: string; address?: string; tag?: string; label: string };

/** Whether the phone has a connection, as far as it knows. */
export function useOnline() {
  const [on, set] = useState(navigator.onLine);
  useEffect(() => {
    const look = () => set(navigator.onLine);
    addEventListener("online", look);
    addEventListener("offline", look);
    return () => {
      removeEventListener("online", look);
      removeEventListener("offline", look);
    };
  }, []);
  return on;
}
/** Results near the trip first (its middle, never where the phone is); a trip without an area has none. */
const near = () => (TRIP.bounds[1][1] - TRIP.bounds[0][1] < 60 ? TRIP.center : undefined);
const spotOf = (p: At) => ({ name: "", cat: "", ...p }) as Place;
const away = (p: At) => walkTxt(walk(spotOf(p)));

/** Say where a place is: search, a link, here, or a point on the map. */
export function Where({
  at,
  label,
  address,
  onPick,
  onName,
  children,
}: {
  at: At | null;
  label: string;
  address?: string;
  onPick: (c: Chosen) => void;
  onName: (name: string) => void; // a link that names a place but not its position
  children?: ReactNode; // shown under the chosen point
}) {
  const t = useT();
  const online = useOnline();
  const from = useFrom();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [asked, setAsked] = useState("");
  const [busy, setBusy] = useState<"" | "search" | "link" | "here">("");
  const [msg, setMsg] = useState<{ text: string; wrong?: boolean } | null>(null);
  const [dropping, setDropping] = useState(false);
  const turn = useRef(0); // the last question: an answer to an earlier one is not shown any more
  const chosenEl = useRef<HTMLDivElement>(null);
  const dropEl = useRef<HTMLButtonElement>(null);
  useEffect(
    () => () => {
      turn.current = -1;
    },
    [],
  );

  const choose = (c: Chosen, say?: string) => {
    turn.current++;
    setBusy("");
    setFound(null);
    setQ("");
    setMsg(say ? { text: say } : null);
    onPick({ ...c, lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) }); // (a tenth of a metre)
    requestAnimationFrame(() => chosenEl.current?.focus({ preventScroll: true }));
  };
  const wrong = (text: string) => setMsg({ text, wrong: true });

  const link = async (text: string) => {
    const url = shortLink(text);
    let r = readLink(text);
    if (!r.at && url) {
      if (!navigator.onLine)
        return wrong(tt("Opening a short link needs a connection. “Here” and “Drop pin” work without one."));
      const my = ++turn.current;
      setBusy("link");
      setMsg({ text: tt("Opening the link…") });
      try {
        r = readLink((await call<{ url: string }>("POST", "resolve-link", { url })).url);
      } catch {
        if (my === turn.current) {
          setBusy("");
          wrong(tt("That link didn’t open. Open it in a browser and copy the long address, or use “Drop pin”."));
        }
        return;
      }
      if (my !== turn.current) return;
      setBusy("");
    }
    if (r.at) return choose({ ...r.at, name: r.name || undefined, label: r.name || tt("From the link") });
    if (r.name) {
      onName(r.name);
      setQ(r.name);
      return setMsg({ text: tt("The link has a name but no position. Search for it, or use “Drop pin”.") });
    }
    wrong(tt("No pin in that link. Open it in a browser and copy the long address, or use “Drop pin”."));
  };
  const typed = (v: string) => {
    setQ(v);
    setMsg(null);
    if (busy !== "here") {
      turn.current++;
      setBusy("");
    }
    // Pasted: nobody types a link, and a half-typed one must not be opened letter by letter.
    if (v.length - q.length > 5 && (isLink(v) || readLink(v).at)) link(v);
  };
  const go = async () => {
    const words = q.trim();
    if (busy === "search") return;
    if (isLink(words) || readLink(words).at) return link(words);
    if (words.length < 2) return wrong(tt("Type a name or an address first."));
    if (!navigator.onLine) return wrong(tt("Search needs a connection. “Here” and “Drop pin” work without one."));
    const my = ++turn.current;
    setBusy("search");
    setMsg(null);
    setFound(null);
    try {
      const list = await search(words, near());
      if (my !== turn.current) return;
      setFound(list);
      setAsked(words);
    } catch (e) {
      if (my !== turn.current) return;
      const code = e instanceof GeocodeError ? e.code : "failed";
      wrong(
        code === "offline"
          ? tt("Search needs a connection. “Here” and “Drop pin” work without one.")
          : code === "busy"
            ? tt("The search service is busy. Try again in a minute, or use “Drop pin”.")
            : tt("The search didn’t answer. Try again, or use “Drop pin”."),
      );
    }
    setBusy("");
  };
  const here = () => {
    if (!("geolocation" in navigator)) return wrong(tt("This phone can’t share its location."));
    const my = ++turn.current;
    setBusy("here");
    setFound(null);
    setMsg({ text: tt("Finding you…") });
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        if (my !== turn.current) return;
        choose(
          { lat: c.latitude, lng: c.longitude, label: tt("Where you are now") },
          c.accuracy > 60
            ? tt("Your phone is only sure to about {n} m. Move the pin if it’s off.", {
                n: Math.round(c.accuracy / 10) * 10,
              })
            : undefined,
        );
      },
      (e) => {
        if (my !== turn.current) return;
        setBusy("");
        wrong(
          e.code === e.PERMISSION_DENIED
            ? tt("Location is blocked. Allow it for this site in your phone’s settings, or use “Drop pin”.")
            : tt("Couldn’t find your location. Try again outside, or use “Drop pin”."),
        );
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 20_000 },
    );
  };
  const drop = () => {
    turn.current++;
    setBusy("");
    setMsg(null);
    setDropping(true);
  };
  const dropped = () => {
    setDropping(false);
    useApp.setState({ snap: 2 });
  };

  const outside = (p: At) => !inArea(p.lat, p.lng);
  return (
    <div className="where" role="group" aria-label={t("Location")}>
      <label htmlFor="f-where">{t("Find it, or paste a map link")}</label>
      <div className="findrow">
        <input
          id="f-where"
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={2000}
          value={q}
          placeholder={t("Name, address or link")}
          aria-describedby="f-where-msg"
          onChange={(e) => typed(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              go();
            }
          }}
        />
        <button type="button" className="btn" id="f-search" aria-busy={busy === "search"} onClick={go}>
          <Icon n="search" size={18} />
          {busy === "search" ? t("Searching…") : t("Search")}
        </button>
      </div>
      <div className="ways">
        <button type="button" className="btn" id="f-here" aria-busy={busy === "here"} onClick={here}>
          <Icon n="locate" size={18} />
          {t("Here")}
        </button>
        <button type="button" className="btn" id="f-pick" ref={dropEl} onClick={drop}>
          <Icon n="pin" size={18} />
          {t("Drop pin")}
        </button>
      </div>
      <p id="f-where-msg" role="status" className={`say${msg?.wrong ? " wrong" : ""}`}>
        {msg?.text ||
          (found
            ? found.length
              ? tn(found.length, "{n} result", "{n} results")
              : t("Nothing found for “{q}”. Try fewer words, or use “Drop pin”.", { q: asked })
            : !online
              ? t("No connection: search has to wait. “Here” and “Drop pin” work.")
              : "")}
      </p>
      {found && found.length > 0 && (
        <>
          <ul className="found" id="f-found">
            {found.map((r, i) => (
              <li key={i}>
                <button type="button" onClick={() => choose({ ...r, label: r.name })}>
                  <b>{r.name}</b>
                  <span>{[r.address, outside(r) ? "" : away(r)].filter(Boolean).join(" · ")}</span>
                  {outside(r) && <span className="badge b-check">{t("Outside the trip’s map")}</span>}
                </button>
              </li>
            ))}
          </ul>
          <p className="small">
            {t("Results from {host}, data © OpenStreetMap contributors", { host: new URL(GEOCODER.url).host })}
          </p>
        </>
      )}
      <div className={`spot${at ? " set" : ""}`} hidden={!at && !!found?.length} ref={chosenEl} tabIndex={-1}>
        <Icon n={at ? "check" : "pin"} size={20} />
        <div>
          {at && label && <b>{label}</b>}
          {at && address && address !== label && <span>{address}</span>}
          <span id="f-ll">
            {at ? (
              <>
                {t("Pin at {ll}", { ll: `${at.lat.toFixed(5)}, ${at.lng.toFixed(5)}` })}
                {!outside(at) && away(at) ? ` · ${fromText(t, spotOf(at), from)}` : ""}
              </>
            ) : (
              t("No pin yet")
            )}
          </span>
          {at && outside(at) && <span className="badge b-check">{t("Outside the trip’s map")}</span>}
        </div>
      </div>
      {children}
      {dropping && (
        <DropPin
          at={at}
          onCancel={() => {
            dropped();
            dropEl.current?.focus({ preventScroll: true });
          }}
          onDone={(p) => {
            dropped();
            choose({ ...p, label: tt("Point on the map") });
          }}
        />
      )}
    </div>
  );
}
