// No test file can be forgotten: every one in test/ and test/api/ is in exactly one of the parts that GitHub runs.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { BY_NAME, PARTS, api, app, shards } from "../list.mjs";

const files = (dir) =>
  readdirSync(new URL(dir, import.meta.url))
    .filter((f) => f.endsWith(".mjs"))
    .map((f) => f.slice(0, -4));
test("each part of the run has its own tests, and together they are all of them", () => {
  for (const n of [1, 2, 3, 5]) {
    const parts = shards(n);
    assert.deepEqual(parts.flatMap((p) => p.app).sort(), app());
    assert.deepEqual(parts.flatMap((p) => p.api).sort(), api());
    assert.equal(parts.flatMap((p) => p.webkit).length, 1);
  }
});
test("a file is a test, or it is named as something else", () => {
  const named = (n) => PARTS.includes(n) || BY_NAME.some((x) => (x instanceof RegExp ? x.test(n) : x === n));
  for (const n of files("../")) assert.equal(app().includes(n), !named(n), n);
  for (const n of files("../api/")) assert.equal(api().includes(n), !(n === "helpers" || n.endsWith("-harness")), n);
  for (const n of PARTS) assert.ok(files("../").includes(n), `${n} is gone: take it out of test/list.mjs`);
});
test("GitHub runs every part that the tests are divided into", () => {
  const yml = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const listed = /part: \[([\d, ]+)\]/.exec(yml)?.[1].split(",").map(Number);
  const of = Number(/shard "?\$\{\{ matrix\.part \}\}\/(\d+)/.exec(yml)?.[1]);
  assert.deepEqual(
    listed,
    Array.from({ length: of }, (_, i) => i + 1),
  );
});
