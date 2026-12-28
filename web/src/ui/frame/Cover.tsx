// The pages that take the place of the trip: you are signed out, or the trip was deleted. Nothing of the trip is drawn
// behind them, so the Tab key and a screen reader find only the page.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { memory } from "../../data/memory";
import { useApp } from "../../data/store";
import { useLangKey } from "../../i18n";
import { focusHeading } from "../../lib/focus";
import { isVisitor } from "../../lib/roster";
import { hasTrips } from "../home/remembered";
import { GetIn } from "../people/GetIn";
import { TripGone } from "./TripGone";

/** A page of its own: its heading gets the focus, and names the tab. */
function Page({ late, children }: { late: boolean; children: ReactNode }) {
  const lang = useLangKey();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const heading = box.current?.querySelector<HTMLElement>("h1");
    if (heading) focusHeading(heading);
  }, []);
  useEffect(() => {
    document.title = box.current?.querySelector("h1")?.textContent || document.title;
  }, [lang]);
  return (
    <div ref={box} className={late ? "lateCover" : undefined}>
      {children}
    </div>
  );
}

/** Someone who signed out here goes on to their other trips (leftTrip in data/end.ts): this page shows only when that takes
 *  long. */
const goesOn = () => memory.leaving && hasTrips();

/** Why the trip can't be shown any more, and what can be done. */
export function Cover() {
  const deleted = useApp((s) => s.deleted);
  const removed = useApp((s) => s.removed);
  const unsent = useApp((s) => s.pending);
  const name = useApp((s) => s.gone);
  const owner = useApp((s) => s.role === "owner" && !isVisitor(s.meId));
  const [late] = useState(goesOn);
  return (
    <Page key={String(deleted)} late={late}>
      {deleted ? (
        <TripGone name={name || ""} unsent={unsent} />
      ) : (
        <GetIn reason={removed ? "removed" : "signed-out"} unsent={unsent} name={name} owner={owner} />
      )}
    </Page>
  );
}
