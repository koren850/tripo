// Screens used less often load on demand, so that the first paint on a phone only needs the map and the list. They are
// fetched ahead once the trip is there and the phone has nothing else to do: then they open at once.
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useApp } from "../../data/store";
import { mayEdit } from "../../lib/roster";

/** A screen's file. (Not React's lazy: that keeps showing "Loading…" for 0.3 seconds even when the file is there.) */
function file<M>(load: () => Promise<M>) {
  let there: M | null = null;
  let coming: Promise<M> | null = null;
  const get = () =>
    (coming ??= load().then(
      (m) => (there = m),
      (e) => {
        coming = null; // (the next one who opens it tries again)
        throw e;
      },
    ));
  /** A part of that file. waiting: what shows until it is there. */
  const part = <P extends object>(pick: (m: M) => ComponentType<P>, waiting: ReactNode) =>
    function OnDemand(props: P) {
      const [now, setNow] = useState<{ m: M | null; failed?: unknown }>({ m: there });
      useEffect(() => {
        if (now.m) return;
        let gone = false;
        get().then(
          (m) => gone || setNow({ m }),
          (failed: unknown) => gone || setNow({ m: null, failed }),
        );
        return () => {
          gone = true;
        };
      }, []);
      if (now.failed) throw now.failed; // App.tsx has a boundary for it
      if (!now.m) return waiting;
      const Part = pick(now.m);
      return <Part {...props} />;
    };
  return { get, part };
}

export const formFile = file(() => import("../PlaceForm"));
export const activityFile = file(() => import("../ActivityView"));
export const peopleFile = file(() => import("../PeopleView"));
export const adminFile = file(() => import("../AdminView"));
export const meetFile = file(() => import("../MeetView"));
export const newsFile = file(() => import("../NewsView"));

/** So long after the list the others may come: the drawn map goes first. */
const LATER_MS = 1500;
/** Fetch the screens this person can open, one after the other, when the phone has nothing else to do. */
export function useScreensAhead() {
  const loaded = useApp((s) => s.loaded);
  const role = useApp((s) => s.role);
  useEffect(() => {
    if (!loaded || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const files = [
      ...(mayEdit(role) ? [formFile] : []),
      ...(role === "owner" ? [adminFile] : [peopleFile, activityFile]),
      meetFile,
      newsFile,
    ];
    let stopped = false;
    const idle = () =>
      new Promise<void>((go) => {
        if ("requestIdleCallback" in window) requestIdleCallback(() => go(), { timeout: 3000 });
        else setTimeout(go, 200);
      });
    const timer = setTimeout(async () => {
      for (const { get } of files) {
        await idle();
        if (stopped) return;
        await get().catch(() => {}); // (no connection: it is asked for again when it is opened)
      }
    }, LATER_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [loaded, role]);
}
