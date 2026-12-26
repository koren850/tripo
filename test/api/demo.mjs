// npm run demo, as a person runs it: it starts, its links work, Ctrl+C ends it, and nothing stays behind. (It starts a
// server of its own, beside the one test/api.sh gives.)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const left = () => readdirSync(tmpdir()).filter((f) => f.startsWith("tripopotamus-"));
const before = left();
const demo = spawn(process.execPath, [fileURLToPath(new URL("../../scripts/demo.mjs", import.meta.url)), "--no-open"], {
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, PORT: String(Number(process.env.TEST_PORT || 8788) + 60), STATE: "" }, // as in a terminal
});
let out = "";
demo.stdout.on("data", (d) => {
  out += d;
});
demo.stderr.on("data", (d) => {
  out += d;
});
const ended = new Promise((r) => demo.on("close", r));
process.on("exit", () => demo.kill("SIGTERM"));

const ready = new Promise((r) =>
  demo.stdout.on("data", () => {
    if (out.includes("Press Ctrl+C to stop")) r(true);
  }),
);
assert.equal(
  await Promise.race([ready, ended.then(() => false), new Promise((r) => setTimeout(() => r(false), 240_000).unref())]),
  true,
  out,
);
assert.doesNotMatch(out, /Warning/, "nothing on the way that a person needn't know");
const links = out.match(/http:\/\/localhost:\d+\/join\/\S+/g);
assert.equal(links?.length, 3, out);

process.env.BASE = new URL(links[0]).origin; // read when the helpers are loaded
const { createPasskey, join, ok, phone } = await import("./helpers.mjs");
const roles = [];
for (const link of links) {
  const p = await join(phone(), link);
  const id = /\/join\/([a-z0-9]+)/.exec(link)?.[1];
  const { me, docs, roster } = ok(await p.get(`/t/${id}/api/docs`));
  roles.push(`${me.name} ${me.role}`);
  assert.ok(
    docs.filter((d) => d.col === "places").length >= 25 &&
      docs.some((d) => d.col === "meet") &&
      docs.some((d) => d.col === "marks"),
    "the trip is full",
  );
  assert.equal(roster.length, 5);
  if (me.role === "owner" || me.name === "Anna") {
    await createPasskey(p, `/t/${id}/api`);
    assert.equal(ok(await p.get(`/t/${id}/api/docs`)).me.role, "owner");
  }
}
console.log(`  ✓ three links: ${roles.join(", ")}`);

const { port } = new URL(links[0]);
demo.kill("SIGINT");
assert.equal(await ended, 0, out);
assert.equal(
  await fetch(`http://localhost:${port}/`).then(
    () => "answers",
    () => "gone",
  ),
  "gone",
);
assert.deepEqual(
  left().filter((f) => !before.includes(f)),
  [],
);
console.log("  ✓ Ctrl+C: the server is gone, and so is its data");
process.exit(0);
