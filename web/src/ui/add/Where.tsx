// Where a place is, in one tap: search for it, paste a map link (or coordinates) into the same box, "I'm here", or "Pick on the map".
// Only a search and a short link need a connection; the outside search is asked when the person presses Search, or
// “Add … as a new place” after a search of the list, never while they type. The finding itself is in useFindPlace.ts.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useApp } from "../../data/store";
import { GEOCODER } from "../../../../lib/geo.ts";
import type { Found } from "../../lib/geocode";
import { walkingDistance, distanceText, type Place } from "../../lib/places";
import { siteOf } from "../../lib/links";
import { inArea } from "../../lib/trip";
import { t as tt, textDir, tn, useT } from "../../i18n";
import { fromText, useFrom } from "../list/from";
import { Icon, named } from "../icons";
import { DropPin, type At } from "./DropPin";
import { Progress } from "./parts";
import { useFindPlace, type Chosen } from "./useFindPlace";

/** Whether the phone has a connection, as far as it knows. */
function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const look = () => setOnline(navigator.onLine);
    addEventListener("online", look);
    addEventListener("offline", look);
    return () => {
      removeEventListener("online", look);
      removeEventListener("offline", look);
    };
  }, []);
  return online;
}
/** A point as a place without a name, for what is worked out from places. */
const spotOf = (p: At) => ({ name: "", cat: "", ...p }) as Place;
/** How far it is, in words ("" when that says nothing). */
const away = (p: At) => distanceText(walkingDistance(spotOf(p)));
const outside = (p: At) => !inArea(p.lat, p.lng);

/** The line under the search box when there is nothing else to say: how many results, or that there is no connection. */
function searchStatus(results: { asked: string; found: Found[] } | null, online: boolean) {
  if (results?.found.length) return tn(results.found.length, "{n} result", "{n} results");
  if (results) return tt("Nothing found for “{q}”. Try fewer words, or use “Pick on the map”.", { q: results.asked });
  return online ? "" : tt("No connection: search has to wait. “I’m here” and “Pick on the map” work.");
}

/** What a search found, to choose from. */
function Results({ found, onChoose }: { found: Found[]; onChoose: (result: Found) => void }) {
  const t = useT();
  return (
    <>
      <ul className="found" id="f-found">
        {found.map((result, i) => (
          <li key={i}>
            <button type="button" onClick={() => onChoose(result)}>
              <b>{result.name}</b>
              <span>{[result.address, outside(result) ? "" : away(result)].filter(Boolean).join(" · ")}</span>
              {outside(result) && <span className="badge b-check">{t("Outside the trip’s map")}</span>}
            </button>
          </li>
        ))}
      </ul>
      <p className="small">
        {t("Results from {host}, data © OpenStreetMap contributors", { host: new URL(GEOCODER.url).host })}
      </p>
    </>
  );
}

/** The chosen point, or that there is none yet. */
function Spot({
  at,
  label,
  address,
  hidden,
  box,
}: {
  at: At | null;
  label: string;
  address?: string;
  hidden: boolean;
  box: RefObject<HTMLDivElement | null>; // it gets the focus when a point was chosen
}) {
  const t = useT();
  const from = useFrom();
  return (
    <div className={`spot${at ? " set" : ""}`} hidden={hidden} ref={box} tabIndex={-1}>
      <Icon n={at ? "check" : "pin"} size={20} />
      {at ? (
        <div>
          {label && <b>{label}</b>}
          {address && address !== label && <span>{address}</span>}
          <span id="f-ll">
            {t("Pin at {ll}", { ll: `${at.lat.toFixed(5)}, ${at.lng.toFixed(5)}` })}
            {!outside(at) && away(at) ? ` · ${fromText(t, spotOf(at), from)}` : ""}
          </span>
          {outside(at) && <span className="badge b-check">{t("Outside the trip’s map")}</span>}
        </div>
      ) : (
        <div>
          <span id="f-ll">{t("No pin yet")}</span>
        </div>
      )}
    </div>
  );
}

