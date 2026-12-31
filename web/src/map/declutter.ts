// Which places get a full pin when many lie close together, and what a finger hits. The places that matter most to the trip
// keep their pin; one that would lie on a more important pin, on a stay or on the open place becomes a dot. Zooming in turns
// dots back into pins. Only distances between places count, so moving the map changes nothing. Pure maths, in pixels:
// drawing and hit-testing (pinLayer.ts) both work from what arrange() returns, so what you see is what you tap.

/** A place on the map: x, y is the spot itself (a pin's tip), size the diameter of its pin's head. */
export type Spot = { x: number; y: number; size: number };
/** Something that is always shown and has to stay free: a stay's house, the open place, a name. */
export type Taken = { x: number; y: number; r: number } | Name;
type Name = { x0: number; y0: number; x1: number; y1: number };
/** x, y: the middle of what is drawn, r its radius (for a pin: of its head, which stands above the spot). */
export type Mark = { x: number; y: number; r: number; dot: boolean };

/** The middles of two pins are at least this many times their size apart: a little air between them, so that a crowd is a
 *  few pins among dots and not a wall. */
const AIR = 1.15;
/** The radius of a dot, by the size of the pin it stands for. */
export const dotRadius = (size: number) => (size > 24 ? 6 : 4.75);
/** From a finger's middle to the edge of what it may still hit: every pin and dot can be hit within 44 px. */
export const REACH = 22;

/** In radians: turning by this much each time spreads any number of pins evenly around one spot. */
const GOLDEN_ANGLE = 2.39996;
/** A pin out of a round thing that covers it, to its edge. i: which mark it is, so that several at one address go to
 *  different sides. */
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
function pushOffName(m: Mark, { x0, y0, x1, y1 }: Name, reach = m.r * 0.6) {
  if (m.x < x0 - reach || m.x > x1 + reach || m.y < y0 - reach || m.y > y1 + reach) return;
  m.y = m.y < (y0 + y1) / 2 ? y0 - reach : y1 + reach;
}

/** How far a point is from something that has to stay free: from its edge, or 0 and less when it is on it. */
function gapTo(t: Taken, x: number, y: number) {
  if ("r" in t) return Math.hypot(t.x - x, t.y - y) - t.r;
  return Math.hypot(x - Math.max(t.x0, Math.min(x, t.x1)), y - Math.max(t.y0, Math.min(y, t.y1)));
}

/** The squares of the grids, in pixels: wider than two pins, or two dots, that touch, so only neighbours have to be compared. */
const PIN_CELL = 36;
const DOT_CELL = 14;
/** Pins or dots, by where they are: 1,000 places take a few milliseconds. */
function markGrid(cell: number) {
  const cells = new Map<number, Mark[]>();
  const cellOf = (n: number) => Math.floor(n / cell);
  const key = (cx: number, cy: number) => cx * 16_777_216 + cy; // (the whole world at zoom 19 is 2^27 pixels: fewer than 2^24 cells)
  return {
    add(mark: Mark) {
      const k = key(cellOf(mark.x), cellOf(mark.y));
      const there = cells.get(k);
      if (there) there.push(mark);
      else cells.set(k, [mark]);
    },
    /** Whether this is so for one of those around a point. */
    some(x: number, y: number, is: (mark: Mark) => boolean) {
      const [x0, y0] = [cellOf(x), cellOf(y)];
      for (let cx = x0 - 1; cx <= x0 + 1; cx++)
        for (let cy = y0 - 1; cy <= y0 + 1; cy++) if (cells.get(key(cx, cy))?.some(is)) return true;
      return false;
    },
  };
}

type Round = { x: number; y: number; r: number };
/** Between a dot and what it was moved away from, in pixels: they are seen, and hit, as two. */
const GAP = 3;
/** Around what covers a dot, the spots to try for it: so many to a circle, and so many circles. */
const TURNS = 24;
const CIRCLES = 2;
/** The tip of a pin, which reaches out of the round head below it. Of the head's radius: how far down, and how thick. */
const TIP = { down: 1.1, r: 0.25 };
const far = (a: Round, b: Round, gap: number) => Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r + gap;
/** Whether a dot is clear of a pin, of its head and of its tip. */
const clearOfPin = (dot: Round, { x, y, r }: Round, gap: number) =>
  far(dot, { x, y, r }, gap) && far(dot, { x, y: y + r * TIP.down, r: r * TIP.r }, gap);

