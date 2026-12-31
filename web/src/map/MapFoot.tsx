// The foot of the map, just above the drawer (on a wide screen: beside the list): the button for the offline map with its
// panel, and who made the map, which must always be readable on it. The button is there as long as saving is worth a
// thought: before and during the trip, until the map is saved or the button is closed. The panel also opens from the menu.
import { useEffect, useRef, useState, type Ref } from "react";
import { useApp } from "../data/store";
import { t, useT } from "../i18n";
import { focusNext, focusWhenThere } from "../lib/focus";
import { SNAP, isWide, useWide } from "../lib/layout";
import { useBackStep } from "../lib/nav";
import { useIsOver } from "../lib/visible";
import { Icon, named } from "../ui/icons";
import { covers, type Area, type Progress, type Saved } from "./offline";
import { OfflinePanel, PANEL_TITLE } from "./OfflinePanel";
import { CREDITS } from "./provider";
import {
  OPEN_PANEL,
  dismissButton,
  lookAgain,
  mb,
  percent,
  tooBig,
  useOfflineArea,
  useSavedMap,
  useSize,
} from "./savedMapState";

/** What the button says. "": the map is saved and up to date, which a tick shows. */
function buttonLabel(progress: Progress | null, saved: Saved | null, fine: boolean) {
  if (progress) return `${percent(progress)}%`;
  if (fine) return "";
  if (!saved) return t("Save map offline");
  return saved.state === "partial" ? t("Finish saving the map") : t("Update offline map");
}

/** Opens and closes the panel: its title gets the focus, Escape and Back close it, and the button has the focus again (or
 *  that of the menu, when it was opened from there). */
function usePanel(seen: boolean) {
  const [open, setOpen] = useState(false);
  const foot = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    const inside = foot.current?.contains(document.activeElement);
    setOpen(false);
    if (!inside) return;
    button.current?.focus({ preventScroll: true });
    focusNext("#offBtn", "#menuBtn"); // (the button may go with the panel)
  };
  const toggle = () => {
    if (!open) lookAgain();
    setOpen(!open);
    if (open) focusNext("#offBtn", "#menuBtn"); // (the same here)
  };
  useBackStep(open && seen, close);
  // Beside the list, on a wide screen, it would stay over the pins while a place is read.
  const isElsewhere = useApp((s) => s.view !== "list");
  useEffect(() => {
    if (isElsewhere) setOpen(false);
  }, [isElsewhere]);
  useEffect(() => {
    const show = () => {
      lookAgain();
      const { snap, setSnap } = useApp.getState();
      if (!isWide()) setSnap(Math.min(snap, SNAP.half)); // (a full drawer lies over it)
      setOpen(true);
    };
    addEventListener(OPEN_PANEL, show);
    return () => removeEventListener(OPEN_PANEL, show);
  }, []);
  useEffect(() => {
    if (!open) return;
    focusWhenThere(`#${PANEL_TITLE}`, { scroll: false }); // (a full drawer has to come down first)
    // On a low screen, or with large letters, the panel needs the room of the drawer as well: at once, or when more is said in
    // it (how big the map is comes a moment later).
    const panel = foot.current?.querySelector(".offpanel");
    if (isWide() || !panel) return;
    let before: number | null = null; // how far the drawer was open
    const makeRoom = () => {
      if (before !== null || panel.scrollHeight <= panel.clientHeight) return;
      const { snap, setSnap } = useApp.getState();
      before = snap;
      setSnap(SNAP.closed);
    };
    makeRoom();
    const grows = new MutationObserver(makeRoom);
    grows.observe(panel, { childList: true, characterData: true, subtree: true });
    return () => {
      grows.disconnect();
      // …and gives it back, unless the person has moved it meanwhile.
      const { snap, setSnap } = useApp.getState();
      if (before !== null && snap === SNAP.closed) setSnap(before);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    // (On the document: after a tap on the map, or on nothing, the focus is no longer in here.)
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as Element;
      const nowhere = seen && (at === document.body || at.id === "map");
      const ours = nowhere || !!foot.current?.contains(at);
      if (e.key !== "Escape" || e.defaultPrevented || !ours || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, seen]);
  return { open, toggle, foot, button };
}

function OfflineButton({
  area,
  open,
  toggle,
  ref,
}: {
  area: Area;
  open: boolean;
  toggle: () => void;
  ref: Ref<HTMLButtonElement>;
}) {
  const { saved, progress } = useSavedMap();
  const fine = saved?.state === "saved" && covers(saved, area);
  const size = useSize(area);
  const label = buttonLabel(progress, saved, fine);
  return (
    <button
      ref={ref}
      className={`offbtn${fine && !progress ? " ok" : ""}`}
      id="offBtn"
      aria-expanded={open}
      {...(label ? {} : named(t("Offline map: saved")))}
      onClick={toggle}
    >
      <Icon n="map" size={18} />
      {fine && !progress && <Icon n="check" size={16} sw={3} />}
      {label && <span>{label}</span>}
      {!saved && !progress && size !== null && !tooBig(area) && (
        <small>
          <bdi>{mb(size)}</bdi>
        </small>
      )}
    </button>
  );
}

/** The button and who made the map. */
export default function MapFoot() {
  useT();
  useEffect(() => {
    lookAgain();
  }, []);
  const wide = useWide();
  const seen = useApp((s) => s.view === "list" && (wide || s.snap < 2)); // (else a screen lies over it, and that closes first)
  const { open, toggle, foot, button } = usePanel(seen);
  const area = useOfflineArea();
  const over = useIsOver();
  const { saved, looked, dismissed, progress, drawable } = useSavedMap();
  const fine = !!area && saved?.state === "saved" && covers(saved, area);
  const worthIt = !!area && looked && drawable && !over && !fine && !dismissed && !tooBig(area);
  return (
    <div className="mapfoot" id="mapFoot" ref={foot}>
      {area && (
        <>
          {(worthIt || open || progress) && (
            <div className="offrow">
              <OfflineButton area={area} open={open} toggle={toggle} ref={button} />
              {worthIt && !open && !progress && (
                <button
                  className="offbtn"
                  id="offClose"
                  {...named(t("Not now"))}
                  onClick={() => {
                    dismissButton();
                    focusNext("#menuBtn");
                  }}
                >
                  <Icon n="close" size={16} />
                </button>
              )}
            </div>
          )}
          {open && <OfflinePanel area={area} title="h2" />}
        </>
      )}
      <footer className="mapcredits" dir="ltr">
        {CREDITS.map((c) => (
          <span key={c.name}>
            {c.before}
            <a href={c.url} target="_blank" rel="noopener noreferrer">
              {c.name}
            </a>
          </span>
        ))}
      </footer>
    </div>
  );
}
