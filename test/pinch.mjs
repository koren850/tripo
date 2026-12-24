// Map gestures: pinch in, pinch out, drag. The spot under the fingers stays under them all the
// way, whatever the speed of this computer: each move of the fingers waits until the page has handled the one before. Then
// how smooth it is on a slow phone (4x slower CPU), without the drawn map: test computers have no graphics card, and drawing it says nothing about phones.
//   test/local.sh pinch
import { done, mapDrawn, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const START = [[38.7115, -9.1393], 14];
/** A phone with the map at START, and fingers for it. */
async function phone(options) {
  const K = await open(t, "anna", options);
  const { p } = K;
  await K.until(() => !!(/** @type {any} */ (window).__map));
  const cdp = await K.ctx.newCDPSession(p);
  const box = await p.locator("#map").boundingBox();
  const fx = Math.round(box.x + box.width / 2);
  const fy = Math.round(box.y + 220); // above the drawer
  /** Until the map stands still. */
  const still = async () => {
    let last = "";
    await until(async () => {
      const now = await p.evaluate(() => {
        const m = /** @type {any} */ (window).__map;
        return JSON.stringify([m.getZoom(), m.getCenter(), m.getPane("mapPane").getBoundingClientRect().left]);
      });
      const same = now === last;
      last = now;
      if (!same) await sleep(250);
      return same;
    });
  };
  const start = async () => {
    await p.evaluate((v) => /** @type {any} */ (window).__map.setView(v[0], v[1], { animate: false }), START);
    await still();
  };
  const touch = (type, at) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
  /** Fingers along a path: at(0…1) says where they are. After each step: seen(k). */
  async function move(at, steps, seen) {
    await touch("touchStart", at(0));
    for (let i = 1; i <= steps; i++) {
      await touch("touchMove", at(i / steps));
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(0))));
      await seen?.(i / steps);
    }
    await touch("touchEnd", []);
  }
  /** Two fingers around the middle, from one distance to another (pixels). */
  const pinch = (from, to, seen) =>
    move(
      (k) => {
        const d = (from + (to - from) * k) / 2;
        return [
          [fx - d, fy],
          [fx + d, fy],
        ];
      },
      20,
      seen,
    );
  const drag = (dx, dy, seen) => move((k) => [[fx + dx * k, fy + dy * k]], 20, seen);
  const spot = (x, y) =>
    p.evaluate(
      ([x, y]) => {
        const { lat, lng } = /** @type {any} */ (window).__map.containerPointToLatLng([x, y]);
        return [lat, lng];
      },
      [x - box.x, y - box.y],
    );
  /** Where a spot is on the screen now. */
  const where = async (ll) => {
    const [x, y] = await p.evaluate((l) => {
      const m = /** @type {any} */ (window).__map;
      const q = m.latLngToContainerPoint(l);
      return [q.x, q.y];
    }, ll);
    return [x + box.x, y + box.y];
  };
  const zoom = () => p.evaluate(() => /** @type {any} */ (window).__map.getZoom());
  return { ...K, cdp, fx, fy, still, start, pinch, drag, spot, where, zoom };
}
const far = ([a, b], [x, y]) => Math.hypot(a - x, b - y);

