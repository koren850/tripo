// Pins and dots on the map (web/src/map/declutter.ts): who keeps the pin, what is never covered, and what a tap hits.
import test from "node:test";
import assert from "node:assert/strict";
import { REACH, arrange, hit, importance, nearer } from "../../web/src/map/declutter.ts";

const spot = (x, y, size = 30) => ({ x, y, size });
const dots = (marks) => marks.map((m) => m.dot);
/** 1,000 places as a trip has them: a few dense quarters, the rest spread out. The same ones every time. */
const crowd = (n, zoom = 1) => {
  let s = 11;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: n }, (_, i) => {
    const k = i % 5;
    const w = i % 10 ? 120 : 1500;
    return spot((40_000 + k * 300 + (r() - 0.5) * w) * zoom, (90_000 + k * 170 + (r() - 0.5) * w) * zoom);
  });
};

test("the more important of two close places keeps the pin; far apart both do", () => {
  assert.deepEqual(dots(arrange([spot(100, 100), spot(110, 105)])), [false, true]);
  assert.deepEqual(dots(arrange([spot(100, 100), spot(136, 100)])), [false, false]);
});
test("a dot takes no room: a place behind it can have its pin", () => {
  assert.deepEqual(dots(arrange([spot(100, 100), spot(120, 100), spot(136, 100)])), [false, true, false]);
});
test("no two pins cover each other, and zooming in brings pins back until each has one", () => {
  let before = 0;
  for (const z of [1, 4, 16, 4096]) {
    const m = arrange(crowd(1000, z));
    const pins = m.filter((x) => !x.dot);
    for (let i = 0; i < pins.length; i++)
      for (let j = i + 1; j < pins.length; j++)
        assert.ok(Math.hypot(pins[i].x - pins[j].x, pins[i].y - pins[j].y) > 30, "too close");
    assert.ok(pins.length > before, `${pins.length} pins at ×${z}`);
    before = pins.length;
  }
  assert.ok(before > 990, `${before} pins at the end`);
});
test("moving the map changes nothing", () => {
  const a = crowd(300);
  const b = a.map((s) => ({ ...s, x: s.x + 777, y: s.y - 333 }));
  assert.deepEqual(dots(arrange(a)), dots(arrange(b)));
});
test("stays, the open place and names stay free, and no dot disappears under them", () => {
  const house = { x: 200, y: 200, r: 24 };
  const name = { x0: 150, x1: 250, y0: 226, y1: 245 };
  const at = [spot(200, 200), spot(200, 200), spot(203, 190), spot(240, 240), spot(300, 200)];
  const m = arrange(at, [house, name]);
  assert.deepEqual(dots(m), [true, true, true, true, false]);
  for (const x of m.slice(0, 3)) assert.ok(Math.hypot(x.x - 200, x.y - 200) >= 24, "beside the house");
  assert.ok(Math.hypot(m[0].x - m[1].x, m[0].y - m[1].y) > 10, "two at one address are two dots");
});
test("a dot under the head of a pin comes out beside it, near its place", () => {
  const [pin, dot] = arrange([spot(100, 100), spot(101, 88)]);
  assert.ok(Math.hypot(dot.x - pin.x, dot.y - pin.y) >= pin.r);
  assert.ok(Math.hypot(dot.x - 101, dot.y - 88) < 25);
});

test("places at one address: a pin and dots around it, none under its tip or on another, and each can be hit", () => {
  for (const n of [2, 3, 6, 10]) {
    for (const off of [0, 1, 4]) {
      const at = Array.from({ length: n }, (_, i) => spot(100 + (i % 2) * off, 100 + (i % 3) * off));
      const m = arrange(at);
      assert.equal(m.filter((x) => !x.dot).length, 1);
      const tip = { x: m[0].x, y: m[0].y + 19 };
      m.forEach((x, i) => {
        assert.equal(hit(m, x.x, x.y), i, `${n} places: its own place`);
        if (!x.dot) return;
        assert.ok(Math.hypot(x.x - m[0].x, x.y - m[0].y) >= m[0].r + x.r, "clear of the head");
        assert.ok(Math.hypot(x.x - tip.x, x.y - tip.y) > x.r, "clear of the tip");
        for (const y of m.slice(i + 1)) assert.ok(Math.hypot(x.x - y.x, x.y - y.y) > x.r + y.r, "clear of the others");
        assert.ok(Math.hypot(x.x - 100, x.y - 100) < 60, "near its place");
      });
    }
  }
});
test("a dot behind a name comes out above or below it", () => {
  const name = { x0: 100, x1: 220, y0: 200, y1: 219 };
  const at = [spot(150, 204), spot(150, 216), spot(98, 210), spot(150, 160)];
  const m = arrange(at, [name]);
  assert.deepEqual(dots(m).slice(0, 3), [true, true, true]);
  for (const x of m.slice(0, 3)) assert.ok(x.y + x.r <= name.y0 || x.y - x.r >= name.y1, `${x.x}, ${x.y}`);
});
test("two dots on one spot come apart, also away from any pin", () => {
  const m = arrange([spot(100, 100), spot(128, 100), spot(128, 100)]);
  assert.deepEqual(dots(m), [false, true, true]);
  assert.ok(Math.hypot(m[1].x - m[2].x, m[1].y - m[2].y) > m[1].r + m[2].r);
});

