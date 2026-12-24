// The keyboard and screen readers follow the screens: a screen that opens gets the focus on its heading (so it is read
// out, and Tab goes on from there), Back returns to what opened it, and Escape goes back. Choosing a point on the map gives
// the map the focus, and the button that started it gets it back.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type L from "leaflet";
import { useApp } from "../data/store";
import { goBack } from "./nav";
import { unsaved } from "./unsaved";
import { t } from "../i18n";

/** There, and to be seen. (The buttons on the map fade out under a full drawer: they count as gone at once.) */
const shown = (el: Element | null | undefined): el is HTMLElement =>
  !!el?.isConnected &&
  !el.closest("[inert], .sheet-high .fab") &&
  el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
const focus = (el: HTMLElement) => el.focus({ preventScroll: true });
/** Focus that follows a tap: a browser would draw the ring for the keyboard around it. Until a key is pressed, it is left out. */
let tapped = false;
addEventListener(
  "pointerdown",
  () => {
    tapped = true;
  },
  true,
);
const focusAfter = (el: HTMLElement) => {
  el.toggleAttribute("data-tapped", tapped);
  focus(el);
};
const keyPressed = () => {
  tapped = false;
  document.querySelectorAll("[data-tapped]").forEach((el) => el.removeAttribute("data-tapped"));
};
/** The spot under the cross in the middle of the map (map/MapView.tsx). */
function aim() {
  const map = (window as { __map?: L.Map }).__map;
  const c = document.getElementById("aim")?.getBoundingClientRect();
  const m = document.getElementById("map")?.getBoundingClientRect();
  if (!map || !c || !m) return null;
  const { lat, lng } = map.containerPointToLatLng([c.left + c.width / 2 - m.left, c.top + c.height / 2 - m.top]);
  return { lat, lng };
}
/** Headings take the focus only from here, not from the Tab key. */
function focusHeading(el: HTMLElement) {
  if (!el.matches("button,a,input")) el.tabIndex = -1;
  if (document.activeElement === el) el.blur(); // the same element with another text: read it again
  focus(el);
}

/** What had the focus when the list was left: a card by its place (the list is drawn anew), or the button itself (for
 *  a row of the menu, which closes and is drawn anew: the menu's button). */
let from: { id?: string; el?: HTMLElement; menu?: boolean } = {};
useApp.subscribe((s, was) => {
  if (was.view !== "list" || s.view === "list") return;
  const el = document.activeElement as HTMLElement | null;
  const id = el?.closest<HTMLElement>("#scroll [data-id]")?.dataset.id;
  from = id ? { id } : el?.closest(".tripmenu") ? { menu: true } : el && el !== document.body ? { el } : {};
});

/** Do it as soon as it can be done (the drawer first has to open or close), if nothing else came in between. */
function soon(what: () => boolean) {
  const mine = ++turn;
  let tries = 0;
  const go = () => {
    if (mine === turn && !what() && tries++ < 600) requestAnimationFrame(go);
  };
  requestAnimationFrame(go);
}
let turn = 0;
/** What started choosing a point on the map, and how far the drawer was open then. */
let chose: { by: HTMLElement | null; snap: number } | null = null;
const onMap = (el: Element | null) => !shown(el) || el === document.body || !!el.closest("#map");
useApp.subscribe((s, was) => {
  if (s.picking && !was.picking) {
    chose = { by: document.activeElement as HTMLElement | null, snap: was.snap };
    // (The arrow keys move the map, Enter takes its middle: below.)
    soon(() => {
      const map = document.getElementById("map");
      if (map && !map.contains(document.activeElement)) focusAfter(map);
      return true;
    });
  } else if (!s.picking && was.picking && chose) {
    const { by } = chose;
    chose = null;
    if (s.view !== was.view) return; // that screen is gone, and the next one takes the focus
    soon(() => {
      if (!onMap(document.activeElement)) return true;
      if (!shown(by) || by === document.body) return !by?.isConnected;
      focusAfter(by);
      return true;
    });
  }
});

