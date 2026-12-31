// How things move: the map glides as a whole and gives way to a finger, a page of a trip is never white, what closes fades,
// a photo grows out of its small one, messages make room for each other, and the keys of the list beside the map.
// (How smooth it is can't be said here: these computers draw the map without a graphics card.)   test/local.sh motion
import { BASE, done, mapDrawn, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const SMALL_SCREEN = { viewport: { width: 390, height: 844 } };

/** From the next page on, each frame counts as this many milliseconds, however long it really took. */
const everyFrame = (d, ms) =>
  d.ctx.addInitScript((ms) => {
    const real = requestAnimationFrame.bind(window);
    let now = performance.now();
    let last = 0;
    window.requestAnimationFrame = (f) =>
      real((at) => {
        if (at !== last) now += ms;
        last = at;
        f(now);
      });
  }, ms);
/** Do this, and write down what the map does until it rests. */
const watchMap = async (d, act) => {
  await d.p.evaluate(() => {
    const w = /** @type {any} */ (window);
    const seen = (w.__seen = { zooms: [], holes: 0, ended: 0 });
    const box = document.querySelector("#map").getBoundingClientRect();
    const step = () => {
      seen.zooms.push(w.__map.getZoom());
      const c = document.querySelector(".maplibregl-canvas")?.getBoundingClientRect();
      if (c && (c.left > box.left + 1 || c.right < box.right - 1 || c.top > box.top + 1 || c.bottom < box.bottom - 1))
        seen.holes++;
    };
    const end = () => seen.ended++;
    w.__on = [step, end];
    w.__map.on("zoom", step).on("zoomend", end);
  });
  await act();
  await d.until(() => /** @type {any} */ (window).__seen.ended > 0);
  await sleep(100);
  return d.p.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__map.off("zoom", w.__on[0]).off("zoomend", w.__on[1]);
    return w.__seen;
  });
};
const zoom = (d) => d.p.evaluate(() => /** @type {any} */ (window).__map.getZoom());
const view = (d) =>
  d.p.evaluate(() => {
    const m = /** @type {any} */ (window).__map;
    const { lat, lng } = m.getCenter();
    return [lat, lng, m.getZoom()].map((x) => x.toFixed(4)).join(" ");
  });

/* ---------- the map ---------- */
const A = await open(t, "anna", SMALL_SCREEN);
const { p } = A;
await everyFrame(A, 30);
await p.reload();
await A.loaded();
await mapDrawn(A, 60_000);
const set = (d, z) =>
  d.p.evaluate((z) => /** @type {any} */ (window).__map.setView([38.7115, -9.1393], z, { animate: false }), z);
