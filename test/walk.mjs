// Random paths through the real screens, on a phone and on a wide screen: every screen keeps its word, and the phone's Back
// always leads out. (Single cases: test/screens.mjs.)   test/local.sh walk   SEED=7 STEPS=400 test/local.sh walk: another path
import { done, ok, open, sampleTrip, sleep } from "./helpers.mjs";

const t = await sampleTrip();
const PHONE = { viewport: { width: 390, height: 844 } };
const DESK = { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } };
const page = `/${t.slug}/`;
const there = (d) => new URL(d.p.url()).pathname === page;
const list = (d) => d.gone("#back");
/** The phone's own Back. */
const phoneBack = async (d) => {
  await d.p.goBack().catch(() => {});
  await sleep(250);
};
const follow = (d, hash) =>
  d.p.evaluate((h) => {
    const a = document.createElement("a");
    a.href = h;
    document.body.append(a);
    a.click();
    a.remove();
  }, hash);

const SEED = Number(process.env.SEED) || 1;
const STEPS = Number(process.env.STEPS) || 160;
/** The same paths for the same seed (mulberry32). */
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
const TAPS = [
  "#back",
  "#back",
  "#menuBtn",
  "#homeBtn",
  "#tripBtn2",
  "#meetBtn",
  "#menuPeople",
  "#adminBtn",
  "#addBtn",
  "#edit",
  "#noteEdit",
  "#noteCancel",
  "#noteDiscard",
  "#hist",
  "#briefEdit",
  "#bc",
  "#actBtn",
  "#actFilter",
  "#meetPick",
  "#f-pick",
  "#pinHere",
  "#pinCancel",
  "#fOpen",
  "#sOpen",
  "#tqx",
  "#hideDone",
  "#offBtn",
  "#handle",
  "#notSaved",
  "#at-trip",
  "#at-cats",
  "#at-history",
  "#at-look",
  "#leaveUnsaved",
  ".pdialog .primary",
  "#f-discard",
  "#f-discard2",
  "#f-over",
  "#importPlaces",
  "#at-places",
  "#undoBtn",
  "#scroll .card",
  "#chips .chip",
  "#subchips .chip",
  "#ideas .chip",
  ".tags .tag",
  ".meetrow",
  ".alink",
];
const FIELDS = ["#bt", "#f-name", "#f-notes", "#noteText", "#meetNote", "#tq", "#tripSettings input"];
/** What the page looks like, in one look. */
const look = (d) =>
  d.p.evaluate(() => {
    const q = (/** @type {string} */ x) => /** @type {any} */ (document.querySelector(x));
    const menu = q("#tripMenu");
    const text = q("#bt");
    return {
      screen: q(".dtitle")
        ? "place"
        : q("#f")
          ? "form"
          : q("#bt")
            ? "trip info, edited"
            : q(".meet, .meet-open")
              ? "meet"
              : q("#briefView")
                ? "trip"
                : q(".admin")
                  ? "settings"
                  : q(".people")
                    ? "people"
                    : q("#sheethead h2")?.id === "listTitle"
                      ? "list"
                      : q("#sheethead")?.textContent || "?",
      back: !!q("#back"),
      over:
        !!(menu && !menu.hidden) ||
        !!q(".top.searching") ||
        q("#fOpen")?.getAttribute("aria-expanded") === "true" ||
        !!q("#notSavedList") ||
        (!!q("#offPanel") && (innerWidth >= 744 || q("#sheet").getBoundingClientRect().top > innerHeight * 0.3)),
      asks: !!q("dialog[open]"),
      choosing: !!q("#pickHint"),
      broken: /Something went wrong/.test(document.body.textContent || ""),
      brief: text && text.value !== text.defaultValue ? text.value : null,
      name: q("#f-discard, #f-discard2") ? q("#f-name")?.value : null,
      pt: history.state?.pt,
    };
  });
