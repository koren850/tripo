// The map and the drawer without a finger or a mouse: the handle, where the focus goes when a screen opens and closes,
// Escape, less motion, the rows of the settings, and a road trip on a saved map with no connection.   test/local.sh keyboard
import { done, emptyTrip, must, ok, open, sampleTrip, saveMap, sleep, until } from "./helpers.mjs";

const D = await open(
  await sampleTrip("Sample trip", [
    [
      "flat-below",
      { name: "The flat below", cat: "stay", stayType: "apartment", guests: [], lat: 38.7205, lng: -9.145 },
    ],
  ]),
  "anna",
  { viewport: { width: 390, height: 844 } },
);
const p = D.p;
const key = (k) => p.keyboard.press(k);
const high = () =>
  p.evaluate(() => Math.round(innerHeight - document.getElementById("sheet").getBoundingClientRect().top));
/** What has the focus, in a word. */
const at = () =>
  p.evaluate(() => {
    const x = /** @type {any} */ (document.activeElement);
    return (
      x.dataset?.id || x.id || (x.className && String(x.className)) || `${x.tagName} ${x.textContent.slice(0, 40)}`
    );
  });
const isAt = (x) => until(async () => (await at()) === x);
const settled = async () => {
  let last = -1;
  await until(async () => {
    const h = await high();
    const same = h === last;
    last = h;
    return same;
  }, 5000);
  return last;
};
await D.click("#hintx").catch(() => {});

// The handle
await p.focus("#handle");
const half = await settled();
await key("ArrowUp");
const full = await settled();
ok("the handle: arrow up makes the drawer full", full > half + 200, `${half} → ${full}`);
await key("End");
const shut = await settled();
ok("End closes it", shut < 50, `${shut}`);
ok(
  "with the drawer closed, what is off the screen can't be reached",
  await p.evaluate(
    () =>
      /** @type {any} */ (document.getElementById("scroll")).inert &&
      /** @type {any} */ (document.getElementById("sheethead")).inert,
  ),
);
// It empties only once it is down: on the way it shows what it held.
const slid = await p.evaluate(async () => {
  const sheet = document.getElementById("sheet");
  const seen = () => getComputedStyle(document.getElementById("scroll")).visibility === "visible";
  const tall = () => innerHeight - sheet.getBoundingClientRect().top;
  /** @type {any} */ (document.querySelector("#handle")).click();
  await new Promise((r) => setTimeout(r, 900));
  /** @type {any} */ (document.querySelector("#handle")).dispatchEvent(
    new KeyboardEvent("keydown", { key: "End", bubbles: true }),
  );
  let blank = 0;
  let frames = 0;
  const end = performance.now() + 900;
  while (performance.now() < end) {
    await new Promise((r) => requestAnimationFrame(r));
    if (tall() > 60) {
      frames++;
      if (!seen()) blank++;
    }
  }
  return { blank, frames, after: seen() };
});
ok(
  "while it closes it is not blank; then nothing in it shows",
  slid.blank === 0 && slid.frames > 0 && !slid.after,
  JSON.stringify(slid),
);
await p.focus("#handle");
await key("Tab");
ok(
  "the Tab key doesn't reach what is in the closed drawer",
  !(await p.evaluate(() => !!document.activeElement?.closest("#scroll, #sheethead"))),
  await at(),
);
await p.focus("#handle");
await key("Enter");
ok("Enter opens it half", Math.abs((await settled()) - half) < 5);
ok(
  "the handle says what it does",
  /half open/.test((await p.getAttribute("#handle", "aria-label")) || "") &&
    (await p.getAttribute("#handle", "aria-expanded")) === "true",
);

// By mouse: one press is one step
await p.focus("#handle");
await key("End");
await settled();
await p.locator("#handle").click();
const once = await settled();
await sleep(500);
await p.locator("#handle").click();
ok(
  "a press on the handle is one step: half, then full",
  Math.abs(once - half) < 5 && Math.abs((await settled()) - full) < 5,
  `${once}`,
);
await p.locator("#handle").click();
await settled();

// A place and back
await p.focus('[data-id="tasca"]');
await key("Enter");
await D.has(".dtitle");
ok(
  "a place opens with the focus on its name",
  await until(async () => /Tasca/.test(await p.evaluate(() => document.activeElement?.textContent || ""))),
  await at(),
);
await key("Escape");
ok(
  "Escape goes back to the list, on the same card",
  (await D.gone(".dtitle")) && (await until(async () => (await at()) === "tasca")),
  await at(),
);
await p.evaluate(() => {
  const c = [...document.querySelectorAll("#scroll .card")];
  /** @type {any} */ (c[9]).focus({ preventScroll: true });
});
await key("Tab");
ok(
  "the Tab key never leaves the focus below the screen",
  await until(() =>
    p.evaluate(() => {
      const r = document.activeElement.getBoundingClientRect();
      return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
    }),
  ),
  await at(),
);
await p.evaluate(() => /** @type {any} */ (document.querySelector("#handle")).focus());
await key("ArrowDown");
await settled();