test("what the person looks for keeps its full pin beside a stay or a meeting point, and comes out from under it", () => {
  const meeting = { x: 200, y: 178, r: 17 };
  const name = { x0: 140, x1: 260, y0: 140, y1: 159 };
  const at = [spot(200, 200), spot(212, 205), spot(300, 170)];
  assert.deepEqual(dots(arrange(at.slice(0, 1), [meeting, name])), [true], "else it is a dot");
  const [on] = arrange(at.slice(0, 1), [meeting, name], true);
  assert.equal(on.dot, false);
  assert.ok(Math.hypot(on.x - meeting.x, on.y - meeting.y) > meeting.r, "most of it can be seen");
  const [behind] = arrange([spot(200, 164)], [name], true);
  assert.ok(!behind.dot && (behind.y < name.y0 || behind.y > name.y1), "not behind a name");
  assert.deepEqual(
    dots(arrange(at, [meeting, name], true)),
    [false, true, false],
    "two pins still don't lie on each other",
  );
  assert.equal(hit([on], on.x, on.y), 0);
});

test("a tap opens what is drawn there", () => {
  const m = arrange([spot(100, 100), spot(118, 100), spot(300, 100)]);
  assert.equal(hit(m, 100, 85), 0);
  assert.equal(hit(m, 118, 100), 1, "the dot beside the pin");
  assert.equal(hit(m, 300, 85), 2);
  assert.equal(hit(m, 300, 85 + REACH - 1), 2, "44 px for a finger");
  assert.equal(hit(m, 300, 85 + REACH + 1), -1);
  assert.equal(hit([], 1, 1), -1);
});
test("every pin, and every dot that is not on another one, opens its own place", () => {
  const m = arrange(crowd(1000, 6));
  let own = 0;
  let lone = 0;
  m.forEach((x, i) => {
    if (!x.dot) {
      assert.equal(hit(m, x.x, x.y), i);
      return;
    }
    if (m.some((y, j) => j !== i && Math.hypot(x.x - y.x, x.y - y.y) < y.r + 1)) return;
    lone++;
    if (hit(m, x.x, x.y) === i) own++;
  });
  assert.ok(lone > 20);
  assert.equal(own, lone);
});
test("beside a house, the place that is nearer to the finger than the middle of the house", () => {
  const m = arrange([spot(100, 100), spot(200, 200)], [{ x: 100, y: 100, r: 24 }]);
  assert.ok(m[0].dot);
  const { x, y } = m[0];
  const than = (px, py) => Math.hypot(px - 100, py - 100);
  assert.equal(nearer(m, x, y, than(x, y)), 0, "right on it");
  assert.equal(nearer(m, 100, 100, 0), -1, "the middle of the house is the house");
  assert.equal(nearer(m, x, y + REACH + 1, 99), -1, "out of reach");
});
test("1,000 places are quick", () => {
  const spots = crowd(1000);
  const times = Array.from({ length: 15 }, () => {
    const t = performance.now();
    arrange(
      spots,
      Array.from({ length: 20 }, (_, i) => ({ x: 40_000 + i * 50, y: 90_000, r: 24 })),
    );
    return performance.now() - t;
  }).sort((a, b) => a - b);
  assert.ok(times[0] < 16, `${times[0].toFixed(1)} ms`); // the best of them: this computer may be busy
});

test("importance: the wishlist, then booked, planned and wanted ones, then ratings; done ones last", () => {
  const order = [
    { must: true, booked: true },
    { must: true },
    { booked: true },
    { day: "2027-04-11" },
    { rating: 4.8 },
    { rating: 4.1 },
    {},
    { must: true, done: true },
  ].map((p) => importance(p));
  assert.deepEqual(
    order,
    [...order].sort((a, b) => b - a),
  );
  assert.equal(new Set(order).size, order.length);
  assert.ok(importance({}, 3) > importance({ rating: 5 }));
  assert.ok(importance({ status: "closed" }) < importance({}));
});