for (const [size, options] of /** @type {[string, any][]} */ ([
  ["390 px", PHONE],
  ["1280 px", DESK],
])) {
  const d = await open(t, "anna", { ...options, reducedMotion: "reduce" });
  const rnd = random(SEED);
  const r = (/** @type {any[]} */ l) => l[Math.floor(rnd() * l.length)];
  const path = [];
  const wrong = /** @type {string[]} */ ([]);
  const been = new Set();
  await d.live();
  await d.click("#hintx").catch(() => {});
  for (let i = 0; i < STEPS && !wrong.length; i++) {
    const was = await look(d);
    const dice = rnd();
    let did = "";
    if (dice < 0.14 && (was.back || was.over)) {
      did = "the phone's Back";
      await d.p.goBack().catch(() => {});
    } else if (dice < 0.2) {
      did = "Escape";
      await d.p.keyboard.press("Escape");
    } else if (dice < 0.24) {
      did = "a link to a place";
      await follow(d, `#place/${r(["tasca", "pastelaria", "our-flat"])}`);
    } else if (dice < 0.28) {
      const pin = await d.p.evaluate((x) => {
        const w = /** @type {any} */ (window);
        const pts = w.__pinPts();
        const q = pts[Math.floor(x * pts.length)];
        if (!q || document.querySelector("dialog[open]")) return false;
        w.__map.fire("click", {
          latlng: w.__map.containerPointToLatLng([q.x, q.y]),
          containerPoint: { x: q.x, y: q.y },
        });
        return true;
      }, rnd());
      did = pin ? "a pin" : "";
    } else if (dice < 0.31) {
      did = "turned";
      const now = d.p.viewportSize();
      await d.p.setViewportSize({ width: now.height, height: now.width });
    } else if (dice < 0.42) {
      const f = r(FIELDS);
      if (
        (await d.p
          .locator(f)
          .first()
          .isVisible()
          .catch(() => false)) &&
        !was.asks
      ) {
        did = `types in ${f}`;
        await d.p
          .locator(f)
          .first()
          .fill(`x${i}`, { timeout: 1000 })
          .catch(() => {
            did += " (not reached)";
          });
      }
    } else {
      // what a finger can reach now
      const at = await d.p
        .evaluate(([list, a, b]) => {
          const hit = (/** @type {any} */ e) => {
            const q = e.getBoundingClientRect();
            const x = q.x + q.width / 2;
            const y = q.y + q.height / 2;
            const top = document.elementFromPoint(x, y);
            return q.width && top && (e === top || e.contains(top)) && !e.disabled;
          };
          const kinds = [...new Set(list)]
            .map((x) => [x, [...document.querySelectorAll(x)].filter(hit)])
            .filter(([, l]) => l.length);
          if (!kinds.length) return null;
          const [kind, all] = kinds[Math.floor(a * kinds.length)];
          const e = all[Math.floor(b * all.length)];
          e.click();
          return `${kind} “${(e.textContent || "").trim().slice(0, 20)}”`;
        }, /** @type {any} */ ([TAPS, rnd(), rnd()]))
        .catch(() => null);
      did = at || "";
    }
    if (!did) continue;
    path.push(did);
    await sleep(120);
    const bad = (/** @type {string} */ x) => {
      wrong.push(`${x} (step ${i}, seed ${SEED}: … ${path.slice(-8).join(" → ")})`);
    };
    if (!there(d)) {
      bad("left the trip with something open");
      break;
    }
    if (await d.count("[data-loading]")) await d.gone("[data-loading]");
    const now = await look(d);
    been.add(now.screen);
    if (now.broken) bad("something went wrong");
    if (now.choosing && !["form", "meet"].includes(now.screen)) bad(`still choosing a point, in ${now.screen}`);
    if (was.brief && now.brief !== was.brief && !/types in|#bc|#leaveUnsaved/.test(did))
      bad("the trip info that was typed is gone");
    if (
      was.screen === "form" &&
      was.name &&
      now.screen !== "form" &&
      !/#f-discard2|Save/.test(did) &&
      !(await d.toasted("Kept as a draft", 1500)) &&
      !(await d.count("#toast"))
    )
      bad("a form went without a word");
    if (now.back !== (now.screen !== "list")) bad(`${now.screen}: ${now.back ? "a" : "no"} Back button`);
    if (
      (now.back || now.over) &&
      !(await d.until(() => history.state?.pt === 1, undefined, 3000)) &&
      ((x) => x.back || x.over)(await look(d))
    )
      bad(`${now.screen}: the phone's Back would leave the trip`);
  }
  ok(
    `${size}: ${path.length} random steps, and every screen keeps its word`,
    !wrong.length,
    wrong.join(" | ") || [...been].join(", "),
  );
  // And out again, with the phone's Back alone.
  let n = 0;
  for (; n < 12 && there(d); n++) {
    if (await d.count("#leaveUnsaved")) await d.click("#leaveUnsaved");
    const x = await look(d);
    if (!x.back && !x.over && !x.pt) break;
    await phoneBack(d);
  }
  ok(`${size}: the phone's Back leads to the bare list`, there(d) && n < 12 && (await list(d)), `${n} times`);
  await d.ctx.close();
}
await done();
