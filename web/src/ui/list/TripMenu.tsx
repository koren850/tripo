// The trip's other screens, behind one button in the list's heading: where I stay, trip info, people, meeting points, and
// the history or (owners) the settings.
import { useEffect, useLayoutEffect, useRef } from "react";
import { useApp } from "../../data/store";
import { isWide } from "../../lib/layout";
import { useGroup } from "../../lib/roster";
import { useT } from "../../i18n";
import { Icon, type IconName } from "../icons";

/** The menu behind the ⋯ button. */
export function TripMenu() {
  const t = useT();
  const open = useApp((s) => s.menuOpen);
  const setOpen = (menuOpen: boolean) => useApp.setState({ menuOpen });
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const role = useApp((s) => s.role);
  const homeId = useApp((s) => s.homeId);
  const sec = useApp((s) => s.secUnseen);
  const group = useGroup();
  const owner = role === "owner";
  // On a low screen the half-open sheet has no room for it: open the sheet. What still doesn't fit scrolls (list.css).
  useLayoutEffect(() => {
    const m = box.current?.querySelector(".menu");
    if (open && m && !isWide() && m.scrollHeight > m.clientHeight + 1) useApp.getState().setSnap(2);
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
  const item = (id: string, icon: IconName, label: string, go: () => void, count = 0, name?: string) => (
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
      {count > 0 && <b className="secbadge">{count}</b>}
    </button>
  );
  const s = () => useApp.getState();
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
        const all = [...box.current!.querySelectorAll<HTMLElement>(".menu button")];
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
        aria-label={sec ? t("Menu: {n} refused sign-ins to check", { n: String(sec) }) : t("Menu")}
      >
        <Icon n="dots" size={22} sw={3.2} />
        {sec > 0 && <b className="secbadge">{sec}</b>}
      </button>
      <div className="menu" id="tripMenu" hidden={!open}>
        {item("homeBtn", "home", t("Where I stay"), () => {
          if (homeId && s().places.has(homeId)) s().openDetail(homeId);
          else dispatchEvent(new Event("pt:home"));
        })}
        {item("tripBtn2", "bag", t("Trip info"), () => s().setView("trip"))}
        {group && role !== "viewer" && item("meetBtn", "pin", t("Meet here"), () => s().openMeet(null))}
        {item("menuPeople", "people", group || !owner ? t("People") : t("Invite people"), () => s().openPeople("list"))}
        {!owner && item("actBtn", "clock", t("Activity"), () => s().setView("activity"))}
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
      </div>
    </div>
  );
}