await set(A, 13);
const goesIn = await watchMap(A, () => A.openPlace("tasca"));
ok(
  "a place that is opened: the map glides there, step by step",
  goesIn.zooms.length > 5 && goesIn.zooms.every((z, i) => !i || z >= goesIn.zooms[i - 1]) && (await zoom(A)) === 16,
  goesIn.zooms.map((z) => z.toFixed(1)).join(" "),
);
const goesOut = await watchMap(A, A.back);
ok(
  "and back: at every step it is drawn over the whole screen",
  goesOut.zooms.length > 5 && !goesOut.holes && Math.abs((await zoom(A)) - 13) < 0.001,
  `${goesOut.zooms.length} steps, ${goesOut.holes} with a hole`,
);
const stopped = await watchMap(A, () =>
  p.evaluate(() => {
    const m = /** @type {any} */ (window).__map;
    m.setView([38.7139, -9.1394], 17);
    let steps = 0;
    m.on("zoom", () => {
      if (++steps === 4) m.getContainer().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
  }),
);
const at = await zoom(A);
await sleep(500);
ok(
  "a finger on the map stops it where it is",
  stopped.ended === 1 && at > 13.2 && at < 16.8 && (await zoom(A)) === at,
  `zoom ${at.toFixed(2)}`,
);

const S = await open(t, "anna", SMALL_SCREEN);
await everyFrame(S, 120);
await S.p.reload();
await S.loaded();
await S.until(() => !!(/** @type {any} */ (window).__map));
await set(S, 13);
await watchMap(S, () => S.openPlace("tasca")); // (one slow glide alone may have met something else)
await watchMap(S, S.back);
const jumps = await watchMap(S, () => S.openPlace("tasca"));
ok("on a phone that is too slow for it the map jumps from then on", jumps.zooms.length <= 1, `${jumps.zooms.length}`);
await S.ctx.close();
const R = await open(t, "anna", { ...SMALL_SCREEN, reducedMotion: "reduce" });
await set(R, 13);
const still = await watchMap(R, () => R.openPlace("tasca"));
ok("and always for who asked for less motion", still.zooms.length <= 1, `${still.zooms.length}`);
await R.ctx.close();

/* ---------- a search leaves nothing behind ---------- */
await set(A, 13);
const before = await view(A);
const search = async () => {
  await A.click("#sOpen");
  await p.fill("#tq", "tasca");
  return A.until(() => /** @type {any} */ (window).__map.getZoom() > 13.5);
};
ok("a search moves the map to what it finds", await search());
await A.click("#tqx");
ok("Cancel brings the map back to where it was", await until(async () => (await view(A)) === before), await view(A));
await search();
await sleep(600);
await p.evaluate(() => document.querySelector("#map").dispatchEvent(new WheelEvent("wheel", { bubbles: true })));
/** Where the map is once it rests. */
const rest = async () => {
  let was = "";
  await until(async () => {
    const now = await view(A);
    const same = now === was;
    was = now;
    if (!same) await sleep(400);
    return same;
  });
  return was;
};
const moved = await rest();
await A.click("#tqx");
await rest();
ok("unless the person has moved it meanwhile", (await view(A)) === moved, `${await view(A)}, was ${moved}`);

/* ---------- the open place's pin ---------- */
await A.openPlace("tasca");
await sleep(500);
const pin = await p.evaluate(() => ({
  name: document.querySelector(".pinname")?.textContent,
  title: document.querySelector(".dtitle").textContent,
  wide: document.querySelector(".pin.sel").getBoundingClientRect().width,
}));
ok(
  "the open place's pin has its name, and is much larger than the others",
  !!pin.name && pin.title.includes(pin.name) && pin.wide > 1.4 * 30,
  JSON.stringify(pin),
);

/* ---------- a photo ---------- */
/** What is moving, or is a picture of what has gone, right after this press. */
const right = (selector) =>
  p.evaluate((s) => {
    /** @type {any} */ (document.querySelector(s)).click();
    return new Promise((yes) => {
      requestAnimationFrame(() =>
        yes({
          gone: [...document.querySelectorAll(".going")].map((x) => x.className),
          moves: document
            .getAnimations()
            .filter((a) =>
              /** @type {any} */ (a.effect)?.getKeyframes().some((k) => /scale|translate/.test(k.transform)),
            )
            .map((a) => /** @type {any} */ (a.effect).target.className),
          inert: [...document.querySelectorAll(".going")].every((x) => !!x.closest("[inert]")),
        }),
      );
    });
  }, selector);
await p.evaluate(() =>
  document.querySelector("#handle").dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })),
);
await sleep(500);
ok(
  "the photo is there",
  await A.until(() => /** @type {any} */ (document.querySelector(".gpic img"))?.naturalWidth > 0),
);
await p.focus(".gpic");
const grows = await right(".gpic");
ok("a photo grows out of the small one", grows.moves.includes("vstrip"), JSON.stringify(grows));
await sleep(400);
const shrinks = await right("#photoClose");
ok(
  "and goes back into it, as a picture nobody can press",
  shrinks.moves.includes("vstrip") && shrinks.gone.length === 1 && shrinks.inert,
  JSON.stringify(shrinks),
);
ok("the focus is on it again", await A.until(() => !!document.activeElement?.closest(".gpic")));
ok("nothing of it stays", await A.gone(".going"));
await A.toList();

/* ---------- what closes, fades ---------- */
await A.click("#menuBtn");
await A.has("#tripMenu:not([hidden])");
await sleep(300);
const menu = await right("#menuBtn");
ok("the menu fades when it closes", menu.gone.length === 1 && menu.inert, JSON.stringify(menu));
ok("and is gone then", await A.gone(".going"));
await A.click("#fOpen");
await A.has("#fpanel");
const opens = await p.evaluate(() => document.querySelector("#scroll > .list").getAnimations().length);
await sleep(400);
const closes = await right("#fOpen");
ok(
  "the list slides down for the filters, and up again",
  !!opens && closes.moves.includes("list"),
  JSON.stringify(closes),
);
await A.gone(".going");

/* ---------- messages ---------- */
const B = await open(t, "ben");
must(await B.api("PATCH", "doc/places/sample-9", { hours: "9-17" }));
await A.has("#toast");
const swaps = await p.evaluate(() => {
  const first = document.querySelector("#toast");
  /** @type {any} */ (window).__first = first;
  return first.textContent;
});
await sleep(400);
must(await B.api("PATCH", "doc/places/sample-9", { hours: "9-18" }));
ok(
  "a new message is one of its own, not other words in the old one",
  await A.until((old) => {
    const now = document.querySelector("#toast");
    return now && now !== /** @type {any} */ (window).__first && now.textContent !== old;
  }, swaps),
  await A.toast(),
);
await sleep(400);
ok(
  "and it slides when something needs its place",
  await p.evaluate(() => {
    const toast = document.querySelector("#toast");
    document.getElementById("app").style.setProperty("--undo", "60px");
    return toast.getAnimations().some((a) => /** @type {any} */ (a).transitionProperty === "transform");
  }),
);
await B.ctx.close();

