// Which places get a full pin when many lie close together, and what a finger hits. The places that matter most to the trip
// keep their pin; one that would lie on a more important pin, on a stay or on the open place becomes a dot. Zooming in turns
// dots back into pins. Only distances between places count, so moving the map changes nothing. Pure maths, in pixels:
// drawing and hit-testing (pinLayer.ts) both work from what arrange() returns, so what you see is what you tap.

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

/** In radians: turning by this much each time spreads any number of dots evenly around one spot. */
const GOLDEN_ANGLE = 2.39996;
/** Out of a round thing that covers it, to its edge: nothing disappears under a pin or a house. i: which mark it is, so that
 *  several at one address go to different sides. */
function pushOut(m: Mark, c: { x: number; y: number; r: number }, i: number) {
  const dx = m.x - c.x;
  const dy = m.y - c.y;
  const d = Math.hypot(dx, dy);
  const far = c.r + m.r * 0.6;
  if (d >= far) return;
  const angle = d < 0.5 ? i * GOLDEN_ANGLE : Math.atan2(dy, dx);
  m.x = c.x + Math.cos(angle) * far;
  m.y = c.y + Math.sin(angle) * far;
}

/** The same for a name, which is long and low: up or down, whichever is nearer. */
function pushOffName(m: Mark, { x0, y0, x1, y1 }: Extract<Taken, { x0: number }>) {
  const reach = m.r * 0.6;
  if (m.x < x0 - reach || m.x > x1 + reach || m.y < y0 - reach || m.y > y1 + reach) return;
  m.y = m.y < (y0 + y1) / 2 ? y0 - reach : y1 + reach;
}

/** How far a point is from something that has to stay free: from its edge, or 0 and less when it is on it. */
function gapTo(t: Taken, x: number, y: number) {
  if ("r" in t) return Math.hypot(t.x - x, t.y - y) - t.r;
  return Math.hypot(x - Math.max(t.x0, Math.min(x, t.x1)), y - Math.max(t.y0, Math.min(y, t.y1)));
}

/** The squares of the grid, in pixels: wider than two pins that touch, so only neighbours have to be compared. */
const CELL = 36;
/** The full pins, by where they are: 1,000 places take about a millisecond. */
function pinGrid() {
  const cells = new Map<number, Mark[]>();
  const cellOf = (n: number) => Math.floor(n / CELL);
  const key = (cx: number, cy: number) => cx * 4_194_304 + cy; // (the whole world at zoom 19 is 2^22 cells)
  return {
    add(pin: Mark) {
      const k = key(cellOf(pin.x), cellOf(pin.y));
      const there = cells.get(k);
      if (there) there.push(pin);
      else cells.set(k, [pin]);
    },
    /** Those around a point. */
    *near(x: number, y: number) {
      for (let cx = cellOf(x) - 1; cx <= cellOf(x) + 1; cx++)
        for (let cy = cellOf(y) - 1; cy <= cellOf(y) + 1; cy++) yield* cells.get(key(cx, cy)) ?? [];
    },
  };
}

/** Pins and dots for these places. The order of `spots` is their importance, the most important first; the answer has the
 *  same order. sought: these few are what the person looks for, so a stay or a meeting point beside one doesn't make it a
 *  dot: its pin comes out from under them. */
export function arrange(spots: Spot[], taken: Taken[] = [], sought = false): Mark[] {
  const pins = pinGrid();
  const onAPin = (m: Mark) => {
    for (const pin of pins.near(m.x, m.y)) if (Math.hypot(pin.x - m.x, pin.y - m.y) < (pin.r + m.r) * AIR) return true;
    return false;
  };
  const onSomethingFixed = (m: Mark) =>
    taken.some((t) => {
      const air = "r" in t ? (t.r + m.r) * (AIR - 1) : m.r * (AIR - 1);
      return gapTo(t, m.x, m.y) < m.r + air;
    });
  const outFromUnder = (m: Mark, i: number) => {
    for (const t of taken) if ("r" in t) pushOut(m, t, i);
  };
  const marks = spots.map(({ x, y, size }, i): Mark => {
    const pin = { x, y: y - size / 2, r: size / 2, dot: false };
    if (sought) {
      for (const t of taken) if (!("r" in t)) pushOffName(pin, t);
      outFromUnder(pin, i);
    }
    if (onAPin(pin) || (!sought && onSomethingFixed(pin))) return { x, y, r: dotRadius(size), dot: true };
    pins.add(pin);
    return pin;
  });
  marks.forEach((m, i) => {
    if (!m.dot) return;
    for (const pin of pins.near(m.x, m.y)) pushOut(m, pin, i);
    outFromUnder(m, i); // last: houses lie on top of the pins
  });
  return marks;
}

/** What a tap means goes by this order: a pin it is on, a dot it is on, one that is within reach. */
const ON_PIN = 0;
const ON_DOT = 1;
const NEARBY = 2;
/** Which mark a tap at x, y means: the one it is on (pins lie on dots, the more important on the less), else the nearest
 *  within reach; -1 for none. */
export function hit(marks: Mark[], x: number, y: number): number {
  let best = { i: -1, rank: Infinity, distance: Infinity };
  marks.forEach((m, i) => {
    const toMiddle = Math.hypot(m.x - x, m.y - y);
    if (toMiddle > Math.max(REACH, m.r)) return;
    const on = toMiddle <= m.r;
    const onIt = m.dot ? ON_DOT : ON_PIN;
    const rank = on ? onIt : NEARBY;
    // Beside it, the distance to its edge counts, so that a dot next to a big pin can still be hit.
    const distance = on ? toMiddle : toMiddle - m.r;
    if (rank < best.rank || (rank === best.rank && distance < best.distance)) best = { i, rank, distance };
  });
  return best.i;
}

/** The mark whose middle is nearest to a finger at x, y, if it is nearer than `than` (and within reach); else -1. */
export function nearer(marks: Mark[], x: number, y: number, than: number): number {
  let best = { i: -1, distance: Math.min(than, REACH) };
  marks.forEach((m, i) => {
    const distance = Math.hypot(m.x - x, m.y - y);
    if (distance < best.distance) best = { i, distance };
  });
  return best.i;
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
 *  the group's picks, what is booked or planned, how many want to go, and the public rating. */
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
