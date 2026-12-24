// The 3D toy of the home page: its file (scripts/toy/pack.mjs writes it, web/src/ui/home/toy/mesh.ts reads it), and how it
// moves (motion.ts). How it looks: test/home.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import { inShell } from "../../scripts/build/offline-manifest.ts";
import { flatten, writeMesh } from "../../scripts/toy/pack.mjs";
import { FINE, direction, readMesh } from "../../web/src/ui/home/toy/mesh.ts";
import { NOD, REACH, front, move, pulled, push, still, turn } from "../../web/src/ui/home/toy/motion.ts";

const SMALL = {
  positions: [0, 0, 0, 1600, -3, 70, -1600, 1525, -900, 5, 6, 7],
  directions: [
    [0, 0, 1],
    [0, 0, -1],
    [0.6, -0.8, 0],
    [-0.48, 0.64, -0.6],
  ],
  open: [255, 0, 128, 129],
  indices: [0, 1, 2, 2, 1, 3, 0, 2, 3],
  parts: [2, 0, 1],
};
const near = (a, b, most, what) => assert.ok(Math.abs(a - b) <= most, `${what}: ${a}, not ${b}`);

test("what is written is read again", () => {
  const mesh = readMesh(writeMesh(SMALL));
  assert.deepEqual([...mesh.indices], SMALL.indices);
  assert.deepEqual(mesh.parts, SMALL.parts);
  SMALL.open.forEach((open, i) => {
    assert.deepEqual([...mesh.points.slice(i * 4, i * 4 + 4)], [...SMALL.positions.slice(i * 3, i * 3 + 3), open]);
    SMALL.directions[i].forEach((part, axis) => near(mesh.normals[i * 4 + axis] / 32767, part, 0.004, `point ${i}`));
  });
});
test("a direction keeps to a third of a degree, all around", () => {
  for (let i = 0; i < 2000; i++) {
    const y = 1 - (2 * (i + 0.5)) / 2000;
    const r = Math.sqrt(1 - y * y);
    const wanted = [Math.cos(i * 2.4) * r, y, Math.sin(i * 2.4) * r];
    const flat = flatten(wanted);
    assert.ok(flat.every((n) => Number.isInteger(n) && Math.abs(n) <= FINE));
    const got = direction(...flat);
    const apart = Math.hypot(...got.map((part, axis) => part - wanted[axis]));
    assert.ok(apart < (Math.PI / 180) * 0.33, `${wanted} became ${got}`);
  }
});
test("another file, a cut off or a damaged one is refused, so the flat picture stays", () => {
  const bytes = writeMesh(SMALL);
  assert.throws(() => readMesh(new TextEncoder().encode("<!doctype html>")), /not the toy/);
  assert.throws(() => readMesh(bytes.slice(0, -4)), /cut off/);
  assert.throws(() => readMesh(Uint8Array.from([...bytes, 1])), /damaged/);
  assert.throws(() => writeMesh({ ...SMALL, indices: [1, 0, 2, 3, 0, 1, 1, 2, 3] }), /order/);
});
test("the toy itself is small, whole, and fits where the picture was", () => {
  const file = readFileSync(new URL("../../web/src/ui/home/toy/toy.bin", import.meta.url));
  assert.ok(file.length < 60_000, `${file.length} bytes`);
  const { points, normals, indices, parts } = readMesh(new Uint8Array(inflateRawSync(file)));
  assert.equal(parts.length, 4);
  assert.ok(parts.every((n) => n > 500) && indices.length > 20_000);
  assert.equal(points.length, normals.length);
  assert.ok(points.every((n) => Math.abs(n) <= 1700));
});

test("phones don't store it, but they do store the logo and the flat picture", () => {
  for (const file of ["/assets/toy-Co7u9ghT.bin", "/assets/toy-a_b-C1.js"]) assert.ok(!inShell(file), file);
  for (const file of ["/tripo.svg", "/word.svg", "/assets/Home-Co7u9ghT.js"]) assert.ok(inShell(file), file);
});

/** Seconds until it is at rest, or Infinity. */
const untilStill = (pose, mode, to) => {
  for (let i = 1; i < 1200; i++) if (!move(pose, mode, 1 / 60, to)) return i / 60;
  return Infinity;
};
test("a drag turns it all the way round, and it nods only so far", () => {
  const pose = still();
  for (let i = 0; i < 40; i++) turn(pose, 0.05, 0.05, 0.016);
  assert.ok(pose.yaw > 2 * Math.PI, "round and further");
  assert.equal(pose.pitch, NOD);
  for (let i = 0; i < 80; i++) turn(pose, 0, -0.05, 0.016);
  assert.equal(pose.pitch, -NOD);
});
test("let go of, it goes on a little and comes to rest", () => {
  const pose = still();
  turn(pose, 0.1, 0, 0.016);
  const { yaw } = pose;
  assert.ok(untilStill(pose, "free") < 4);
  assert.ok(pose.yaw > yaw + 0.5 && pose.yaw < yaw + 4, `from ${yaw} to ${pose.yaw}`);
  assert.deepEqual(pose.speed, { yaw: 0, pitch: 0, x: 0, y: 0 });
});
test("then it faces the front again, by the shorter way", () => {
  for (const [from, to] of [
    [1, 0],
    [4, 2 * Math.PI],
    [-9, -2 * Math.PI],
  ]) {
    near(front(from), to, 1e-9, "the front");
    const pose = { ...still(), yaw: from, pitch: 0.7 };
    move(pose, "home", 0.3);
    assert.ok(Math.abs(pose.yaw - to) < Math.abs(from - to), "on its way there");
    assert.ok(untilStill(pose, "home") < 4);
    assert.deepEqual([pose.yaw, pose.pitch], [0, 0]);
  }
});
test("it is pulled along a little, springs back, and then nothing moves any more", () => {
  assert.ok(pulled(0.1) > 0.02 && pulled(50) <= REACH && pulled(-50) >= -REACH);
  const pose = still();
  const to = { x: pulled(1), y: -0.05 };
  assert.ok(untilStill(pose, "held", to) < 2);
  assert.deepEqual([pose.x, pose.y], [to.x, to.y]);
  move(pose, "free", 0.12);
  assert.ok(pose.x < to.x);
  assert.ok(untilStill(pose, "free") < 3);
  assert.deepEqual([pose.x, pose.y], [0, 0]);
});
test("arrow keys push it, and a slow phone sees the same as a fast one", () => {
  const [fast, slow] = [still(), still()];
  for (const pose of [fast, slow]) push(pose, 1, 0);
  for (let i = 0; i < 60; i++) move(fast, "free", 1 / 120);
  for (let i = 0; i < 10; i++) move(slow, "free", 1 / 20);
  assert.ok(fast.yaw > 0.2);
  near(slow.yaw, fast.yaw, 0.01, "after half a second");
});