const K = await phone();
const { p, still } = K;
await K.start();
await mapDrawn(K, 60_000);
const zooms = [await K.zoom()];
const drift = [];
const jumped = [];
for (const [from, to] of [
  [80, 180],
  [200, 90],
  [80, 130],
]) {
  const ll = await K.spot(K.fx, K.fy);
  let worst = 0;
  await K.pinch(from, to, async () => {
    worst = Math.max(worst, far(await K.where(ll), [K.fx, K.fy]));
  });
  const before = await K.where(ll);
  await still();
  drift.push(Math.round(worst));
  jumped.push(Math.round(far(await K.where(ll), before)));
  zooms.push(await K.zoom());
}
const [a, b, c, d] = zooms;
ok(
  "pinching zooms in and out, by as much as the fingers moved",
  b - a > 0.7 && b - c > 0.7 && d - c > 0.4,
  zooms.map((z) => z.toFixed(2)).join(" → "),
);
ok(
  "the spot under the fingers stays there while they pinch",
  Math.max(...drift) <= 12,
  `at most ${drift.join(", ")} px off`,
);
ok("the spot under the fingers stays there when they let go", Math.max(...jumped) <= 12, `${jumped.join(", ")} px`);
const slips = [];
const went = [];
for (const [dx, dy] of [
  [-150, -120],
  [160, 100],
]) {
  const ll = await K.spot(K.fx, K.fy);
  const from = await K.where(ll);
  let worst = 0;
  await K.drag(dx, dy, async (k) => {
    const at = await K.where(ll);
    worst = Math.max(worst, far(at, [K.fx + dx * k, K.fy + dy * k]));
    went[slips.length] = Math.round(far(at, from));
  });
  slips.push(Math.round(worst));
  await still();
}
// (Leaflet waits for the first 3 pixels before it calls it a drag; a step is up to 10.)
ok(
  "the map moves with the finger all the way, without a jump",
  Math.max(...slips) <= 14 && Math.min(...went) > 150,
  `at most ${slips.join(", ")} px behind, moved ${went.join(", ")} px`,
);
// after a jump of more than a screen the pins are still there (W2B: Leaflet's canvas wiped them until the next move)
await p.evaluate(() => /** @type {any} */ (window).__map.setView([38.7215, -9.1293], 15, { animate: false }));
await still();
ok(
  "after a jump of more than a screen the pins are drawn",
  await K.until(() =>
    [...document.querySelectorAll("#map canvas:not(.maplibregl-canvas)")].some((c) => {
      const x = /** @type {any} */ (c);
      const { data } = x.getContext("2d").getImageData(0, 0, x.width, x.height);
      for (let i = 3; i < data.length; i += 4) if (data[i]) return true;
      return false;
    }),
  ),
);
await K.ctx.close();

// How smooth: pins, list and drawer. Whatever else this computer is doing can only make it look worse, so the best of three counts.
const S = await phone();
await S.p.addInitScript(() => {
  const get = HTMLCanvasElement.prototype.getContext;
  /** @type {any} */ (HTMLCanvasElement.prototype).getContext = function (
    /** @type {any} */ kind,
    /** @type {any} */ ...a
  ) {
    return /^webgl/.test(kind) ? null : get.call(this, kind, ...a);
  };
});
await S.p.reload();
await S.loaded();
await S.has(".nomap");
await S.live();
await S.cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
const rounds = [];
for (let i = 0; i < 3; i++) {
  await S.start();
  await sleep(500);
  await S.p.evaluate(() => {
    // every frame's time, and the tasks that held up the page
    const w = /** @type {any} */ (window);
    w.__rec?.stop();
    const rec = (w.__rec = {
      frames: [],
      long: [],
      on: true,
      stop() {
        rec.on = false;
        seen.disconnect();
        return { frames: rec.frames, long: rec.long };
      },
    });
    const seen = new PerformanceObserver((l) => {
      for (const e of l.getEntries()) rec.long.push(e.duration);
    });
    seen.observe({ type: "longtask" });
    const tick = (at) => {
      rec.frames.push(at);
      if (rec.on) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await S.pinch(80, 180);
  await S.still();
  await S.pinch(200, 90);
  await S.still();
  await S.drag(-150, -120);
  await S.still();
  const { frames, long } = await S.p.evaluate(() => /** @type {any} */ (window).__rec.stop());
  const gaps = frames.slice(1).map((f, j) => f - frames[j]);
  rounds.push({
    frames: gaps.length,
    slow: gaps.filter((g) => g > 50).length,
    blocked: Math.round(long.reduce((sum, x) => sum + Math.max(0, x - 50), 0)),
  });
}
const best = (what) => Math.min(...rounds.map(what));
const all = rounds.map((r) => `${r.slow} of ${r.frames} frames over 50 ms, blocked ${r.blocked} ms`).join(" · ");
ok("smooth on a slow phone: few frames over 50 ms", best((r) => r.slow / r.frames) <= 0.1, all);
ok("the page isn't blocked during gestures", best((r) => r.blocked) < 400, all);
await done();
