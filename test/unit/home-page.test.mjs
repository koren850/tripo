// worker/home-page.ts: the page at "/" for strangers and search engines, and the files beside it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { HOME } from "../../lib/home.ts";
import { RESERVED_SLUGS } from "../../lib/schema.ts";
import { homePage } from "../../worker/home-page.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const PAGE = read("web/index.html").replaceAll("%BRAND%", "Tripopotamus");
const ask = (path, PUBLIC_HOME, headers = {}) =>
  homePage(new Request(`https://trips.example${path}`, { headers }), {
    PUBLIC_HOME,
    ASSETS: { fetch: async () => new Response(PAGE) },
  });
const textOf = async (path, open = "yes") => (await ask(path, open)).text();

test("nothing is listed until the host says so; the words are there either way", async () => {
  for (const value of [undefined, "", "no"]) {
    const res = await ask("/", value);
    const page = await res.text();
    assert.equal(res.headers.get("X-Robots-Tag"), null, "worker/headers.ts then adds noindex");
    assert.match(page, /<meta name="robots" content="noindex,nofollow"/);
    assert.ok(page.includes(HOME.title));
    assert.equal(await ask("/sitemap.xml", value), null);
    assert.equal(await ask("/llms.txt", value), null);
    assert.doesNotMatch(await textOf("/robots.txt", value ?? ""), /Sitemap/);
  }
});
test("a browser that is signed in here gets the page without the words, and no cache may keep it for others", async () => {
  const open = await ask("/", "yes");
  assert.equal(open.headers.get("Cache-Control"), "public, max-age=0, must-revalidate");
  assert.match(await open.text(), /id="before-app"/);
  for (const cookie of ["__Host-tm_host=x", "a=b; __Host-tm_abc123=x.y", "a=b;__Host-tm_abc123="]) {
    const res = await ask("/", "yes", { Cookie: cookie });
    assert.equal(res.headers.get("Cache-Control"), "private, no-cache", cookie);
    const page = await res.text();
    assert.doesNotMatch(page, /before-app|<h1>/, cookie);
    assert.match(page, /<div id="root"><\/div>/, cookie);
    assert.ok(page.includes('<link rel="canonical"') && page.includes("application/ld+json"), "the head is the same");
  }
  for (const other of ["a=b", "x__Host-tm_host=x", "theme=__Host-tm_"])
    assert.match(await (await ask("/", "yes", { Cookie: other })).text(), /before-app/, other);
});
test("with PUBLIC_HOME: one title, description, address and heading, and all the words", async () => {
  const res = await ask("/", "yes");
  const page = await res.text();
  assert.equal(res.headers.get("X-Robots-Tag"), "all");
  assert.doesNotMatch(page, /noindex/);
  for (const once of [
    /<title>/g,
    /<h1>/g,
    /name="description"/g,
    /name="robots"/g,
    /rel="canonical"/g,
    /property="og:image"/g,
  ])
    assert.equal(page.match(once)?.length, 1, String(once));
  assert.ok(page.includes('<link rel="canonical" href="https://trips.example/" />'));
  const texts = [HOME.title, HOME.lead, ...HOME.features.flat(), ...HOME.questions.flat()];
  for (const text of texts) assert.ok(page.includes(text.replace("{app}", "Tripopotamus")), text);
  assert.doesNotMatch(page, /\{app\}/);
  assert.match(page, /src="\/src\/main\.tsx"/, "the app still starts");
});
test("what it says for machines can be read, and says what the page says", async () => {
  const [, json] = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(await textOf("/"));
  const [website, app, questions] = JSON.parse(json)["@graph"];
  assert.deepEqual([website.name, website.url], ["Tripopotamus", "https://trips.example/"]);
  assert.equal(app.url, "https://trips.example/");
  assert.equal(app.offers.price, 0);
  assert.deepEqual(
    questions.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]),
    HOME.questions,
  );
  assert.match(await textOf("/robots.txt"), /Sitemap: https:\/\/trips\.example\/sitemap\.xml/);
  assert.match(await textOf("/sitemap.xml"), /<loc>https:\/\/trips\.example\/<\/loc>/);
  assert.match(await textOf("/llms.txt"), /^# Tripopotamus\n/);
});
test("robots.txt: assistants never read an invitation, and nothing at all until the host says so", async () => {
  /** The rules for a crawler: those of the group that names it, or else of the group for all. */
  const rules = (text, name) => {
    const groups = text.split("\n\n").map((group) => group.split("\n"));
    const group = [name, "*"].map((n) => groups.find((lines) => lines.includes(`User-agent: ${n}`))).find(Boolean);
    return group.filter((line) => !line.startsWith("User-agent"));
  };
  const [open, closed] = [await textOf("/robots.txt"), await textOf("/robots.txt", "")];
  for (const name of ["GPTBot", "ClaudeBot", "PerplexityBot"]) {
    assert.ok(rules(open, name).includes("Allow: /"));
    assert.ok(rules(open, name).includes("Disallow: /join/"));
    assert.deepEqual(rules(closed, name), ["Disallow: /"]);
  }
  for (const text of [open, closed]) {
    assert.ok(rules(text, "Googlebot").includes("Allow: /"), "it has to see the noindex");
    assert.ok(!rules(text, "Googlebot").includes("Disallow: /join/"), "it has to see the noindex");
  }
});
test("the pictures of the home page may be shown with it, everything else that is served without the Worker may not", () => {
  const blocks = read("static/_headers").split(/\n(?=\/)/);
  const free = blocks.filter((block) => block.includes("! X-Robots-Tag")).map((block) => block.split("\n")[0]);
  assert.deepEqual(free, ["/social.png", "/shot-*"]);
});
test("no other address is answered here, and trip pages stay hidden", async () => {
  for (const path of ["/lisbon-2027/", "/home", "/setup"]) assert.equal(await ask(path, "yes"), null);
  assert.match(PAGE, /<meta name="robots" content="noindex,nofollow"/);
  assert.match(read("static/_headers"), /\/\*\n(?: {2}.*\n)* {2}X-Robots-Tag: noindex, nofollow/);
});
test("the page that phones keep comes from an address no trip can have", () => {
  const [, path] = /const PAGE = "\/(\w+)"/.exec(read("web/sw.template.js"));
  assert.ok(RESERVED_SLUGS.includes(path));
});
test("the page has the same tags and classes as the app that takes over, so nothing jumps", async () => {
  /** Every tag with its classes, each once, in the order in which they first come. */
  const marks = (text) => [
    ...new Set(
      [...text.matchAll(/<([a-z]\w*)\b((?:[^>"{]|"[^"]*"|\{[^}]*\})*)>/g)].map(
        ([, tag, rest]) => tag + (/class(?:Name)?="([^"]*)"/.exec(rest)?.[1] ?? "").replace(/^(?=.)/, "."),
      ),
    ),
  ];
  const code = (file) => read(`web/src/ui/${file}`).replace(/\/\*[\s\S]*?\*\/|\/\/ .*/g, "");
  const page = await textOf("/");
  const toy = code("home/Toy.tsx")
    .split("return (")
    .pop()
    .replace(/className=\{[^}]*\}/, 'className="toy"');
  const intro = code("home/Intro.tsx").split("return (").pop().replace("<Toy />", toy);
  const onlyInTheApp = ["canvas"]; // drawn when the toy is there
  assert.deepEqual(
    marks(page.split('<main class="welcome">')[1].split("</main>")[0]),
    marks(intro).filter((m) => !onlyInTheApp.includes(m)),
  );
  const logo = (text) => /<svg className="logo"[\s\S]*?<\/svg>/.exec(text.replace("svg class=", "svg className="))[0];
  assert.deepEqual(marks(logo(page)), marks(logo(code("Tripo.tsx"))));
});
