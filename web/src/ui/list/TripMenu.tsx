// The trip's other screens, behind one button in the list's heading: what is needed on the way (where I stay, trip info,
// where to meet), then the people and the history or (owners) the settings, and the way to the other trips.
import { useEffect, useLayoutEffect, useRef } from "react";
import { useApp } from "../../data/store";
import { focusWhenThere } from "../../lib/focus";
import { SNAP, isWide } from "../../lib/layout";
import { useNews } from "../../lib/news";
import { hasStart, isOthers } from "../../lib/places";
import { OPEN_PANEL, useOfflineArea } from "../../map/savedMapState";
import { useGroup, useMayEdit, useMayNote, useMyId, useVisiting } from "../../lib/roster";
import { fadeAway } from "../../lib/motion";
import { field, ownName, useT } from "../../i18n";
import { Icon, named, type IconName } from "../icons";

/** Under its button there is often too little room for the menu, on a small phone with the drawer half open. It then starts
 *  further up, over the heading and the map: the drawer stays where it is. What is higher than the screen scrolls. */
function placeMenu(menu: HTMLElement) {
  const KEEP = 8; // from the edges of the screen
  menu.style.marginTop = "0px";
  const { top, bottom } = menu.getBoundingClientRect();
  const below = bottom + KEEP + (parseFloat(getComputedStyle(menu).getPropertyValue("--home-bar")) || 0) - innerHeight;
  menu.style.marginTop = `${-Math.max(0, Math.min(below, top - KEEP))}px`;
}