/** Moves the dots that can't be told from something else to where they can: beside the pin or house that covers them, or
 *  beside the other dot on the same spot. Each goes to the free place nearest to its own, so several at one address stand
 *  around their pin. A crowd of dots that only touch stays as it is: zooming in parts those. */
function partDots(dots: Mark[], pins: ReturnType<typeof markGrid>, taken: Taken[]) {
  const rounds = taken.filter((t) => "r" in t);
  const names = taken.filter((t): t is Name => !("r" in t));
  const placed = markGrid(DOT_CELL);
  /** Pins, houses and dots with no room left around them: in a crowd nothing more is looked for there. */
  const full = new Set<Round>();
  /** What covers a dot, if anything does: a house (they lie on top), else a pin, else another dot. */
  const covers = (dot: Mark): Round | undefined => {
    let by: Round | undefined = rounds.find((t) => !far(dot, t, 0));
    const isIt = (other: Mark, covered: boolean) => {
      if (covered) by = other;
      return covered;
    };
    if (!by) pins.some(dot.x, dot.y, (pin) => isIt(pin, !clearOfPin(dot, pin, 0)));
    if (!by) placed.some(dot.x, dot.y, (other) => isIt(other, Math.hypot(other.x - dot.x, other.y - dot.y) < dot.r));
    return by;
  };
  const free = (dot: Round) =>
    !pins.some(dot.x, dot.y, (pin) => !clearOfPin(dot, pin, 1)) &&
    rounds.every((t) => far(dot, t, 1)) &&
    names.every((t) => gapTo(t, dot.x, dot.y) >= dot.r);
  const alone = (dot: Round) => !placed.some(dot.x, dot.y, (other) => !far(dot, other, 1));
  const move = (dot: Mark, by: Round) => {
    const dx = dot.x - by.x;
    const dy = dot.y - by.y;
    const start = Math.hypot(dx, dy) < 0.5 ? 0 : Math.atan2(dy, dx);
    let second: Round | undefined; // free of pins and houses, but on another dot
    const circles = full.has(by) ? 1 : CIRCLES;
    for (let circle = 0; circle < circles; circle++) {
      const r = by.r + dot.r + GAP + circle * (2 * dot.r + GAP);
      for (let n = 0; n < TURNS; n++) {
        const turn = (n % 2 ? -1 : 1) * Math.ceil(n / 2); // to one side, to the other, and further each time
        const angle = start + (turn * 2 * Math.PI) / TURNS;
        const spot = { x: by.x + Math.cos(angle) * r, y: by.y + Math.sin(angle) * r, r: dot.r };
        if (!free(spot)) continue;
        if (full.has(by) || alone(spot)) return spot;
        second ??= spot;
      }
    }
    full.add(by);
    return second;
  };
  const covered = dots.filter((dot) => {
    for (const name of names) pushOffName(dot, name, dot.r);
    if (covers(dot)) return true;
    placed.add(dot);
    return false;
  });
  for (const dot of covered) {
    const by = covers(dot);
    const to = by && move(dot, by);
    if (to) {
      dot.x = to.x;
      dot.y = to.y;
    }
    placed.add(dot);
  }
}

/** Pins and dots for these places. The order of `spots` is their importance, the most important first; the answer has the
 *  same order. sought: these few are what the person looks for, so a stay or a meeting point beside one doesn't make it a
 *  dot: its pin comes out from under them. */
export function arrange(spots: Spot[], taken: Taken[] = [], sought = false): Mark[] {
  const pins = markGrid(PIN_CELL);
  const onAPin = (m: Mark) => pins.some(m.x, m.y, (pin) => Math.hypot(pin.x - m.x, pin.y - m.y) < (pin.r + m.r) * AIR);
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
  partDots(
    marks.filter((m) => m.dot),
    pins,
    taken,
  );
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
