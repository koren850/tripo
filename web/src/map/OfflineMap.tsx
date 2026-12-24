// "Save the map for offline": the button on the map with the size, progress, and a way to stop, go on and remove; and who
// made the map (which must always be readable on it). Saving starts only when the person asks.
import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { useApp } from "../data/store";
import { useBackStep } from "../lib/nav";
import { useWide } from "../lib/layout";
import { lang, t, tk, useT } from "../i18n";
import { Icon } from "../ui/icons";
import { holdDraft } from "../lib/editing";
import {
  SaveError,
  covers,
  planAreas,
  removeMap,
  saveArea,
  savedMap,
  type Area,
  type Progress,
  type Saved,
} from "./offline";
import { CREDITS, OFFLINE_RULES } from "./provider";

type SavedMap = { saved: Saved | null; progress: Progress | null; error: string | null; drawn: boolean };
/** What this phone has saved of the trip's map, and a save that is running (it goes on when the panel is closed).
 *  drawn: the map has been on screen once, which makes the size a better guess. */
export const useSavedMap = create<SavedMap>(() => ({ saved: null, progress: null, error: null, drawn: false }));
let looks = 0;
/** Look again what is saved. Only the last look counts: one from before "Remove" may answer after it. */
const reload = async () => {
  const mine = ++looks;
  const saved = await savedMap();
  if (mine === looks) useSavedMap.setState({ saved });
};

/** The save that is under way. */
let running: { stop: AbortController; done: Promise<void> } | null = null;
/** Why it didn't work, in words. */
const WHY: Record<SaveError["code"], string> = {
  too_big: tk("This trip’s area is too big to save. The owner can choose a smaller one in the settings."),
  busy: tk("Another tab is saving a map. Wait until it is done."),
  no_space: tk("This phone has no room left for the map."),
  offline: tk("The connection broke. What was saved so far is kept: try again to go on."),
  refused: tk("The map service didn’t send the whole map. What was saved so far is kept: try again later to go on."),
  unsupported: tk("This browser can’t save the map."),
  removed: "", // the person did that, or signed out: nothing to say
};
/** Starts saving. */
function start(area: Area) {
  if (running) return;
  const stop = new AbortController();
  const release = holdDraft(); // a new version of the app must not break this off
  // Ask the browser not to clear it when the phone runs low on space (it may say no; the map is saved all the same).
  navigator.storage?.persist?.().catch(() => {});
  useSavedMap.setState({ error: null, progress: { done: 0, total: area.tiles, bytes: 0 } });
  const done = saveArea(
    area,
    (progress) => {
      if (!stop.signal.aborted) useSavedMap.setState({ progress });
    },
    stop.signal,
    lang(),
  )
    .then(
      () => useApp.getState().toast(t("The map is saved on this phone")),
      (e) => {
        if (stop.signal.aborted || (e instanceof SaveError && e.code === "removed")) return;
        if (!(e instanceof SaveError)) console.warn("saving the map", e);
        useSavedMap.setState({ error: WHY[e instanceof SaveError ? e.code : "offline"] });
      },
    )
    .then(reload)
    .finally(() => {
      running = null;
      release();
      useSavedMap.setState({ progress: null });
      useApp.setState({}); // (sw-register.ts waits for it)
    });
  running = { stop, done };
}
/** Stops a save, and deletes what is there. */
async function remove() {
  running?.stop.abort();
  await running?.done; // or a file under way would bring the cache back
  await removeMap();
  useSavedMap.setState({ error: null });
  await reload();
}

const mb = (bytes: number) => t("{n} MB", { n: Math.max(1, Math.round(bytes / 1e6)) });
const tooBig = (a: Area) => a.tiles > OFFLINE_RULES.maxTiles;
const percent = (p: Progress) => Math.min(99, Math.floor((100 * p.done) / p.total));