/** The menu behind the ⋯ button. */
export function TripMenu() {
  const t = useT();
  const open = useApp((s) => s.menuOpen);
  /** Where the menu stood when it was closed: what was chosen may bring another screen, with its button elsewhere. */
  const stood = useRef<DOMRect | undefined>(undefined);
  const setOpen = (menuOpen: boolean) => {
    stood.current = menuOpen ? undefined : box.current?.querySelector(".menu")?.getBoundingClientRect();
    useApp.setState(menuOpen ? { menuOpen, toastMsg: null } : { menuOpen }); // (a message would lie over it)
  };
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const role = useApp((s) => s.role);
  const canNote = useMayNote();
  const canEdit = useMayEdit();
  const info = useApp((s) => !!field(s.brief, "text"));
  const homeId = useApp((s) => s.homeId);
  const me = useMyId();
  const home = useApp((s) => (s.homeId ? s.places.get(s.homeId) : undefined));
  const sec = useApp((s) => s.secUnseen);
  const group = useGroup();
  const visiting = useVisiting();
  const news = useNews();
  const isNew = group ? news.count : 0;
  /** The stay that distances start from is not this person's: they have none yet. */
  const others = group && !visiting && !!home && isOthers(home, me);
  const homeLabel =
    canEdit && (!homeId || others) ? t("Add where you stay") : others ? t("Where the others stay") : t("Where I stay");
  const offline = useOfflineArea();
  const owner = role === "owner";
  const lang = useApp((s) => s.lang);
  const langs = useApp((s) => s.langs);
  const language = langs.find((l) => l.code === lang)?.name || ownName(lang);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => placeMenu(box.current!.querySelector<HTMLElement>(".menu")!);
    const menu = box.current!.querySelector<HTMLElement>(".menu")!;
    place();
    addEventListener("resize", place);
    const grown = new ResizeObserver(place); // ("Offline map" can come while it is open)
    grown.observe(menu);
    return () => {
      grown.disconnect();
      removeEventListener("resize", place);
      const { hidden } = menu;
      menu.hidden = false; // (closed already, but not drawn yet: its picture is taken now)
      fadeAway(menu, "tripmenu", stood.current);
      menu.hidden = hidden;
    };
  }, [open]);
  useEffect(() => () => useApp.setState({ menuOpen: false }), []); // another screen: its menu is gone
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>(".menu button")?.focus();
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener("pointerdown", away, true);
    return () => removeEventListener("pointerdown", away, true);
  }, [open]);
  const item = (
    id: string,
    icon: IconName,
    label: string,
    go: () => void,
    count = 0,
    name?: string,
    badge = "secbadge",
  ) => (
    <button
      type="button"
      id={id}
      aria-label={name}
      onClick={() => {
        setOpen(false);
        go();
      }}
    >
      <Icon n={icon} size={20} />
      <span>{label}</span>
      {count > 0 && <b className={badge}>{count > 99 ? "99+" : count}</b>}
    </button>
  );
  const s = () => useApp.getState();
  // While the trip is on its way there is nothing behind it. (When it can't be had, the way to the other trips is.) Its room
  // is kept, so that the heading stays as it is.
  const waiting = useApp((s) => !s.loaded && !s.error);
  if (waiting) return <div className="tripmenu menubtn" style={{ visibility: "hidden" }} />;
  return (
    <div
      className="tripmenu"
      ref={box}
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
        const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        const all = [...box.current!.querySelectorAll<HTMLElement>(".menu :is(button, a)")];
        all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length]?.focus();
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !box.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={button}
        className="menubtn"
        id="menuBtn"
        aria-expanded={open}
        aria-controls="tripMenu"
        onClick={() => setOpen(!open)}
        {...named(
          sec
            ? t("Menu: {n} refused sign-ins to check", { n: String(sec) })
            : isNew
              ? t("Menu: {n} new", { n: String(isNew) })
              : t("Menu"),
        )}
      >
        <Icon n="dots" size={22} sw={3.2} />
        {sec > 0 && <b className="secbadge">{sec}</b>}
        {!sec && isNew > 0 && <b className="newbadge">{isNew > 99 ? "99+" : isNew}</b>}
      </button>
      <div className="menu" id="tripMenu" hidden={!open}>
        {group && !visiting && (
          <>
            {item(
              "newsBtn",
              "comment",
              t("What’s new"),
              () => s().setView("news"),
              isNew,
              isNew ? t("What’s new: {n} since you last looked", { n: String(isNew) }) : undefined,
              "newbadge",
            )}
            <hr />
          </>
        )}
        {item("homeBtn", "home", homeLabel, () => {
          if (homeId && !(others && canEdit) && s().places.has(homeId)) s().openDetail(homeId);
          else if (canEdit)
            s().openForm(null, "stay"); // none yet: add it
          else {
            // the drawer may cover the map that this moves
            if (!isWide()) s().setSnap(SNAP.closed);
            dispatchEvent(new Event("map:home"));
            if (!hasStart()) s().toast(t("Nobody has added where you stay yet."));
          }
        })}
        {/* (nothing written, and nothing they could write: an empty page) */}
        {(canEdit || info) && item("tripBtn2", "bag", t("Trip info"), () => s().setView("trip"))}
        {group && !visiting && canNote && item("meetBtn", "pin", t("Share where to meet"), () => s().openMeet(null))}
        {offline && item("offItem", "map", t("Offline map"), () => dispatchEvent(new Event(OPEN_PANEL)))}
        <hr />
        {item("menuPeople", "people", t("People"), () => s().openPeople())}
        {/* (in its own name, beside a globe: also for someone who can't read it and looks for theirs) */}
        {item(
          "langBtn",
          "globe",
          language,
          () => {
            s().openPeople();
            focusWhenThere('.langsel [aria-pressed="true"]');
          },
          0,
          `${t("Language")}: ${language}`,
        )}
        {!owner && item("actBtn", "clock", t("History"), () => s().setView("activity"))}
        {owner &&
          item(
            "adminBtn",
            "gear",
            t("Settings"),
            () => {
              if (sec) useApp.setState({ actKind: "access" });
              s().openAdmin(sec ? "history" : undefined);
            },
            sec,
            sec ? t("Settings: {n} refused sign-ins to check", { n: String(sec) }) : undefined,
          )}
        <hr />
        <a href="/#trips">
          <Icon n="plane" size={20} />
          <span>{t("Your trips")}</span>
        </a>
      </div>
    </div>
  );
}
