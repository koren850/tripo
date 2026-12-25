// The pages that take the place of the trip: you are signed out, or the trip was deleted. Nothing of the trip is drawn
// behind them, so the Tab key and a screen reader find only the page.
import { useEffect, useRef, type ReactNode } from "react";
import { useApp } from "../../data/store";
import { useLangKey } from "../../i18n";
import { focusHeading } from "../../lib/focus";
import { GetIn } from "../people/GetIn";
import { TripGone } from "./TripGone";

/** A page of its own: its heading gets the focus, and names the tab. */
function Page({ children }: { children: ReactNode }) {
  const lang = useLangKey();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const heading = box.current?.querySelector<HTMLElement>("h1");
    if (heading) focusHeading(heading);
  }, []);
  useEffect(() => {
    document.title = box.current?.querySelector("h1")?.textContent || document.title;
  }, [lang]);
  return <div ref={box}>{children}</div>;
}

/** Why the trip can't be shown any more, and what can be done. */
export function Cover() {
  const deleted = useApp((s) => s.deleted);
  const removed = useApp((s) => s.removed);
  const unsent = useApp((s) => s.pending);
  return (
    <Page key={String(deleted)}>
      {deleted ? <TripGone unsent={unsent} /> : <GetIn reason={removed ? "removed" : "signed-out"} unsent={unsent} />}
    </Page>
  );
}
