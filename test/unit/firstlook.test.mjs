// What the map shows first (web/src/map/firstlook.ts), for trips of every shape. All of them are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { firstLook } from "../../web/src/map/firstlook.ts";

const PHONE = { w: 296, h: 228, min: 6, max: 16 };
const LAPTOP = { w: 756, h: 640, min: 6, max: 16 };
const KM = 1 / 111; // of latitude
let s = 7;
const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
const bell = () => (r() + r() + r() + r() - 2) / 2;
/** n places within km of a spot, more of them near the middle. */
const around = (lat, lng, n, km) =>
  Array.from({ length: n }, () => ({
    lat: lat + bell() * km * KM,
    lng: lng + (bell() * km * KM) / Math.cos((lat * Math.PI) / 180),
  }));
const px = ({ lat, lng }, z) => {
  const q = Math.sin((lat * Math.PI) / 180);
  const k = 256 * 2 ** z;
  return { x: ((lng + 180) / 360) * k, y: (0.5 - Math.log((1 + q) / (1 - q)) / (4 * Math.PI)) * k };
};
/** Which of these are on the screen. */
const seen = (list, look, { w, h }) => {
  const c = px(look, look.zoom);
  return list.filter((p) => {
    const d = px(p, look.zoom);
    return Math.abs(d.x - c.x) <= w / 2 + 1 && Math.abs(d.y - c.y) <= h / 2 + 1;
  });
};

const CITY = [40.2, -3.1];
const city = around(...CITY, 240, 5);
const dayTrips = [...around(41.0, -3.9, 9, 4), ...around(39.6, -2.2, 9, 4), ...around(40.9, -2.0, 7, 4)];
const big = [...city, ...dayTrips];

for (const [name, screen] of [
  ["phone", PHONE],
  ["laptop", LAPTOP],
]) {
  test(`${name}: a big city trip with far day trips starts in the city`, () => {
    const look = firstLook(big, { lat: 40.205, lng: -3.105 }, screen);
    const on = seen(big, look, screen);
    assert.ok(on.length > big.length / 2, `${on.length} of ${big.length}`);
    assert.equal(seen(dayTrips, look, screen).length, 0);
    assert.equal(seen([{ lat: 40.205, lng: -3.105 }], look, screen).length, 1, "the stay is on the screen");
    assert.ok(look.zoom >= 12, `zoom ${look.zoom}`);
  });
  test(`${name}: a small trip in one city is shown whole`, () => {
    const list = around(...CITY, 25, 3);
    const look = firstLook(list, { lat: 40.2, lng: -3.1 }, screen);
    assert.ok(seen(list, look, screen).length > 12);
    assert.ok(look.zoom >= 12);
  });
  test(`${name}: a road trip with places all along is shown whole`, () => {
    const list = Array.from({ length: 40 }, (_, i) => ({ lat: 38 + i * 0.12, lng: -8 + i * 0.1 + (i % 3) * 0.05 }));
    const look = firstLook(list, list[0], { ...screen, min: 4 });
    assert.equal(seen(list, look, screen).length, 40);
  });
  test(`${name}: a road trip with a few stops of several places each is shown whole`, () => {
    const list = [0, 1, 2, 3].flatMap((i) => around(38 + i * 1.1, -8 + i * 0.9, 12, 2));
    const look = firstLook(list, null, screen);
    assert.equal(seen(list, look, screen).length, 48);
  });
  test(`${name}: with two or three bases, the one where this person sleeps`, () => {
    const A = [40.2, -3.1];
    const B = [42.4, -1.9];
    const C = [38.2, -4.6];
    const at = ([lat, lng]) => ({ lat, lng });
    for (const [bases, home] of [
      [
        [
          [A, 60],
          [B, 60],
        ],
        A,
      ],
      [
        [
          [A, 60],
          [B, 60],
        ],
        B,
      ],
      [
        [
          [A, 72],
          [B, 48],
        ],
        A,
      ],
      [
        [
          [A, 72],
          [B, 48],
        ],
        B,
      ],
      [
        [
          [A, 120],
          [B, 90],
          [C, 55],
        ],
        A,
      ],
      [
        [
          [A, 120],
          [B, 90],
          [C, 55],
        ],
        B,
      ],
    ]) {
      const groups = bases.map(([c, n]) => ({ c, list: around(...c, n, 4) }));
      const look = firstLook(
        groups.flatMap((g) => g.list),
        at(home),
        screen,
      );
      const say = `${bases.map((b) => b[1])}, zoom ${look.zoom}`;
      assert.ok(look.zoom >= 11, say);
      assert.equal(seen([at(home)], look, screen).length, 1, `the stay is on the screen: ${say}`);
      for (const { c, list } of groups)
        assert.ok(
          c === home ? seen(list, look, screen).length > list.length / 3 : !seen(list, look, screen).length,
          say,
        );
    }
  });
  test(`${name}: a road trip is shown whole wherever the stay is, also with places at uneven distances`, () => {
    for (let k = 0; k < 40; k++) {
      const list = Array.from({ length: 60 }, () => {
        const x = r();
        return { lat: 38 + x * 5 + r() * 0.05, lng: -8 + x * 4 + r() * 0.05 };
      });
      const look = firstLook(list, list[k], { ...screen, min: 4 });
      assert.equal(seen(list, look, screen).length, 60, `stay ${k}, zoom ${look.zoom}`);
    }
  });
}
test("one place: that place, close; with a stay, both", () => {
  assert.deepEqual(
    Object.values(firstLook([{ lat: 10, lng: 20 }], null, PHONE)).map((x) => Math.round(x * 1e6) / 1e6),
    [10, 20, 16],
  );
  const two = [
    { lat: 10, lng: 20 },
    { lat: 10.02, lng: 20.03 },
  ];
  const look = firstLook([two[0]], two[1], PHONE);
  assert.equal(seen(two, look, PHONE).length, 2);
});
test("no places: the stay, or nothing to say", () => {
  assert.equal(firstLook([], null, PHONE), null);
  const look = firstLook([], { lat: 10, lng: 20 }, PHONE);
  assert.equal(look.zoom, 14);
  assert.ok(Math.abs(look.lat - 10) < 1e-9 && Math.abs(look.lng - 20) < 1e-9);
});
test("a stay far outside doesn't pull the look away from the places, and none is needed", () => {
  for (const stay of [{ lat: 40.9, lng: -3.0 }, null]) {
    const look = firstLook(big, stay, PHONE);
    assert.ok(seen(big, look, PHONE).length > big.length / 2);
    assert.equal(seen(dayTrips, look, PHONE).length, 0);
  }
});
test("many places on one spot end at the closest zoom", () => {
  assert.equal(
    firstLook(
      Array.from({ length: 30 }, () => ({ lat: 10, lng: 20 })),
      null,
      PHONE,
    ).zoom,
    16,
  );
});
test("the zoom stays within the trip's limits", () => {
  assert.equal(
    firstLook(
      [
        { lat: 0, lng: 0 },
        { lat: 50, lng: 100 },
      ],
      null,
      { ...PHONE, min: 9 },
    ).zoom,
    9,
  );
});
test("3,000 places take no noticeable time", () => {
  const many = around(...CITY, 3000, 20);
  const t = performance.now();
  firstLook(many, null, PHONE);
  assert.ok(performance.now() - t < 1500);
});