// The other screens
/** While a point is chosen: the plain cross, what the keys do, and the hint of the crosshair (a new place) or of a tap (meet here). */
const hints = () =>
  p.evaluate(() => {
    const c = (/** @type {string} */ q) => {
      const e = document.querySelector(q);
      return e ? getComputedStyle(e) : null;
    };
    return [
      c("#aim")?.visibility === "visible" && c("#aim")?.display !== "none" ? "visible" : "hidden",
      c(".pick-hint.bykey")?.display,
      (c(".crosshint") || c("#pickHint"))?.display,
    ].join();
  });
const low = await settled();
for (const [button, what] of [
  ["tripBtn2", "trip info"],
  ["meetBtn", "meet here"],
  ["adminBtn", "settings"],
  ["addBtn", "a new place"],
]) {
  if (button !== "addBtn") {
    await p.focus("#menuBtn");
    await key("Enter");
  }
  await until(async () => {
    await p.focus(`#${button}`);
    return (await at()) === button;
  });
  await key("Enter"); // (it fades in with the drawer half open)
  ok(
    `${what}: the focus is on its heading`,
    await until(() => p.evaluate(() => !!document.activeElement?.matches("#sheet h2"))),
    await at(),
  );
  if (what === "a new place") {
    await p.fill("#f-name", "Half a name");
    await key("Escape");
    ok(
      "Escape while writing only leaves the field",
      (await D.count("#f-name")) === 1 &&
        (await p.inputValue("#f-name")) === "Half a name" &&
        (await at()) !== "f-name",
      await at(),
    );
    await key("Escape");
    ok(
      "Escape while writing doesn't throw away what isn't saved",
      (await D.says("#toast", "Not saved yet")) && (await p.inputValue("#f-name")) === "Half a name",
    );
    await p.focus("#f-cat");
    await key("Escape");
    await sleep(300);
    ok("Escape from a choice doesn't throw away what isn't saved either", (await D.count("#f-name")) === 1);
    await p.focus("#f-pick");
    await key("Enter");
    await D.has(".crosshair");
    ok("choosing a point gives the map the focus", await isAt("map"), await at());
    await key("Escape");
    ok(
      "Escape then only ends the choosing",
      (await D.gone(".crosshair")) &&
        (await p.inputValue("#f-name")) === "Half a name" &&
        (await until(async () => (await high()) > 500)),
    );
    ok("after Escape ended the choosing of a point, the focus is back on the button", await isAt("f-pick"), await at());
    await key("Enter");
    await D.has(".crosshair");
    await isAt("map");
    await key("ArrowLeft");
    await key("Enter");
    ok(
      "Enter on the map takes the spot under the crosshair",
      (await D.gone(".crosshair")) && (await D.says(".spot b", "Point on the map")),
    );
    ok(
      "after Enter took the spot on the map, the focus is back beside it",
      await until(() => p.evaluate(() => !!document.activeElement?.closest(".where"))),
      await at(),
    );
    await settled();
    await p.focus("#f-pick");
    await key("Enter");
    await D.has(".crosshair");
    ok(
      "by keyboard it says what the keys do",
      await until(async () => (await hints()) === "hidden,block,none"),
      await hints(),
    );
    await key("Escape");
    await isAt("f-pick");
    await settled();
    await p.locator("#f-pick").click();
    await D.has(".crosshair");
    await isAt("map");
    ok("by tap it does not", (await hints()) === "hidden,none,block", await hints());
    await key("Escape");
    await D.gone(".crosshair");
    await isAt("f-pick");
    await D.back();
    ok(`${what}: the button at the top closes it`, await D.gone("#back"));
    ok(`${what}: the drawer is as high as before`, Math.abs((await settled()) - low) < 5);
    continue;
  }
  if (what === "meet here") {
    await p.focus("#meetPick");
    await key("Enter");
    await D.has("#pickHint");
    await isAt("map");
    ok(
      "meet here, by keyboard: a cross, and what the keys do",
      await until(async () => (await hints()) === "hidden,block,none"),
      await hints(),
    );
    await key("Enter");
    ok(
      "meet here, by keyboard: Enter takes the spot in the middle, and the focus is back on the button",
      (await D.gone("#pickHint")) && (await D.says(".meet", "Point set")) && (await isAt("meetPick")),
      await at(),
    );
    await settled();
    await p.locator("#meetPick").click();
    await D.has("#pickHint");
    await isAt("map");
    ok(
      "meet here, by tap: neither a cross nor what the keys do",
      (await hints()) === "hidden,none,block",
      await hints(),
    );
    await key("Escape");
    await D.gone("#pickHint");
    await isAt("meetPick");
    await settled();
    await key("Escape");
    ok(
      "meet here: Escape doesn't throw the chosen point away",
      (await D.says("#toast", "Not saved yet")) && (await D.count("#meetPick")) === 1,
    );
    await D.back();
    ok(`${what}: the button at the top closes it`, await D.gone("#back"));
    ok(`${what}: the drawer is as high as before`, Math.abs((await settled()) - low) < 5);
    continue;
  }
  await key("Escape");
  ok(`${what}: Escape closes it`, await D.gone("#back"));
  ok(`${what}: after Escape the focus is back on the menu's button`, await isAt("menuBtn"), await at());
  ok(`${what}: the drawer is as high as before`, Math.abs((await settled()) - low) < 5);
}