/* ---------- never white ---------- */
const W = await open(t, "anna", SMALL_SCREEN);
await W.p.route(/\/assets\/.*\.js/, () => {}); // the app never comes
const colours = async (path) => {
  await W.p.goto(BASE + path, { waitUntil: "commit" });
  await W.until(() => document.styleSheets.length > 0 && !!document.querySelector("#root"));
  return W.p.evaluate(() => {
    const root = document.querySelector("#root");
    const list = getComputedStyle(root, "::before");
    return [getComputedStyle(root).backgroundColor, list.backgroundColor, list.width, list.top].join(" ");
  });
};
for (const [scheme, map, panel] of [
  ["light", "rgb(244, 245, 243)", "rgb(255, 255, 255)"],
  ["dark", "rgb(29, 45, 50)", "rgb(21, 38, 42)"],
]) {
  await W.p.emulateMedia({ colorScheme: /** @type {any} */ (scheme) });
  await W.p.setViewportSize(SMALL_SCREEN.viewport);
  const phone = await colours(`/${t.slug}/`);
  ok(
    `${scheme}: before the app is there, the map's ground and the list on it`,
    phone === `${map} ${panel} 390px 422px`,
    phone,
  );
  await W.p.setViewportSize({ width: 1280, height: 800 });
  const beside = await colours(`/${t.slug}/`);
  ok(`${scheme}, wide: the list beside the map`, beside === `${map} ${panel} 410px 64px`, beside);
}
const home = await colours("/#trips");
ok("the home page has nothing of it", home.startsWith("rgba(0, 0, 0, 0)"), home);
await W.ctx.close();

/* ---------- beside the map ---------- */
const D = await open(t, "anna", { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } });
const press = (key) => D.p.keyboard.press(key);
const focused = () => D.p.evaluate(() => /** @type {any} */ (document.activeElement)?.dataset.id || "");
const ids = await D.cards();
await press("ArrowDown");
const first = await focused();
await press("ArrowDown");
const second = await focused();
await press("ArrowUp");
ok("the arrow keys go from card to card", first === ids[0] && second === ids[1] && (await focused()) === first);
await press("Enter");
await D.has(".dtitle");
const title = () => D.text(".dtitle");
const one = await title();
await press("ArrowDown");
ok("with a place open they go to the next one of the list", await until(async () => (await title()) !== one));
await press("Escape");
ok("and Back leads to the card of that one", await until(async () => (await focused()) === ids[1]), await focused());
await press("/");
await D.until(() => document.activeElement?.id === "tq");
await press("ArrowDown");
ok("from the search they lead to the first card", (await focused()) === ids[0], await focused());
const inSearch = () => D.p.evaluate(() => document.activeElement?.id === "tq");
await press("/");
await D.until(() => document.activeElement?.id === "tq");
await D.p.keyboard.type("nothing is called this");
await press("Enter");
ok("Enter goes on typing when nothing was found", await inSearch());
await D.p.fill("#tq", one || "");
await press("Enter");
ok("else it goes to the first of what was found", (await focused()) === ids[0], await focused());
await press("Escape");
const isClosed = () => D.until(() => !document.querySelector(".searching") && document.activeElement?.id === "sOpen");
ok("Escape there closes the search, and its button has the focus", await isClosed());
await press("/");
await D.p.keyboard.type("a");
await D.p.focus("#chips .chip");
await press("Escape");
ok("and so it does on a chip", await isClosed());

// The first stop of the Tab key leads past the map and the chips.
await D.p.evaluate(() => {
  const first = document.body.insertBefore(document.createElement("button"), document.body.firstChild);
  first.focus();
  first.remove();
});
const focusedId = () => D.p.evaluate(() => document.activeElement?.id);
await press("Tab");
ok("the first stop of the Tab key is the way to the list", (await focusedId()) === "skip", await focusedId());
await press("Tab");
ok("the next is the map", (await focusedId()) === "map", await focusedId());
await press("Shift+Tab");
await press("Enter");
ok(
  "it leads to the list's heading",
  await D.until(() => document.activeElement?.id === "listTitle"),
  await focusedId(),
);
await press("Tab");
ok("and on to the menu", (await focusedId()) === "menuBtn", await focusedId());
await D.p.focus("#sortNear");
await press("ArrowDown");
ok(
  "nor where they choose something else",
  (await focused()) === "" && !(await D.has("#sortNear[aria-checked=true]", 300)),
);
const top = () => D.p.evaluate(() => document.querySelector("#sheet").getBoundingClientRect().top);
const under = await top();
await D.click("#menuBtn");
await D.click("#adminBtn");
await D.has("#at-area");
ok(
  "where the search is hidden, the panel takes its room",
  (await top()) === 12 && under === 64,
  `${under} → ${await top()}`,
);
await D.toList();
ok("and gives it back", await until(async () => (await top()) === under));
await done();
