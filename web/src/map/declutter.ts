// Which places get a full pin when many lie close together, and what a finger hits. The places that matter most to the trip
// keep their pin; one that would lie on a more important pin, on a stay or on the open place becomes a dot. Zooming in turns
// dots back into pins. Only distances between places count, so moving the map changes nothing. Pure maths, in pixels:
// drawing and hit-testing (MapView.tsx) both work from what arrange() returns, so what you see is what you tap.

/** A place on the map: x, y is the spot itself (a pin's tip), size the diameter of its pin's head. */
export type Spot = { x: number; y: number; size: number };
/** Something that is always shown and has to stay free: a stay's house, the open place, a name. */
export type Taken = { x: number; y: number; r: number } | { x0: number; y0: number; x1: number; y1: number };
/** x, y: the middle of what is drawn, r its radius (for a pin: of its head, which stands above the spot). */
export type Mark = { x: number; y: number; r: number; dot: boolean };

/** The middles of two pins are at least this many times their size apart: a little air between them, so that a crowd is a
 *  few pins among dots and not a wall. */
const AIR = 1.15;
/** The radius of a dot, by the size of the pin it stands for. */
export const dotRadius = (size: number) => (size > 24 ? 6 : 4.75);
/** From a finger's middle to the edge of what it may still hit: every pin and dot can be hit within 44 px. */
export const REACH = 22;

const golden = 2.39996; // spreads dots of places with the same address evenly around
/** Out of a round thing that covers it, to its edge: dots never disappear under a pin or a house. */
function pushOut(m: Mark, c: { x: number; y: number; r: number }, i: number) {
  const dx = m.x - c.x;
  const dy = m.y - c.y;
  const d = Math.hypot(dx, dy);
  const far = c.r + m.r * 0.6;
  if (d >= far) return;
  const a = d < 0.5 ? i * golden : Math.atan2(dy, dx);
  m.x = c.x + Math.cos(a) * far;
  m.y = c.y + Math.sin(a) * far;
}

/** Pins and dots for these places. The order of `spots` is their importance, the most important first; the answer has the
 *  same order. A grid keeps it quick: only neighbours are compared (1,000 places take about a millisecond). */
export function arrange(spots: Spot[], taken: Taken[] = []): Mark[] {
  const cell = 36;
  const grid = new Map<number, Mark[]>();
  const key = (cx: number, cy: number) => cx * 4_194_304 + cy; // (the whole world at zoom 19 is 2^22 cells)
  /** The full pins around a point. */
  const near = function* (x: number, y: number) {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cy - 1; j <= cy + 1; j++) {
        const at = grid.get(key(i, j));
        if (at) yield* at;
      }
  };
  const covered = (m: Mark) => {
    for (const p of near(m.x, m.y)) if (Math.hypot(p.x - m.x, p.y - m.y) < (p.r + m.r) * AIR) return true;
    for (const t of taken) {
      if ("r" in t) {
        if (Math.hypot(t.x - m.x, t.y - m.y) < (t.r + m.r) * AIR) return true;
      } else if (
        Math.hypot(m.x - Math.max(t.x0, Math.min(m.x, t.x1)), m.y - Math.max(t.y0, Math.min(m.y, t.y1))) <
        m.r * AIR
      )
        return true;
    }
    return false;
  };
  const marks = spots.map(({ x, y, size }): Mark => {
    const m = { x, y: y - size / 2, r: size / 2, dot: false };
    if (covered(m)) return { x, y, r: dotRadius(size), dot: true };
    const k = key(Math.floor(m.x / cell), Math.floor(m.y / cell));
    const at = grid.get(k);
    if (at) at.push(m);
    else grid.set(k, [m]);
    return m;
  });
  marks.forEach((m, i) => {
    if (!m.dot) return;
    for (const p of near(m.x, m.y)) pushOut(m, p, i);
    for (const t of taken) if ("r" in t) pushOut(m, t, i); // last: houses lie on top of the pins
  });
  return marks;
}

/** Which mark a tap at x, y means: the one it is on (pins lie on dots, the more important on the less), else the nearest
 *  within reach; -1 for none. */
export function hit(marks: Mark[], x: number, y: number): number {
  let best = -1;
  let least = Infinity;
  marks.forEach((m, i) => {
    const d = Math.hypot(m.x - x, m.y - y);
    if (d > Math.max(REACH, m.r)) return;
    // On a pin: always it. Otherwise by the distance to the edge, so a dot beside a big pin can still be hit.
    const score = d <= m.r ? (m.dot ? -1 : -2) + d / 1000 : d - m.r;
    if (score < least) {
      least = score;
      best = i;
    }
  });
  return best;
}

type Wanted = {
  must?: boolean;
  done?: boolean;
  booked?: boolean;
  book?: boolean;
  day?: unknown;
  rating?: number | null;
  status?: string;
};
/** How much a place matters to the trip: who keeps the pin where there is room for one. Done places come last, then come
 *  the wishlist, what is booked or planned, how many want to go, and the public rating. */
export function importance(p: Wanted, wants = 0): number {
  if (p.done) return -1;
  return (
    (p.must ? 8 : 0) +
    (p.booked ? 6 : p.book ? 2 : 0) +
    (p.day ? 4 : 0) +
    Math.min(4, wants) +
    (p.rating ? Math.max(0, p.rating - 3) / 2 : 0) -
    (p.status === "closed" ? 6 : 0)
  );
}
