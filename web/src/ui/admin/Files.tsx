// Settings → Export, Import a trip, and all settings as text.
import { useVisiting } from "../../lib/roster";
import { Visiting } from "../people/Visiting";
import { useState } from "react";
import type { Archive, ImportResult } from "../../../../lib/archive.ts";
import { fileName, importTrip, saveFile } from "../../data/archive";
import { geoJson, kml, type Pin } from "../../data/geofiles";
import { HERE } from "../../data/here";
import { useApp } from "../../data/store";
import { refresh } from "../../data/sync";
import { catName, catOf, categoryColor, isStay } from "../../lib/places";
import { tripTitle } from "../../lib/trip";
import { field, locale, t as tt, tn, useT } from "../../i18n";
import { Problem, call, tripKeys } from "../people/api";
import { sure } from "../people/sure";
import { Wrong, until, useWork } from "../people/ui";
import { LinkBox } from "../people";
import { Bar } from "../home/Build";
import { copyNote } from "../home/api";
import Unfinished from "../home/Unfinished";
import { ChooseFile, Inside } from "../home/BringIn";
import { ExportTrip, inOurWords } from "../home/ExportTrip";
import type { Data } from "./merge";
import { Trouble, useAskBeforeLeaving, useFields, useSave } from "./save";

/** Settings → Export: the whole trip, or its places for another map app. */
export function ExportScreen() {
  const t = useT();
  const places = useApp((s) => s.places);
  const [stays, setStays] = useState(false);
  const list = [...places.values()].filter((p) => stays || !isStay(p));
  const withPin = list.filter((p) => p.lat != null && p.lng != null);
  const pins = (): Pin[] =>
    withPin.map((p) => {
      const color = categoryColor(p.cat);
      return {
        name: field(p, "name"),
        lat: p.lat,
        lng: p.lng,
        cat: catName(catOf(p.cat)),
        color: color.startsWith("#") ? color : undefined, // (not a colour of the app's own style)
        about: field(p, "about"),
        tips: field(p, "tips"),
        hours: field(p, "hours"),
        address: p.address,
        url: p.bookUrl,
        must: p.must,
        rating: p.rating,
      };
    });
  return (
    <>
      <h3>{t("The whole trip")}</h3>
      <ExportTrip trip={HERE} />
      <h3>{t("Places for another map app")}</h3>
      <p className="small">
        {t("Names, positions, categories, descriptions, tips and hours. No notes, bookings or people.")}
      </p>
      <label className="check">
        <input type="checkbox" checked={stays} onChange={(e) => setStays(e.target.checked)} /> {t("Also where we stay")}
      </label>
      <div className="row">
        <button
          type="button"
          className="btn"
          id="exportKml"
          disabled={!withPin.length}
          onClick={() =>
            saveFile(kml(pins(), tripTitle()), fileName(HERE.slug, "kml"), "application/vnd.google-earth.kml+xml")
          }
        >
          <bdi>{t("KML (Google Earth, My Maps)")}</bdi>
        </button>
        <button
          type="button"
          className="btn"
          id="exportGeo"
          disabled={!withPin.length}
          onClick={() => saveFile(geoJson(pins()), fileName(HERE.slug, "geojson"), "application/geo+json")}
        >
          GeoJSON
        </button>
      </div>
      <p className="small">
        {tn(withPin.length, "{n} place", "{n} places")}
        {list.length > withPin.length
          ? ` · ${tn(list.length - withPin.length, "{n} has no position and is left out", "{n} have no position and are left out")}`
          : ""}
      </p>
    </>
  );
}

/** A key for one import into this trip. until: when it ends. */
type ImportToken = { token: string; until: number };
/** Ask the server for one, with the owner's passkey. */
const askForToken = () =>
  sure(tripKeys(HERE.id), () => call<ImportToken>("POST", `/t/${HERE.id}/api/import/token`, {})).catch((e) => {
    throw e instanceof Problem && e.code === "exists"
      ? new Problem("said", tt("This trip has places already. A file can only go into an empty trip."))
      : e;
  });

/** What came in with a file. */
function Imported({ result }: { result: ImportResult }) {
  const t = useT();
  return (
    <div role="status" id="imported">
      <h3>{result.alreadyImported ? t("This file is already here") : t("Everything is in")}</h3>
      {result.alreadyImported && (
        <p>
          {t("It was brought into this trip on {when}. Nothing was sent now; these are the numbers of that day.", {
            when: new Intl.DateTimeFormat(locale(), { dateStyle: "long", timeStyle: "short" }).format(
              new Date(result.alreadyImported),
            ),
          })}
        </p>
      )}
      <p>
        {[
          tn(result.places, "{n} place", "{n} places"),
          tn(result.media, "{n} photo file", "{n} photo files"),
          tn(result.history, "{n} line of history", "{n} lines of history"),
        ].join(" · ")}
      </p>
      {!result.alreadyImported && (
        <p>
          {t("You are {name} now, the owner in the file. The others need an invitation each: Settings → People.", {
            name: result.owner.name,
          })}
        </p>
      )}
      <button type="button" className="btn primary" onClick={() => useApp.getState().setView("list")}>
        {t("Show the map")}
      </button>
    </div>
  );
}

