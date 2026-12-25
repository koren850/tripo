// Tripo on the page for strangers: the flat picture at first, and in its place the 3D toy, which can be turned (toy/). The
// toy is fetched when the page is loaded and has nothing else to do, so it never holds up the words or the sign-in. Where
// it can't be shown (no WebGL, no connection, someone saving data) the picture simply stays.
import { useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";

/** Calls back once the page is loaded and the browser is idle. */
function whenIdle(then: () => void, signal: AbortSignal) {
  const soon = () => {
    if (signal.aborted) return;
    // (Safari has no requestIdleCallback)
    if ("requestIdleCallback" in window) requestIdleCallback(then, { timeout: 4000 });
    else setTimeout(then, 600);
  };
  if (document.readyState === "complete") soon();
  else addEventListener("load", soon, { once: true, signal });
}

/** The flat Tripo, which becomes the 3D one when that has loaded. If anything goes wrong, the flat one stays. */
export function Toy() {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const { connection } = navigator as { connection?: { saveData?: boolean } };
    if (connection?.saveData) return;
    const end = new AbortController();
    whenIdle(async () => {
      if (end.signal.aborted || !box.current || !canvas.current) return;
      try {
        const { startToy } = await import("./toy/toy");
        end.signal.throwIfAborted();
        await startToy(box.current, canvas.current, setShown, end.signal);
      } catch (e) {
        if (!end.signal.aborted) console.info("The flat picture stays:", e);
      }
    }, end.signal);
    return () => end.abort();
  }, []);
  // Only as a toy it has a name and can be reached with the keyboard: the picture is decoration, the words say everything.
  const asToy = shown && {
    role: "img",
    tabIndex: 0,
    "aria-label": t("Tripo, a yellow toy hippo with red headphones. Turn him by dragging or with the arrow keys."),
  };
  return (
    <div ref={box} className={shown ? "toy live" : "toy"} {...asToy}>
      <img src="/tripo.svg" alt="" width="200" height="200" draggable={false} />
      <canvas ref={canvas} aria-hidden="true" />
    </div>
  );
}