// The trip info keeps what was typed
await D.click("#tripBtn2");
await D.click("#briefEdit");
await D.has("#bt");
const brief = await p.inputValue("#bt");
await p.fill("#bt", `${brief} and more`);
await key("Escape");
await key("Escape");
await sleep(300);
ok(
  "Escape doesn't throw away an edit of the trip info",
  (await D.count("#bt")) === 1 && (await p.inputValue("#bt")) === `${brief} and more`,
);
await p.fill("#bt", brief);
await key("Escape");
await key("Escape");
ok("Escape closes the trip info when nothing was changed", await D.gone("#back"));

// What is on the map itself: houses and meeting points
ok(
  "my stay is 44 px to touch",
  await p.evaluate(() => {
    const c = getComputedStyle(document.querySelector(".home.mine"), "::after");
    return parseFloat(c.width) >= 44 && parseFloat(c.height) >= 44;
  }),
);
const mark = (sel) =>
  p.evaluate((x) => /** @type {any} */ (document.querySelector(x)?.closest(".leaflet-marker-icon"))?.focus(), sel);
ok("the drawer is as high as before the trip info", Math.abs((await settled()) - low) < 5); // (a full one covers them)
for (const k of ["Enter", " "]) {
  await mark(".home.mine");
  await key(k);
  ok(`my stay opens with ${k === " " ? "the space bar" : k}`, await D.says(".dtitle", "Our Airbnb"));
  await key("Escape");
  ok(
    `my stay, opened with ${k === " " ? "the space bar" : k}: Escape brings the focus back to it`,
    (await D.gone(".dtitle")) &&
      (await until(() => p.evaluate(() => !!document.activeElement?.querySelector(".home.mine")))),
    await at(),
  );
}
must(await D.api("POST", "meet", { lat: 38.712, lng: -9.14, note: "by the fountain", hours: 1 }));
await D.has(".meetpin");
await mark(".meetpin");
await key("Enter");
ok("a meeting point opens with Enter", await D.says(".meetnote", "by the fountain"));
await key("Escape");
await D.gone("#back");
await D.api("DELETE", "meet");
await D.gone(".meetpin");

// Two stays at one address: both can be opened
const tops = () =>
  p.evaluate(() =>
    [...document.querySelectorAll("#map .home.fam")]
      .filter((x) => !x.classList.contains("under"))
      .map((x) => x.parentElement.querySelector(".pinmore"))
      .map((b) => (/** @type {any} */ (b).hidden ? "" : b.textContent))
      .join(),
  );
