// What the map shows first: where most of the trip happens, so close that its pins can be told apart. Day trips far from
// there stay off the screen, one zoom out away. A trip whose places lie apart as they are is shown whole. Pure maths, no map.

/** A point on the earth. */
export type Spot = { lat: number; lng: number };
/** w, h: the free part of the screen, in pixels. min, max: the zooms to stay between. */
export type Screen = { w: number; h: number; min: number; max: number };
/** What to look at: the middle of the screen, and the zoom. */
export type Look = Spot & { zoom: number };
type Dot = { x: number; y: number };

/** Nearer than this to the next pin, in pixels, a pin can't be told from it. */
const APART = 16;
/** More places than this are judged by a share of them, evenly taken: enough to see where they are. */
const ENOUGH = 500;
/** A closer look leaves places out. Two kinds of it are worth that: one that holds more than half of them, and one around
 *  this person's stay that holds more than a quarter (a trip with several bases). It must also be this many zoom levels
 *  closer: then its places lie in a group. Along a road, half of them take up half of the way, which is one level, and a
 *  quarter takes up two. */
const MOST = { share: 1 / 2, closer: 1.5 };
const BASE = { share: 1 / 4, closer: 3 };
/** How close to look at a stay with nothing around it yet. */
const AROUND = 14;

// The world as a square of 256 pixels at zoom 0 (Web Mercator); at zoom z everything is 2^z times as far apart.
const toDot = ({ lat, lng }: Spot): Dot => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * 256, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 };
};
const toSpot = ({ x, y }: Dot): Spot => ({
  lat: (360 / Math.PI) * Math.atan(Math.exp((0.5 - y / 256) * 2 * Math.PI)) - 90,
  lng: (x / 256) * 360 - 180,
});

const box = (dots: Dot[]) => {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const { x, y } of dots) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return { mid: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, w: x1 - x0, h: y1 - y0 };
};
/** Whether most of these lie so close to another one that they can't be told apart at this scale. */
function crowded(dots: Dot[], scale: number) {
  const near = (APART / scale) ** 2;
  const close = dots.filter((a) => dots.some((b) => a !== b && (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < near));
  return close.length > dots.length / 2;
}

/** The view to start with; null when there is nothing to look at yet (then the trip's area is). stay: where this person sleeps. */
export function firstLook(places: Spot[], stay: Spot | null, { w, h, min, max }: Screen): Look | null {
  const at = (mid: Dot, zoom: number): Look => ({ ...toSpot(mid), zoom: Math.max(min, Math.min(max, zoom)) });
  const home = stay && toDot(stay);
  if (!places.length) return home && at(home, AROUND);
  const step = Math.ceil(places.length / ENOUGH);
  const dots = places.filter((_, i) => i % step === 0).map(toDot);

  // Everything, with the stay: in half zoom levels, as the map is as sharp in between.
  const all = box(home ? [...dots, home] : dots);
  const fits = Math.log2(Math.min(w / all.w, h / all.h));
  const whole = Math.max(min, Math.min(max, Math.floor(2 * fits) / 2)); // (one spot: Infinity, so max)

  // Closer, half a level at a time, while the pins still lie on each other and one screen still holds this share of them.
  // Of the screens that do, one with the stay goes first (homeOnly: no other counts), then the fullest.
  const closer = ({ share, closer: levels }: typeof MOST, homeOnly: boolean) => {
    let found: { look: Look; atHome: boolean } | null = null;
    let seen = dots;
    for (let z = whole + 0.5; z <= max && crowded(seen, 2 ** (z - 0.5)); z += 0.5) {
      const rx = w / 2 / 2 ** z;
      const ry = h / 2 / 2 ** z;
      const holds = (c: Dot, d: Dot) => Math.abs(d.x - c.x) <= rx && Math.abs(d.y - c.y) <= ry;
      let best: Dot[] = [];
      let atHome = false;
      for (const c of home ? [home, ...dots] : dots) {
        const here = dots.filter((d) => holds(c, d));
        const withHome = !!home && holds(c, home);
        if (
          here.length > dots.length * share &&
          (withHome || !homeOnly) &&
          (withHome === atHome ? here.length > best.length : withHome)
        ) {
          best = here;
          atHome = withHome;
        }
      }
      if (!best.length) break;
      seen = best;
      found = { look: at(box(atHome ? [...best, home!] : best).mid, z), atHome };
    }
    return found && found.look.zoom - Math.max(whole, fits) >= levels ? found : null;
  };
  const most = closer(MOST, false);
  return ((!most?.atHome && home && closer(BASE, true)) || most)?.look ?? at(all.mid, whole);
}