/** The most links of a place (PLACE_FIELDS in lib/place-fields.ts). */
const MAX_LINKS = 20;
/** The links that were pasted here, each with a way to take it out again. */
function Pages({ urls, onRemove }: { urls: string[]; onRemove: (url: string) => void }) {
  const t = useT();
  if (!urls.length) return null;
  return (
    <ul className="pages" id="f-pages">
      {urls.map((url) => (
        <li key={url}>
          <bdi title={url}>{siteOf(url)}</bdi>
          <button type="button" {...named(`${t("Remove")}: ${siteOf(url)}`)} onClick={() => onRemove(url)}>
            <Icon n="close" size={14} sw={2.4} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Say where a place is: search, a link, here, or a point on the map. */
export function Where({
  at,
  label,
  address,
  links,
  setLinks,
  hasName,
  sought,
  onPick,
  onName,
  children,
}: {
  at: At | null;
  label: string;
  address?: string;
  links: string[]; // the pages about the place: a pasted link that isn't a map's is one of them
  setLinks: (change: (links: string[]) => string[]) => void;
  hasName: boolean;
  sought?: string; // see useFindPlace
  onPick: (c: Chosen) => void;
  onName: (name: string) => void; // a link that names a place but not its position
  children?: ReactNode; // shown under the chosen point
}) {
  const t = useT();
  const online = useOnline();
  const [dropping, setDropping] = useState(false);
  const chosenEl = useRef<HTMLDivElement>(null);
  const dropEl = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const [pasted, setPasted] = useState<string[]>([]);
  const find = useFindPlace({
    onPick: (chosen) => {
      onPick(chosen);
      requestAnimationFrame(() => chosenEl.current?.focus({ preventScroll: true }));
    },
    onName,
    onPage: (url) => {
      if (!links.includes(url) && links.length >= MAX_LINKS) return null;
      setLinks((now) => (now.includes(url) ? now : [...now.filter(Boolean), url]));
      setPasted((now) => (now.includes(url) ? now : [...now, url]));
      box.current?.focus();
      return hasName ? tt("Link saved.") : `${tt("Link saved.")} ${tt("What is the place called?")}`;
    },
    hasName,
    isSet: !!at,
    sought,
  });
  const { busy, msg, results } = find;
  const hasResults = !!results?.found.length;

  const drop = () => {
    find.stop();
    setDropping(true);
  };
  const dropped = () => {
    setDropping(false);
    useApp.setState({ snap: 2 });
  };

  return (
    <div className="where" role="group" aria-label={t("Location")}>
      <label htmlFor="f-where">{t("Find it, or paste a map link")}</label>
      <div className="findrow">
        <input
          id="f-where"
          ref={box}
          dir={textDir(find.q)}
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={2000}
          value={find.q}
          placeholder={t("Name or address")}
          aria-describedby="f-where-msg"
          onChange={(e) => find.type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              find.submit();
            }
          }}
        />
        <button type="button" className="btn" id="f-search" aria-busy={busy === "search"} onClick={find.submit}>
          <Icon n="search" size={18} />
          <span>{busy === "search" ? t("Searching…") : t("Search")}</span>
        </button>
      </div>
      <div className="ways">
        <button type="button" className="btn" id="f-here" aria-busy={busy === "here"} onClick={find.here}>
          <Icon n="locate" size={18} />
          {t("I’m here")}
        </button>
        <button type="button" className="btn" id="f-pick" ref={dropEl} onClick={drop}>
          <Icon n="pin" size={18} />
          {t("Pick on the map")}
        </button>
      </div>
      <Progress id="f-where-msg" text={msg?.text || searchStatus(results, online)} failed={msg?.failed} />
      <Pages
        urls={pasted.filter((url) => links.includes(url))}
        onRemove={(url) => {
          setLinks((now) => now.filter((link) => link !== url));
          find.stop();
          box.current?.focus();
        }}
      />
      {hasResults && (
        <Results found={results.found} onChoose={(result) => find.choose({ ...result, label: result.name })} />
      )}
      <Spot at={at} label={label} address={address} hidden={!at && hasResults} box={chosenEl} />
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
            find.choose({ ...p, label: tt("Point on the map") });
          }}
        />
      )}
    </div>
  );
}
