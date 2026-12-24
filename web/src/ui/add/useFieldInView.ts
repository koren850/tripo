// The keyboard of a phone takes half of the screen, and turning the phone makes it low: the field one is writing in could
// end up below the edge. Whenever the room changes, it is brought back into view.
import { useEffect } from "react";

/** For a form in the sheet: keep the field that has the focus in view. */
export function useFieldInView() {
  useEffect(() => {
    let frame = 0;
    const look = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Zooming in with two fingers changes the visible part too: then the person decides what is in view.
        if (Math.abs((window.visualViewport?.scale ?? 1) - 1) > 0.01) return;
        const at = document.activeElement;
        if (at?.matches(".form :is(input, select, textarea)")) at.scrollIntoView({ block: "nearest" });
      });
    };
    addEventListener("resize", look);
    window.visualViewport?.addEventListener("resize", look); // (some keyboards change only this one)
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("resize", look);
      window.visualViewport?.removeEventListener("resize", look);
    };
  }, []);
}
