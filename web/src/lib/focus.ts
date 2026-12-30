// The keyboard and screen readers follow the screens: a screen that opens gets the focus on its heading (so it is read
// out, and Tab goes on from there), Back returns to what opened it, and Escape goes back. Choosing a point on the map gives
// the map the focus, and the button that started it gets it back.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type L from "leaflet";
import { useApp } from "../data/store";
import { goBack } from "./nav";
import { SNAP, isWide } from "./layout";
import { escapeWouldLoseWork } from "./unsaved";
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
/** Give this the focus after something was pressed, without the ring when that was a tap. */
export const focusAfter = (el: HTMLElement) => {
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
  const cross = document.getElementById("aim")?.getBoundingClientRect();
  const box = document.getElementById("map")?.getBoundingClientRect();
  if (!map || !cross || !box) return null;
  const { lat, lng } = map.containerPointToLatLng([
    cross.left + cross.width / 2 - box.left,
    cross.top + cross.height / 2 - box.top,
  ]);
  return { lat, lng };
}
/** Headings take the focus only from here, not from the Tab key. */
export function focusHeading(el: HTMLElement) {
  if (!el.matches("button,a,input")) el.tabIndex = -1;
  if (document.activeElement === el) el.blur(); // the same element with another text: read it again
  focus(el);
}

/** What had the focus when the list was left: a card by its place (the list is drawn anew), or the button itself (for
 *  a row of the menu, which closes and is drawn anew: the menu's button). */
let from: { id?: string; el?: HTMLElement; menu?: boolean; moved?: boolean } = {};
useApp.subscribe((s, was) => {
  // From one place on to the next (ui/list/arrows.ts): its card is the one to come back to.
  if (was.view === "detail" && s.view === "detail" && s.sel !== was.sel && from.id && s.sel)
    from = { id: s.sel, moved: true };
  if (was.view !== "list" || s.view === "list") return;
  from = leftFrom(document.activeElement as HTMLElement | null);
});
function leftFrom(el: HTMLElement | null): typeof from {
  const id = el?.closest<HTMLElement>("#scroll [data-id]")?.dataset.id;
  if (id) return { id };
  if (el?.closest(".tripmenu")) return { menu: true };
  return el && el !== document.body ? { el } : {};
}

/** The place whose card gets the focus when the list is back. */
export const cardToFocus = () => from.id;

/** So many frames are waited, for the drawer to open or close and for a screen to load: 10 seconds on most screens. */
const FRAMES = 600;
let turn = 0;
/** Try this at every frame until it says that it is done (the drawer first has to open or close), or something else is to
 *  be done instead. */
function retryEachFrame(what: () => boolean) {
  const mine = ++turn;
  let tries = 0;
  const go = () => {
    if (mine === turn && !what() && tries++ < FRAMES) requestAnimationFrame(go);
  };
  requestAnimationFrame(go);
}
/** Nothing on a screen has the focus: it is nowhere, or on the map. So it may be moved. */
const focusIsFree = (el: Element | null) => !shown(el) || el === document.body || !!el.closest("#map");
/** What had the focus goes away with the press that is being handled (the search, a filter that is taken off): then the
 *  first of these that shows gets it, as soon as the screen is drawn again. */
export const focusNext = (...selectors: string[]) =>
  requestAnimationFrame(() => {
    if (!focusIsFree(document.activeElement)) return;
    const next = selectors.map((selector) => document.querySelector(selector)).find(shown);
    if (next) focusAfter(next);
  });
/** Give this the focus, and bring it into view, once the screen that is being opened shows it. */
export const focusWhenThere = (selector: string, { scroll = true } = {}) =>
  retryEachFrame(() => {
    const el = document.querySelector(selector);
    if (!shown(el)) return false;
    focusAfter(el);
    if (scroll) el.scrollIntoView({ block: "center" });
    return true;
  });
/** What started choosing a point on the map, and how far the drawer was open then. */
let chose: { by: HTMLElement | null; snap: number } | null = null;
useApp.subscribe((s, was) => {
  if (s.picking && !was.picking) {
    chose = { by: document.activeElement as HTMLElement | null, snap: was.snap };
    // (The arrow keys move the map, Enter takes its middle: below.)
    retryEachFrame(() => {
      const map = document.getElementById("map");
      if (map && !map.contains(document.activeElement)) focusAfter(map);
      return true;
    });
  } else if (!s.picking && was.picking && chose) {
    const { by } = chose;
    chose = null;
    if (s.view !== was.view) return; // that screen is gone, and the next one takes the focus
    retryEachFrame(() => {
      if (!focusIsFree(document.activeElement)) return true;
      if (!shown(by) || by === document.body) return !by?.isConnected;
      focusAfter(by);
      return true;
    });
  }
});

/** Fields one writes in or chooses from. */
const WRITING = "input:not([type=checkbox],[type=radio]),select,textarea,[contenteditable]";
/** What lies over the screens and closes itself with Escape. */
const ON_TOP = 'dialog[open],[aria-modal="true"],.signedout,.getin';
/** In the order they are looked for, when a screen has opened. (While a screen's file loads, React keeps the old screen,
 *  hidden: only what shows counts. The Back button shown meanwhile goes away again, and would take the focus with it.) */
