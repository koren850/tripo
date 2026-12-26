// How the map goes to another spot by itself (a place that is opened, a filter, the wheel, plus and minus). Leaflet's own
// way stretches the finished picture until it has arrived: zooming out, that is a small rectangle on an empty ground with
// all pins in a heap. Here the map is drawn anew at every step, as under two fingers, and streets and pins stay together.
import L from "leaflet";
import { still } from "../lib/layout";
import { STATE_MS } from "../lib/motion";

/** So long the way takes, however far it is. */
const GLIDE_MS = 360;
/** More zoom levels than this in so short a time are no way that anyone can follow. */
const MOST_LEVELS = 6;
/** Fewer frames in a second than this look worse than none at all. */
const LEAST_FRAMES = 25;

/** Longer than this between two frames is no slow drawing: the page was held up, or out of sight. */
const PAUSE_MS = 200;

/** Slow glides in a row. One alone may have met something else that kept the phone busy. */
let slowOnes = 0;
/** This phone is too slow for it (measured at the glides): until the page is loaded again the map jumps, with a short fade. */
let slow = false;

type View = { center: L.LatLng; zoom: number };
/** Where a map that glides is on its way to. */
const goals = new WeakMap<L.Map, View>();
/** Where the map is, or will be in a moment. */
export const headedFor = (map: L.Map): View => goals.get(map) ?? { center: map.getCenter(), zoom: map.getZoom() };

/** Quick at first, then slower and slower. */
const easeOut = (time: number) => 1 - (1 - time) ** 3;

/** Makes this map glide. Leaflet asks its _tryAnimated… methods for every move that isn't done by a finger; they answer
 *  whether the map is on its way, and otherwise it jumps. */
export function glides(map: L.Map) {
  const inner = map as any;
  let frame = 0;

  /** At the place that was asked for, or stopped on the way: whoever waits for the map is told. */
  const arrive = () => {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = 0;
    goals.delete(map);
    inner._moveEnd(true);
  };
  /** Without a glide; softly, unless it is only a small step (the wheel makes many). */
  const jump = (levels = 1) => {
    if (!still() && levels >= 0.9) map.getPane("mapPane")?.animate([{ opacity: 0.3 }, { opacity: 1 }], STATE_MS);
    return false;
  };
  /** Both spots, in pixels of the world at the smaller of the two zooms, lie within one screen of each other. */
  const isNear = (center: L.LatLng, zoom: number) => {
    const least = Math.min(zoom, map.getZoom());
    const way = map.project(center, least).subtract(map.project(map.getCenter(), least));
    return Math.abs(zoom - map.getZoom()) <= MOST_LEVELS && map.getSize().contains(way);
  };
  const glide = (center: L.LatLng, zoom: number, noMoveStart?: boolean) => {
    const fromZoom = map.getZoom();
    const from = map.project(map.getCenter(), 0);
    const way = map.project(center, 0).subtract(from);
    const scaled = 1 - 2 ** (fromZoom - zoom);
    let start = 0;
    let frames = 0;
    let last = 0;
    let paused = false;
    const step = (now: number) => {
      start ||= now - 16; // (counted from the first frame: what the page did before it is not the map's time)
      frames++;
      if (last && now - last > PAUSE_MS) paused = true;
      last = now;
      const time = Math.min(1, Math.max(0, (now - start) / GLIDE_MS));
      if (time === 1) {
        const took = now - start;
        if (!document.hidden && !paused) {
          slowOnes = frames / took < LEAST_FRAMES / 1000 ? slowOnes + 1 : 0;
          slow = slowOnes > 1;
        }
        inner._move(center, zoom);
        arrive();
        return;
      }
      const at = fromZoom + (zoom - fromZoom) * easeOut(time);
      // One spot of the screen stays where it is, and everything else moves straight away from it or towards it.
      const done = (1 - 2 ** (fromZoom - at)) / scaled;
      inner._move(map.unproject(from.add(way.multiplyBy(done)), 0), at);
      if (goals.get(map) === goal) frame = requestAnimationFrame(step); // (who heard of this step may have stopped it)
    };
    const goal = { center, zoom };
    inner._moveStart(true, noMoveStart);
    goals.set(map, goal);
    frame = requestAnimationFrame(step);
  };

  inner._tryAnimatedZoom = (center: L.LatLng, zoom: number, options?: L.ZoomPanOptions & { noMoveStart?: boolean }) => {
    if (options?.animate === false || still() || document.hidden) return false;
    if (!isNear(center, zoom)) return jump();
    if (slow) return jump(Math.abs(zoom - map.getZoom()));
    glide(center, zoom, options?.noMoveStart);
    return true;
  };
  const pan = inner._tryAnimatedPan;
  inner._tryAnimatedPan = (center: L.LatLng, options?: L.PanOptions) => {
    if (options?.animate === false || still()) return pan.call(map, center, { ...options, animate: false });
    if (!isNear(center, map.getZoom())) return jump();
    return pan.call(map, center, { duration: GLIDE_MS / 1000, ...options });
  };
  // Two fingers let go: the map is where they left it, unless that is further in or out than it goes.
  inner._animateZoom = (center: L.LatLng, zoom: number) => {
    if (Math.abs(zoom - map.getZoom()) > 0.01 && !slow && !still()) glide(center, zoom, true);
    else inner._move(center, zoom)._moveEnd(true);
  };
  // Whatever moves the map next ends the glide where it is: another wish, a finger, the wheel.
  const stop = inner._stop;
  inner._stop = () => {
    arrive();
    return stop.call(map);
  };
  map.getContainer().addEventListener("pointerdown", () => inner._stop(), { capture: true, passive: true });
}