/** Into this trip, while it is empty; or a key for scripts/import-trip.mjs, for a file that is too big for a phone. */
export function ImportTrip() {
  const t = useT();
  const visiting = useVisiting();
  const importing = useApp((s) => s.importing);
  const full = useApp((s) => s.places.size > 0) && !importing;
  const { busy, problem, run } = useWork();
  const key = useWork(); // the same, for making a key
  const [file, setFile] = useState<Archive | null>(null);
  const [photos, setPhotos] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<ImportResult | null>(null);
  const [token, setToken] = useState<ImportToken | null>(null);
  const bring = async () => {
    const r = await run(() => importTrip(HERE.id, file!, setPhotos).catch(inOurWords));
    if (r) {
      copyNote.drop(HERE.id);
      setResult(r);
      refresh();
    }
  };
  const makeToken = async () => setToken(await key.run(askForToken));
  if (visiting)
    return (
      <>
        <p>{t("Whoever brings a trip in becomes its owner, so join this trip first.")}</p>
        <Visiting />
      </>
    );
  if (result) return <Imported result={result} />;
  return (
    <>
      <p className="small">
        {t(
          "An exported trip can fill this one while it has no places. It brings its settings, places, photos and history along. If it stops half-way, choose the same file again and it goes on.",
        )}
      </p>
      {importing && !busy && <Unfinished settings />}
      {full && (
        <p className="note">
          {t(
            "This trip has places already, so only a file that was brought in here before can be checked. For another file, start a new trip.",
          )}{" "}
          <a href="/#import">{t("Bring in as a new trip")}</a>
        </p>
      )}
      <ChooseFile onFile={setFile} />
      {file && (
        <>
          <Inside file={file} />
          {busy && (
            <div role="status">
              <p>{photos.total ? t("Photos: {done} of {total}", photos) : t("Places…")}</p>
              <Bar {...photos} label={t("Photos")} />
              <p className="small">{t("Keep this page open until it is done.")}</p>
            </div>
          )}
          <Wrong text={problem} />
          <button type="button" className="btn primary" id="importGo" disabled={busy} onClick={bring}>
            {problem ? t("Try again") : t("Bring it into this trip")}
          </button>
        </>
      )}
      <details className="srcs gapped" id="importKey">
        <summary>{t("From a computer’s command line")}</summary>
        <p className="small">
          {t(
            "For very big files. Make a key here, save it in a file, and run the script of this app. The key is good for one import into this trip and nothing else.",
          )}
        </p>
        {token ? (
          <LinkBox title={t("Import key")} link={token.token} onDone={() => setToken(null)}>
            <p>{t("It works until {when}. In the app’s folder on the computer:", { when: until(token.until) })}</p>
            <code dir="ltr">node scripts/import-trip.mjs {location.origin} trip.zip key.txt</code>
          </LinkBox>
        ) : (
          <button type="button" className="btn" id="importToken" disabled={key.busy} onClick={makeToken}>
            {t("Make an import key")}
          </button>
        )}
        <Wrong text={key.problem} />
      </details>
    </>
  );
}

/** All settings as text. */
export function SettingsAsText() {
  const t = useT();
  const saving = useSave();
  const write = (data: Data) => JSON.stringify(data, null, 2);
  const { form: json, setForm: setJson, sent, answered } = useFields(() => write(saving.data));
  useAskBeforeLeaving(json !== write(saving.data));
  const save = async () => {
    let typed: unknown;
    try {
      typed = JSON.parse(json);
    } catch {
      typed = null;
    }
    if (!typed || typeof typed !== "object" || Array.isArray(typed)) {
      saving.setProblem(t("That isn’t valid JSON."));
      return;
    }
    sent();
    const data = await saving.save(typed as Data, { whole: true });
    if (data) answered(write(data));
  };
  return (
    <div className="form">
      <p className="small">
        {t("Everything in one text, for those who know what they do. It is checked before it’s saved.")}
      </p>
      <textarea
        id="cfgJson"
        dir="ltr"
        aria-label={t("Advanced: edit as JSON")}
        value={json}
        onChange={(e) => setJson(e.target.value)}
        spellCheck={false}
        autoCapitalize="none"
      />
      <Trouble saving={saving} onData={(data, over) => (over ? answered : setJson)(write(data))} />
      <div className="row">
        <button type="button" className="btn primary" disabled={saving.busy} onClick={save}>
          {t("Save all settings")}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setJson(write(saving.data));
            saving.setProblem(null);
          }}
        >
          {t("Undo my edits")}
        </button>
      </div>
    </div>
  );
}