const HEADINGS = ["#scroll .dtitle", "#sheethead h2", "#back:not([data-loading] *)"];

/** Back on the list: to the card or button that led away from it, else to the list's heading. */
function focusList(sheet: HTMLElement) {
  const card = from.id ? sheet.querySelector(`#scroll [data-id="${CSS.escape(from.id)}"]`) : null;
  const button = from.menu ? sheet.querySelector("#menuBtn") : from.el;
  const to = [card, button].find(shown) ?? sheet.querySelector<HTMLElement>("#sheethead h2");
  if (!to) return;
  if (to.matches("h2")) focusHeading(to);
  else focus(to);
  if (to === card && from.moved) card.scrollIntoView({ block: "nearest" });
  if (to !== card) return;
  // Somebody else deleted the place that was open: its card goes a moment later, and would take the focus with it.
  let frames = 0;
  retryEachFrame(() => {
    if (to.isConnected) return document.activeElement !== to || ++frames > 60;
    const heading = sheet.querySelector<HTMLElement>("#sheethead h2");
    if (heading && focusIsFree(document.activeElement)) focusHeading(heading);
    return true;
  });
}
/** A screen that has opened gets the focus on its heading. key: which screen is open ("list", or anything else). */
function useFocusOnHeading(key: string, sheet: RefObject<HTMLElement | null>) {
  const last = useRef(key);
  useLayoutEffect(() => {
    if (last.current === key) return; // (the first screen leaves the focus to the page)
    last.current = key;
    const box = sheet.current!;
    let frame = 0;
    let tries = 0;
    const move = () => {
      const at = document.activeElement as HTMLElement | null;
      const lost = !shown(at) || at === document.body;
      if (key === "list") {
        const elsewhere = !lost && !box.contains(at); // on a chip, the search or the map: it stays there
        if (!elsewhere) focusList(box);
        return;
      }
      // A field that took the focus itself, or a tab of this screen that was pressed.
      if (!lost && box.contains(at) && !at.matches(".dtitle, #sheethead *, .card")) return;
      const heading = HEADINGS.map((selector) => box.querySelector(selector)).find(shown);
      if (heading) focusHeading(heading);
      else if (tries++ < FRAMES) frame = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(frame);
  }, [key]);
}

/** Whether something on top, or the element itself, takes this Escape. */
const takesEscape = (e: KeyboardEvent, at: Element | null) =>
  e.isComposing ||
  e.repeat ||
  !!document.querySelector(ON_TOP) ||
  !!at?.closest(".top input") ||
  (!!at?.closest(".mapfoot") && !!document.getElementById("offPanel"));
/** Escape while writing only leaves the field: what was typed must not go with one key. */
function leaveField(field: HTMLElement, sheet: HTMLElement) {
  const heading = sheet.querySelector<HTMLElement>("#sheethead h2, #back");
  if (heading) focusHeading(heading);
  else field.blur();
}
/** Escape goes back, and Enter chooses the middle of the map while a point is being chosen. */
function useKeys(sheet: RefObject<HTMLElement | null>) {
  useEffect(() => {
    // Whether something on top takes the Escape is asked first: by the time it reaches us, that has closed.
    let taken = false;
    const before = (e: KeyboardEvent) => {
      keyPressed();
      if (e.key === "Escape") taken = takesEscape(e, e.target as Element | null);
    };
    const after = (e: KeyboardEvent) => {
      const { picking, view, toast } = useApp.getState();
      // Choosing a point without a finger or a mouse: Enter on the map takes the spot under the cross in its middle.
      if (picking && e.key === "Enter" && !e.repeat && !e.defaultPrevented && (e.target as Element).id === "map") {
        const spot = aim();
        if (!spot) return;
        e.preventDefault();
        picking(spot);
        return;
      }
      if (e.key !== "Escape" || taken || e.defaultPrevented) return;
      if (picking) {
        // only the choosing ends
        e.preventDefault();
        useApp.setState({ picking: null, snap: chose?.snap ?? SNAP.full });
        return;
      }
      const at = e.target as HTMLElement | null;
      if (view === "list") {
        // Beside the map a search closes from everywhere, also from what it found. Its button gets the focus (TopBar.tsx).
        const { searching, closeSearch } = useApp.getState();
        if (!searching || !isWide()) return;
        e.preventDefault();
        at?.blur?.();
        closeSearch();
        return;
      }
      const box = sheet.current;
      if (at?.matches(WRITING) && box?.contains(at)) {
        leaveField(at, box);
        e.preventDefault();
        return;
      }
      e.preventDefault();
      if (escapeWouldLoseWork()) toast(t("Not saved yet. Save it, or leave with the button at the top."));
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

/** Lets the focus and the keys follow the screens in the drawer. key: which screen is open ("list", or anything else). */
export function useFocusOnView(key: string, sheet: RefObject<HTMLElement | null>) {
  useFocusOnHeading(key, sheet);
  useKeys(sheet);
}
