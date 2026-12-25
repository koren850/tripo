// "Offline map": what is saved, how big it would be, how far a save is, and the buttons for it. It opens over the button on
// the map (MapFoot.tsx), and stands on the owner's screen for the trip's area.
import { useEffect, useLayoutEffect, useRef } from "react";
import { local } from "../data/here";
import { useApp } from "../data/store";
import { useT } from "../i18n";
import { FadesAway } from "../lib/motion";
import { useIsOnline } from "../ui/bits";
import { covers, type Area, type Progress } from "./offline";
import { OFFLINE_RULES } from "./provider";
import {
  TOO_BIG,
  askWhetherAppOpens,
  inIosBrowser,
  mb,
  percent,
  removeSaved,
  startSaving,
  stopSaving,
  tooBig,
  useSavedMap,
  useSize,
} from "./savedMapState";

/** The panel's title, which gets the focus when it opens. */
export const PANEL_TITLE = "offTitle";

/** The buttons in here take each other's place (Save, Stop, Remove). When the one with the focus goes, the title gets it, so
 *  that the keyboard stays in the panel. */
function useKeepFocus() {
  const panel = useRef<HTMLDivElement>(null);
  const inside = useRef(false);
  useEffect(() => {
    const look = (e: Event) => {
      inside.current = !!panel.current?.contains(e.target as Node);
    };
    document.addEventListener("focusin", look);
    document.addEventListener("pointerdown", look);
    return () => {
      document.removeEventListener("focusin", look);
      document.removeEventListener("pointerdown", look);
    };
  }, []);
  useLayoutEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body;
    if (inside.current && lost)
      panel.current?.querySelector<HTMLElement>(`#${PANEL_TITLE}`)?.focus({ preventScroll: true });
  });
  return panel;
}

/** While a save is running: how far it is. */
function Saving({ progress }: { progress: Progress }) {
  const t = useT();
  return (
    <>
      <p role="status">
        {t("Saving… {p}%", { p: percent(progress) })} · {mb(progress.bytes)}
      </p>
      <progress max={100} value={percent(progress)} aria-label={t("Saving the map")} />
      <p className="small">{t("Keep the app open until it is done.")}</p>
      <button className="btn" id="mapStop" onClick={stopSaving}>
        {t("Stop")}
      </button>
    </>
  );
}

/** What is saved, or would be, and what can be done about it. */
function Choices({ area }: { area: Area }) {
  const t = useT();
  const { saved, error, opens } = useSavedMap();
  const size = useSize(area);
  const online = useIsOnline();
  const photos = useApp(() => local.get("offline") === "1"); // (data/media.ts)
  const big = tooBig(area);
  const whole = saved?.state === "saved";
  const partial = saved?.state === "partial";
  const moved = whole && !covers(saved, area);
  const useless = opens === false; // the map would be there, but not the app
  const maySave = !big && !useless;
  const save = (label: string) => (
    <button className="btn primary" id="mapSave" disabled={!online} onClick={() => startSaving(area)}>
      {label}
    </button>
  );
  return (
    <>
      {useless && <p>{t("This browser can’t open the trip without a connection. Open it in Safari or Chrome.")}</p>}
      {!saved && maySave && (
        <p>
          {size === null
            ? t("Save the map of the trip’s area on this device, so that it works with no connection.")
            : t("Save the map of the trip’s area on this device, so that it works with no connection. About {size}.", {
                size: mb(size),
              })}
        </p>
      )}
      {!whole && maySave && inIosBrowser() && (
        <p>
          {t(
            "First put the app on your home screen (Share, Add to Home Screen) and save the map there: the app on the home screen keeps its own copy.",
          )}
        </p>
      )}
      {whole && (
        <p>
          {t("Saved on this device")} · {mb(saved.bytes)}
        </p>
      )}
      {whole && !saved.full && (
        <p className="small">
          {t("The area reached the limit of {size}, so its edges show less detail.", {
            size: mb(OFFLINE_RULES.maxBytes),
          })}
        </p>
      )}
      {moved && <p>{t("The trip’s area has changed since.")}</p>}
      {partial && <p>{t("Only a part of the map is saved ({size}).", { size: mb(saved.bytes) })}</p>}
      {big && (!whole || moved) && <p>{t(TOO_BIG)}</p>}
      {error && !(big && !saved) && (
        <p className="offerr" role="alert">
          {t(error)}
        </p>
      )}
      {!online && maySave && (!whole || moved) && <p>{t("Connect to the internet to save the map.")}</p>}
      <div className="row">
        {!saved && maySave && save(t("Save"))}
        {partial && maySave && save(t("Continue"))}
        {moved && maySave && save(t("Update"))}
        {saved && (
          <button className="btn" id="mapRemove" onClick={removeSaved}>
            {t("Remove")}
          </button>
        )}
      </div>
      {photos && <p className="small">{t("Photos saved for offline ✓")}</p>}
    </>
  );
}

/** The state in words, and what can be done about it. Also usable on its own, on another screen: there its title is a
 *  heading below that of the screen. */
export function OfflinePanel({ area, title: Title = "h3" }: { area: Area; title?: "h2" | "h3" }) {
  const t = useT();
  const progress = useSavedMap((s) => s.progress);
  const panel = useKeepFocus();
  useEffect(() => {
    askWhetherAppOpens();
  }, []);
  return (
    <div className="offpanel" id="offPanel" ref={panel} role="group" aria-labelledby={PANEL_TITLE}>
      <FadesAway of={panel} />
      <Title id={PANEL_TITLE} tabIndex={-1}>
        {t("Offline map")}
      </Title>
      {progress ? <Saving progress={progress} /> : <Choices area={area} />}
    </div>
  );
}
