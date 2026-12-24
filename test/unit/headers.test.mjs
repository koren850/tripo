// The pages are served without running the Worker, so their headers are written twice: worker/headers.js and static/_headers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SECURITY, secure } from "../../worker/headers.js";
import { STYLE } from "../../worker/look.js";

test("static/_headers has the Worker's list", () => {
  const lines = readFileSync(new URL("../../static/_headers", import.meta.url), "utf8").split("\n");
  const start = lines.indexOf("/*") + 1;
  const block = [];
  for (let i = start; /^\s+\S/.test(lines[i]); i++) block.push(lines[i].trim());
  assert.ok(start > 0);
  assert.deepEqual(
    Object.fromEntries(block.map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()])),
    SECURITY,
  );
  assert.ok(
    lines.every((l) => l.length <= 2000),
    "Cloudflare's limit for a line",
  );
});

test("secure: adds the list, keeps what the answer says itself", () => {
  const r = secure(new Response("x", { headers: { "Referrer-Policy": "same-origin", "Cache-Control": "private" } }));
  assert.deepEqual(
    [r.headers.get("Referrer-Policy"), r.headers.get("Cache-Control"), r.headers.get("X-Frame-Options")],
    ["same-origin", "private", "DENY"],
  );
  assert.equal(secure(new Response("x")).headers.get("Cache-Control"), "no-store");
});

test("the Worker's own pages have the app's colours", () => {
  const css = readFileSync(new URL("../../web/src/styles/tokens.css", import.meta.url), "utf8");
  const colours = (text) => Object.fromEntries([...text.matchAll(/--([\w-]+): (#\w+);/g)].map((m) => [m[1], m[2]]));
  const app = { light: colours(css.split("@media")[0]), dark: colours(css.split("@media")[1]) };
  const [light, dark] = STYLE.split("@media").map(colours);
  const expected = ({ panel, ink, muted, control, accent, danger, ...more }, bg) => ({
    ...{ bg, panel, ink, muted, line: control, accent },
    ...{ on: more["accent-ink"], bad: danger },
  });
  assert.deepEqual(light, expected(app.light, app.light.tint));
  assert.deepEqual(dark, expected(app.dark, app.dark.bg));
});