/** The state in words, and what can be done about it. Also usable on its own, on another screen. */
export function OfflinePanel({ area }: { area: Area }) {
  const t = useT();
  const { saved, progress, error } = useSavedMap();
  const big = tooBig(area);
  const moved = saved?.state === "saved" && !covers(saved, area);
  const save = (label: string) => (
    <button className="btn primary" id="mapSave" onClick={() => start(area)}>
      {label}
    </button>
  );
  return (
    <div className="offpanel" id="offPanel">
      <b>{t("Offline map")}</b>
      {progress ? (
        <>
          <p role="status">
            {t("Saving… {p}%", { p: percent(progress) })} · {mb(progress.bytes)}
          </p>
          <progress max={100} value={percent(progress)} aria-label={t("Saving the map")} />
          <p className="small">{t("Keep the app open until it is done.")}</p>
          <button className="btn" id="mapStop" onClick={() => running?.stop.abort()}>
            {t("Stop")}
          </button>
        </>
      ) : (
        <>
          {!saved && !big && (
            <p>
              {t("Save the map of the trip’s area on this phone, so that it works with no connection. About {size}.", {
                size: mb(area.estBytes),
              })}
            </p>
          )}
          {saved?.state === "saved" && (
            <p>
              {t("Saved on this phone")} · {mb(saved.bytes)}
            </p>
          )}
          {saved?.state === "saved" && !saved.full && (
            <p className="small">
              {t("The area reached the limit of {size}, so its edges show less detail.", {
                size: mb(OFFLINE_RULES.maxBytes),
              })}
            </p>
          )}
          {moved && <p>{t("The trip’s area has changed since.")}</p>}
          {saved?.state === "partial" && (
            <p>{t("Only a part of the map is saved ({size}).", { size: mb(saved.bytes) })}</p>
          )}
          {big && (!saved || moved || saved.state === "partial") && <p>{t(WHY.too_big)}</p>}
          {error && !(big && !saved) && (
            <p className="offerr" role="alert">
              {t(error)}
            </p>
          )}
          <div className="row">
            {!saved && !big && save(t("Save"))}
            {saved?.state === "partial" && !big && save(t("Continue"))}
            {moved && !big && save(t("Update"))}
            {saved && (
              <button className="btn" id="mapRemove" onClick={() => remove()}>
                {t("Remove")}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** What the button says. "": the map is saved and up to date, which a tick shows. */
function buttonLabel(progress: Progress | null, saved: Saved | null, fine: boolean) {
  if (progress) return `${percent(progress)}%`;
  if (fine) return "";
  return saved ? t("Update offline map") : t("Save map offline");
}
/** The button and who made the map: at the foot of the map, just above the sheet (on a wide screen: beside the list). */
export default function MapFoot() {
  const t = useT();
  const places = useApp((s) => s.places);
  const trip = useApp((s) => s.trip);
  const loaded = useApp((s) => s.loaded);
  const { saved, progress, drawn } = useSavedMap();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    reload();
  }, []);
  const wide = useWide();
  const seen = useApp((s) => s.view === "list" && (wide || s.snap < 2)); // (else a screen lies over it, and that closes first)
  const area = useMemo(() => planAreas(places.values(), trip)[0], [places, trip, drawn, open]);
  const can = loaded && area && OFFLINE_RULES.allowed && "caches" in window;
  useBackStep(!!can && open && seen, () => setOpen(false));
  const fine = saved?.state === "saved" && covers(saved, area ?? { ...saved, estBytes: 0 });
  const label = buttonLabel(progress, saved, fine);
  return (
    <div
      className="mapfoot"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      {can && open && <OfflinePanel area={area} />}
      {can && (
        <button
          className={`offbtn${fine && !progress ? " ok" : ""}`}
          id="offBtn"
          aria-expanded={open}
          aria-label={label ? undefined : t("Offline map: saved")}
          onClick={() => {
            if (!open) reload();
            setOpen(!open);
          }}
        >
          <Icon n="map" size={18} />
          {fine && !progress && <Icon n="check" size={16} sw={3} />}
          {label && <span>{label}</span>}
          {!saved && !progress && !tooBig(area) && (
            <small>
              <bdi>{mb(area.estBytes)}</bdi>
            </small>
          )}
        </button>
      )}
      <div className="mapcredits" dir="ltr">
        {CREDITS.map((c) => (
          <span key={c.name}>
            {c.before}
            <a href={c.url} target="_blank" rel="noopener noreferrer">
              {c.name}
            </a>
          </span>
        ))}
      </div>
    </div>
  );
}
