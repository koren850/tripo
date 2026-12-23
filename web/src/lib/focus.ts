// The keyboard and screen readers follow the screens: a screen that opens gets the focus on its heading (so it is read
// out, and Tab goes on from there), Back returns to what opened it, and Escape goes back.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useApp } from "../data/store";
import { goBack } from "./nav";

/** There, and to be seen. (The buttons on the map fade out under a full drawer: they count as gone at once.) */
const shown = (el: Element | null | undefined): el is HTMLElement => !!el?.isConnected && !el.closest("[inert], .sheet-high .fab") && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
const focus = (el: HTMLElement) => el.focus({ preventScroll: true });
/** Headings take the focus only from here, not from the Tab key. */
function focusHeading(el: HTMLElement) {
  if (!el.matches("button,a,input")) el.tabIndex = -1;
  if (document.activeElement === el) el.blur(); // the same element with another text: read it again
  focus(el);
}

/** What had the focus when the list was left: a card by its place (the list is drawn anew), or the button itself. */
let from: { id?: string; el?: HTMLElement } = {};
useApp.subscribe((s, was) => {
  if (was.view !== "list" || s.view === "list") return;
  const el = document.activeElement as HTMLElement | null, id = el?.closest<HTMLElement>("#scroll [data-id]")?.dataset.id;
  from = id ? { id } : el && el !== document.body ? { el } : {};
});

/** key: which screen is open ("list", or anything else). */
export function useFocusOnView(key: string, sheet: RefObject<HTMLElement | null>) {
  const last = useRef(key);
  useLayoutEffect(() => {
    if (last.current === key) return; // (the first screen leaves the focus to the page)
    last.current = key;
    const box = sheet.current!;
    let raf = 0, tries = 0;
    const move = () => {
      const at = document.activeElement as HTMLElement | null, lost = !shown(at) || at === document.body;
      if (key === "list") {
        if (!lost && !box.contains(at)) return; // on a chip, the search or the map: it stays there
        const card = from.id ? box.querySelector(`#scroll [data-id="${CSS.escape(from.id)}"]`) : null;
        const to = shown(card) ? card : shown(from.el) ? from.el : box.querySelector<HTMLElement>("#sheethead h2");
        if (to) to.matches("h2") ? focusHeading(to) : focus(to);
        return;
      }
      // A field that took the focus itself, or a tab of this screen that was pressed.
      if (!lost && box.contains(at) && !at.matches(".dtitle, #sheethead *, .card")) return;
      // (While a screen's file loads, React keeps the old screen, hidden: only what shows counts.)
      const to = ["#scroll .dtitle", "#sheethead h2", "#back"].map((x) => box.querySelector(x)).find(shown);
      if (to) focusHeading(to); else if (tries++ < 600) raf = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(raf);
  }, [key]);

  useEffect(() => {
    // Whether something on top takes the Escape is asked first: by the time it reaches us, that has closed.
    let taken = false;
    const before = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const at = e.target as Element | null;
      taken = e.isComposing || e.repeat || !!document.querySelector('dialog[open],[aria-modal="true"],.signedout,.getin') || !!at?.closest(".top input") || (!!at?.closest(".mapfoot") && !!document.getElementById("offPanel"));
    };
    const after = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || taken || e.defaultPrevented || useApp.getState().view === "list") return;
      const at = e.target as HTMLElement | null, box = sheet.current;
      // While writing, Escape only leaves the field: what was typed must not go with one key.
      if (at?.matches("input:not([type=checkbox],[type=radio]),select,textarea,[contenteditable]") && box?.contains(at)) {
        const head = box.querySelector<HTMLElement>("#sheethead h2, #back");
        if (head) focusHeading(head); else at.blur();
        e.preventDefault(); return;
      }
      e.preventDefault(); goBack();
    };
    addEventListener("keydown", before, true); addEventListener("keydown", after);
    return () => { removeEventListener("keydown", before, true); removeEventListener("keydown", after); };
  }, []);
}