/** key: which screen is open ("list", or anything else). */
export function useFocusOnView(key: string, sheet: RefObject<HTMLElement | null>) {
  const last = useRef(key);
  useLayoutEffect(() => {
    if (last.current === key) return; // (the first screen leaves the focus to the page)
    last.current = key;
    const box = sheet.current!;
    let raf = 0;
    let tries = 0;
    const move = () => {
      const at = document.activeElement as HTMLElement | null;
      const lost = !shown(at) || at === document.body;
      if (key === "list") {
        if (!lost && !box.contains(at)) return; // on a chip, the search or the map: it stays there
        const card = from.id ? box.querySelector(`#scroll [data-id="${CSS.escape(from.id)}"]`) : null;
        const button = from.menu ? box.querySelector("#menuBtn") : from.el;
        const to = shown(card) ? card : shown(button) ? button : box.querySelector<HTMLElement>("#sheethead h2");
        if (to) to.matches("h2") ? focusHeading(to) : focus(to);
        return;
      }
      // A field that took the focus itself, or a tab of this screen that was pressed.
      if (!lost && box.contains(at) && !at.matches(".dtitle, #sheethead *, .card")) return;
      // (While a screen's file loads, React keeps the old screen, hidden: only what shows counts. The Back button shown
      // meanwhile goes away again, and would take the focus with it.)
      const to = ["#scroll .dtitle", "#sheethead h2", "#back:not([data-loading] *)"]
        .map((x) => box.querySelector(x))
        .find(shown);
      if (to) focusHeading(to);
      else if (tries++ < 600) raf = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(raf);
  }, [key]);

  useEffect(() => {
    // Whether something on top takes the Escape is asked first: by the time it reaches us, that has closed.
    let taken = false;
    const before = (e: KeyboardEvent) => {
      keyPressed();
      if (e.key !== "Escape") return;
      const at = e.target as Element | null;
      taken =
        e.isComposing ||
        e.repeat ||
        !!document.querySelector('dialog[open],[aria-modal="true"],.signedout,.getin') ||
        !!at?.closest(".top input") ||
        (!!at?.closest(".mapfoot") && !!document.getElementById("offPanel"));
    };
    const after = (e: KeyboardEvent) => {
      const { picking, view, toast } = useApp.getState();
      // Choosing a point without a finger or a mouse: Enter on the map takes the spot under the cross in its middle.
      if (picking && e.key === "Enter" && !e.repeat && !e.defaultPrevented && (e.target as Element).id === "map") {
        const spot = aim();
        if (spot) {
          e.preventDefault();
          picking(spot);
        }
        return;
      }
      if (picking && e.key === "Escape" && !taken && !e.defaultPrevented) {
        // only the choosing ends
        e.preventDefault();
        useApp.setState({ picking: null, snap: chose?.snap ?? 2 });
        return;
      }
      if (e.key !== "Escape" || taken || e.defaultPrevented || view === "list") return;
      const at = e.target as HTMLElement | null;
      const box = sheet.current;
      // While writing, Escape only leaves the field: what was typed must not go with one key.
      if (
        at?.matches("input:not([type=checkbox],[type=radio]),select,textarea,[contenteditable]") &&
        box?.contains(at)
      ) {
        const head = box.querySelector<HTMLElement>("#sheethead h2, #back");
        if (head) focusHeading(head);
        else at.blur();
        e.preventDefault();
        return;
      }
      e.preventDefault();
      if (unsaved()) toast(t("Not saved yet. Save it, or leave with the button at the top."));
      else goBack();
    };
    addEventListener("keydown", before, true);
    addEventListener("keydown", after);
    return () => {
      removeEventListener("keydown", before, true);
      removeEventListener("keydown", after);
    };
  }, []);
}