ok("two stays on one spot: the house says +1", await until(async () => (await tops()) === "+1"), await tops());
const met = new Set();
for (let i = 0; i < 3; i++) {
  // tapped where they are, with whatever lies on top
  await until(() =>
    p.evaluate(() => {
      const r = document.querySelector("#map .home.fam").getBoundingClientRect();
      return r.top > 0 && r.bottom < innerHeight;
    }),
  );
  if (!i)
    await p.evaluate(() => {
      const m = /** @type {any} */ (window).__map;
      m.setView(m.unproject(m.project([38.7205, -9.145], 16).add([0, 180]), 16), 16, { animate: false });
    });
  await sleep(500);
  const was = await D.text(".dtitle");
  const r = await p.evaluate(() => {
    const b = document.querySelector("#map .home.fam").getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  await p.touchscreen.tap(r.x, r.y);
  await until(async () => {
    const now = await D.text(".dtitle");
    return !!now && now !== was;
  }, 5000);
  met.add(await D.text(".dtitle"));
}
ok(
  "two stays on one spot: a tap on the open one opens the other, round and round",
  met.size === 2,
  [...met].join(", "),
);
await D.toList();

// The settings: a list of rows, and a screen behind each
await p.focus("#menuBtn");
await key("Enter");
await until(async () => {
  await p.focus("#adminBtn");
  return (await at()) === "adminBtn";
});
await key("Enter");
await D.has("#at-trip");
await p.focus("#at-trip");
await key("Enter");
ok(
  "settings: a screen opens with the focus on its title",
  (await D.has("#tripSettings")) && (await isAt("adminTitle")),
  await at(),
);
await p.locator("#tripSettings input").first().fill("Half a name");
await p.focus("#back");
await key("Escape");
ok(
  "settings: Escape asks before what isn't saved is lost",
  (await D.says(".pdialog", "Leave without saving?")) && (await D.count("#tripSettings")) === 1,
);
await key("Escape");
ok(
  "settings: a second Escape stays",
  (await D.gone(".pdialog")) && (await p.locator("#tripSettings input").first().inputValue()) === "Half a name",
);
await p.focus("#back");
await key("Escape");
await D.click("#leaveUnsaved");
ok(
  "settings: on the way back the focus is on its row",
  (await D.gone("#tripSettings")) && (await isAt("at-trip")),
  await at(),
);
await D.toList();

// Names for a screen reader
const unnamed = await p.evaluate(() =>
  [...document.querySelectorAll("#map [role=button], .fab button, .top button, #sheet button")]
    .filter((b) => !(b.getAttribute("aria-label") || b.textContent || "").trim())
    .map((b) => b.outerHTML.slice(0, 80)),
);
ok("every button has a name", !unnamed.length, unnamed.join(" "));
ok(
  "the map says what it is and how to use it",
  await p.evaluate(() => {
    const m = document.getElementById("map");
    return (
      m.getAttribute("role") === "region" &&
      /Lisbon/.test(m.getAttribute("aria-label")) &&
      !!document.getElementById(m.getAttribute("aria-describedby"))?.textContent
    );
  }),
);
await D.ctx.close();

// Less motion
const S = await open(D.trip, "ben", { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
await S.p.evaluate(() => /** @type {any} */ (window).__map.setView([38.72, -9.13], 16, { animate: false }));
const jumped = await S.p.evaluate(async () => {
  const sheet = document.getElementById("sheet");
  const was = sheet.getBoundingClientRect().top;
  let moves = 0;
  let last = "";
  const map = /** @type {any} */ (window).__map;
  map.on("move", () => {
    const c = String(map.getCenter());
    if (c !== last) moves++;
    last = c;
  });
  /** @type {any} */ (document.querySelector('[data-id="tasca"]')).click();
  await new Promise((r) => setTimeout(r, 700));
  /** @type {any} */ (document.querySelector("#handle")).click();
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60)));
  return { moves, drawer: was - sheet.getBoundingClientRect().top };
});
ok(
  "less motion: the map and the drawer jump instead of sliding",
  jumped.moves <= 1 && jumped.drawer > 200,
  JSON.stringify(jumped),
);
await S.ctx.close();

// A road trip far wider than the saved map can be drawn, with no connection.
const R = await emptyTrip({
  name: "Wide",
  owner: "Anna",
  config: {
    title: "Wide",
    center: { lat: 45, lng: 10 },
    bounds: [
      [42, -5],
      [48, 25],
    ],
    offline: {
      bounds: [
        [45.0, 9.6],
        [45.1, 9.8],
      ],
    },
  },
});
for (const [id, lat, lng] of [
  ["start", 43.2, -4.2],
  ["halfway", 45.05, 9.7],
  ["end", 42.6, 24.1],
])
  must(await R.api(R.owner, "PUT", `doc/places/${id}`, { name: String(id), cat: "sight", lat, lng }));
const W = await open(R, "owner", { cards: 3, worker: true, viewport: { width: 390, height: 844 } });
await sleep(1500);
ok("the middle of a road trip is saved", await saveMap(W));
ok(
  "the app itself is saved beside the middle of the road trip",
  await W.until(() => !!navigator.serviceWorker.controller, undefined, 60_000),
);
await W.ctx.setOffline(true);
W.outside.down = true;
await W.p.reload();
await W.loaded(3);
await W.gone("#loadmsg");
await sleep(500);
const seen = () =>
  W.p.evaluate(
    () =>
      /** @type {any} */ (window)
        .__pinPts()
        .filter(
          ({ x, y }) =>
            x > 8 && x < innerWidth - 8 && y > 60 && y < document.querySelector("#sheet").getBoundingClientRect().top,
        ).length,
  );
ok(
  "offline with a saved map: the whole road trip is on one screen",
  await until(async () => (await seen()) === 3),
  `${await seen()} of 3`,
);
ok("the map says where the saved part begins", await W.says(".nomap", "Zoom in"));
await W.p.evaluate(() => /** @type {any} */ (window).__map.setView([45.05, 9.7], 11, { animate: false }));
ok(
  "closer in, the hint about the saved part of the map goes away",
  await W.gone(".nomap"),
  await W.p.evaluate(
    () => `zoom ${/** @type {any} */ (window).__map.getZoom()}: ${document.querySelector(".nomap")?.textContent || ""}`,
  ),
);
await done();
