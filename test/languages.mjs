// Every language that comes with the app, on a small phone: nothing sticks out at the side or loses its end, the page turns
// around where it is read from the right, only the chosen language is fetched, and it is there without a connection.
//   test/local.sh languages        SHOTS=<folder>: pictures of every screen, to look at · ONLY=ar,hi: just these
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { BASE, device, done, must, ok, open, sampleTrip, sleep } from "./helpers.mjs";

const PHONE = { viewport: { width: 360, height: 740 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 };
const dir = process.env.SHOTS;
if (dir) mkdirSync(dir, { recursive: true });
const folder = new URL("../translations/", import.meta.url);
const all = readdirSync(folder)
  .filter((f) => f.endsWith(".json"))
  .map((f) => [f.slice(0, -5), JSON.parse(readFileSync(new URL(f, folder), "utf8"))]);
const chosen = process.env.ONLY?.split(",");
const languages = all.filter(([code]) => !chosen || chosen.includes(code));
const RTL = ["ar", "he", "ur"];

/** What is wider than the screen, and which buttons hide the end of their text. */
const wide = (d) =>
  d.p.evaluate(() => {
    const out =
      document.documentElement.scrollWidth > innerWidth
        ? [`the page is ${document.documentElement.scrollWidth} wide`]
        : [];
    const name = (x) => `${x.id || x.className || x.tagName} “${(x.textContent || "").trim().slice(0, 40)}”`;
    for (const x of document.querySelectorAll("button, input, select, textarea, h1, h2, h3, a.btn")) {
      const r = x.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(x).visibility === "hidden") continue;
      let sideways = false; // in a row that can be pushed sideways
      for (let p = x.parentElement; p; p = p.parentElement)
        if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1)
          sideways = true;
      if (!sideways && (r.left < -1 || r.right > innerWidth + 1))
        out.push(`${name(x)} ${Math.round(r.left)}…${Math.round(r.right)}`);
      if (x.tagName === "BUTTON" && x.scrollWidth > x.clientWidth + 2 && getComputedStyle(x).overflowX !== "visible")
        out.push(`${name(x)} is cut`);
    }
    return out;
  });
/** The language files a phone asks for. */
const fetched = (d) => {
  const files = new Set();
  d.ctx.on("request", (r) => {
    const file = /\/assets\/lang-(\w+)\.json/.exec(r.url());
    if (file) files.add(file[1]);
  });
  return files;
};

/* ---------- the home page, as a stranger ---------- */
{
  const S = await device(PHONE);
  const files = fetched(S);
  await S.p.goto(`${BASE}/#`);
  const options = await S.until(() => {
    const list = [...document.querySelectorAll(".footlang option")].map((o) => o.getAttribute("value"));
    return list.length > 1 && list;
  });
  ok(
    "the home page offers English and every language there is",
    JSON.stringify([...options].sort()) === JSON.stringify(["en", ...all.map(([code]) => code)].sort()),
    options.join(" "),
  );
  ok("English fetches no other language", !files.size, [...files].join(" "));
  for (const [code, pack] of languages) {
    files.clear();
    await S.p.locator(".footlang select").selectOption(code);
    const title = pack.strings["Which languages are there?"];
    const there = await S.until((x) => document.querySelector(".homepage").textContent.includes(x), title);
    const direction = await S.p.evaluate(() => document.documentElement.dir);
    const bad = await wide(S);
    ok(
      `${code}: the home page fits, and fetched nothing but its own language`,
      there && !bad.length && [...files].join() === code && direction === (RTL.includes(code) ? "rtl" : "ltr"),
      `${there ? "" : "not translated · "}${direction} · ${[...files].join(" ")} · ${bad.join(" · ")}`,
    );
    if (dir) {
      await S.p.evaluate(() => document.querySelector(".homepage").scrollTo(0, 0));
      await sleep(300);
      await S.p.screenshot({ path: `${dir}/${code}-0-home.png` });
    }
  }
  await S.ctx.close();
}

/* ---------- a trip ---------- */
const t = await sampleTrip();
for (const [code, { name }] of all)
  must(await t.api(t.owner, "POST", "admin/strings", { lang: code, name, strings: {} }));
