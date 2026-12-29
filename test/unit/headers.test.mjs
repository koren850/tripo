// The pages are served without running the Worker, so their headers are written twice: worker/headers.ts and static/_headers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SECURITY, secure } from "../../worker/headers.ts";
import { page as setupPage } from "../../worker/host/page.ts";
import { STYLE } from "../../worker/look.ts";
import { SCENES, colorOf, scene } from "../../worker/scene.ts";
import { PRESETS } from "../../lib/presets.ts";
import { fontRules } from "../../scripts/build/page-fonts.ts";
import { inShell } from "../../scripts/build/offline-manifest.ts";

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

test("the picture on an invitation is the one of the home screen", () => {
  const app = readFileSync(new URL("../../web/src/ui/home/Scene.tsx", import.meta.url), "utf8");
  const shapes = (text) => [...text.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
  const drawn = [...Object.keys(SCENES), "none"].flatMap((kind) => shapes(scene(kind, "#123456")));
  const missing = shapes(app).filter((d) => !drawn.includes(d));
  assert.ok(shapes(app).length > 30);
  assert.deepEqual(missing, [], "Scene.tsx was changed: change worker/scene.ts too");
  for (const preset of Object.keys(PRESETS)) if (app.includes(`  ${preset}: (`)) assert.ok(SCENES[preset], preset);
  assert.equal(colorOf("trip01", undefined), colorOf("trip01", '"><script>'), "only a colour is taken");
});

test("the Worker's pages have the app's fonts, under a name that stays", () => {
  const css = `a{b:c}@font-face{src:url(/assets/x-1.woff2)format("woff2")}@font-face{src:url("./y-2.woff2")}`;
  assert.deepEqual(fontRules(css), [
    `@font-face{src:url(/assets/x-1.woff2)format("woff2")}`,
    `@font-face{src:url("/assets/y-2.woff2")}`,
  ]);
  assert.ok(!inShell("/assets/fonts.css") && inShell("/assets/x-1.woff2"));
});

test("/setup: a preview for chats, its own policy lets the fonts in, and nobody may list it", async () => {
  const res = setupPage(new Request("https://site.example/setup"), "x".repeat(20), false);
  const html = await res.text();
  assert.match(html, /<meta property="og:title" content="[^"]+: for the admin">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/site\.example\/social\.png">/);
  assert.match(html, /content="noindex,nofollow"/);
  assert.match(res.headers.get("Content-Security-Policy"), /style-src 'self' 'unsafe-inline'; font-src 'self'/);
});