const A = await open(t, "anna", { ...PHONE, worker: true });
await A.live();
await A.click("#hintx").catch(() => {});
for (const [code, { strings }] of languages) {
  const bad = [];
  const look = async (screen) => {
    if (dir) {
      await sleep(400);
      await A.p.screenshot({ path: `${dir}/${code}-${screen}.png` });
    } else await sleep(60);
    bad.push(...(await wide(A)).map((x) => `${screen}: ${x}`));
  };
  await A.click("#menuPeople");
  await A.click(`#sheet .langsel button[lang="${code}"]`);
  const there = await A.says("#sheet", strings.Language);
  await A.has(".people .pon");
  await look("1-people");
  await A.toList();
  await A.click("#menuBtn");
  await look("menu");
  await A.click("#tripBtn2");
  await A.has("#briefView");
  await look("2-trip-info");
  await A.toList();
  await look("3-list");
  await A.click("#fOpen");
  await look("4-filters");
  await A.click("#fOpen");
  await A.openPlace("tasca");
  await look("5-place");
  await A.click("#edit");
  await A.has("#f-name");
  await look("6-form");
  await A.toList();
  await A.click("#adminBtn");
  await A.click("#at-trip");
  await A.has("#tripSettings");
  await look("7-settings");
  await A.click("#back");
  await A.click("#at-history");
  await A.has(".arow");
  await A.click("#actFilter");
  await look("8-history");
  await A.toList();
  ok(`${code}: every screen of a trip fits`, there && !bad.length, bad.join(" · "));
}

/* ---------- from right to left ---------- */
{
  await t.api(t.owner, "PATCH", "doc/places/tasca", {
    name: "The invented tavern of the three grey cats",
    book: true,
    bookHow: "Call the day before",
    open: { mon: [["17:00", "00:00"]] },
  });
  const R = await open(t, "ben", { ...PHONE, locale: "en-GB" });
  await R.click("#hintx").catch(() => {});
  await R.click("#menuBtn");
  ok("the menu has the language by its own name", (await R.text("#langBtn")).trim() === "English");
  await R.click("#langBtn");
  ok(
    "and leads straight to the choice",
    await R.until(() => {
      const at = document.activeElement;
      const { top, bottom } = at.getBoundingClientRect();
      return at.matches('.langsel [aria-pressed="true"]') && top > 0 && bottom < innerHeight;
    }),
  );
  await R.click('#sheet .langsel button[lang="he"]');
  await R.until(() => document.documentElement.dir === "rtl");
  await R.toList();
  const corners = await R.until(() => {
    const [save, close] = ["#offBtn", "#offClose"].map((id) => document.querySelector(id));
    if (!save || !close) return false;
    const [a, b] = [save, close].map((x) => x.getBoundingClientRect());
    const [right, left] = [save, close].map((x) => getComputedStyle(x));
    return (
      Math.abs(a.left - b.right) < 1 &&
      [right.borderTopLeftRadius, left.borderTopRightRadius].every((r) => r === "0px") &&
      [right.borderTopRightRadius, left.borderTopLeftRadius].every((r) => r !== "0px")
    );
  });
  ok("the offline button and what closes it look like one, round at both ends", corners);
  await R.openPlace("tasca");
  /** Where some letters of a text stand: [left, right]. */
  const at = (selector, from, to) =>
    R.p.evaluate(
      ([s, a, b]) => {
        const walk = document.createTreeWalker(document.querySelector(s), NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        const text = walk.nextNode();
        range.setStart(text, Number(a));
        range.setEnd(text, Number(b));
        const { left, right } = range.getBoundingClientRect();
        return [left, right];
      },
      [selector, from, to],
    );
  await R.has(".pinname");
  const edge = await R.p.evaluate(() => document.querySelector(".pinname").getBoundingClientRect().left);
  ok("a long Latin name on the map keeps its beginning", (await at(".pinname", 0, 1))[0] >= edge);
  const hours = "#sheet .week .range bdi";
  ok("opening hours run from left to right", (await at(hours, 0, 5))[1] < (await at(hours, 6, 11))[0]);
  const gap = await R.p.evaluate(() => {
    const range = document.createRange();
    const p = document.querySelector(".bookbox p");
    range.selectNodeContents(p);
    return p.getBoundingClientRect().right - range.getBoundingClientRect().right;
  });
  ok("English words about booking stand on the right, like the Hebrew ones", gap < 2, `${gap}`);
  await R.ctx.close();
}

/* ---------- without a connection ---------- */
{
  const [code, { strings }] = languages.at(-1);
  await A.ctx.setOffline(true);
  await A.p.reload();
  await A.loaded();
  await A.click("#menuPeople");
  ok(`${code}: also after a new start without a connection`, await A.says("#sheet", strings.Language));
  await A.ctx.setOffline(false);
}
await done();
