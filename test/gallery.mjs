// The photos on a place's page and over the whole screen: adding one there, with a mouse, the keyboard and a finger, from right to left, and
// without a connection.   test/local.sh gallery
import sharp from "sharp";
import { done, get, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const photo = (i) => `asset:${i.toString(16).padStart(32, "a")}`;
const bare = (i) => photo(i).slice(6);
must(
  await t.api(t.owner, "PUT", "doc/places/pics", {
    name: "Three Pictures",
    cat: "sight",
    lat: 38.711,
    lng: -9.1301,
    img: photo(1),
    imgs: [photo(2), photo(3)],
    credits: { [bare(2)]: { author: "Ana Exemplo", license: "CC BY 4.0", source: "https://example.org/photo" } },
  }),
);
must(
  await t.api(t.owner, "PUT", "doc/places/lost", {
    name: "Lost Picture",
    cat: "sight",
    lat: 38.712,
    lng: -9.1301,
    img: `asset:${"b".repeat(32)}`,
  }),
);

/** Which photo of a row shows, from 1. */
const showing = (d, row) =>
  d.p.evaluate((s) => {
    const x = document.querySelector(s);
    const from = x.getBoundingClientRect().left;
    return [...x.children].findIndex((e) => Math.abs(e.getBoundingClientRect().left - from) < 2) + 1;
  }, row);
const shows = async (d, row, n) => {
  for (let i = 0; i < 100; i++) {
    if ((await showing(d, row).catch(() => 0)) === n) return true;
    await sleep(100);
  }
  return false;
};
const PAGE = ".gstrip";
const FULL = ".vstrip";
const isOpen = (d) => d.has("dialog[open] .viewer");
const isClosed = (d) => d.gone("dialog");
/** The number of the photo that has the focus, from 1; 0: none of them. */
const focused = (d) =>
  d.p.evaluate(() => [...document.querySelectorAll(".gpic")].indexOf(/** @type {any} */ (document.activeElement)) + 1);

/* ---------- a mouse ---------- */
const M = await open(t, "anna", { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } });
await M.openPlace("pics");
await M.p.locator(".gallery .gnav.after").click();
ok("mouse: the button brings the next photo", await shows(M, PAGE, 2), String(await showing(M, PAGE)));
ok("the credit goes with it", await M.says("#credit", "Ana Exemplo"));
ok(
  "the buttons are big enough, also the dots",
  await M.p.evaluate(() => {
    const size = (s) => document.querySelector(s).getBoundingClientRect();
    return size(".gnav").width >= 44 && size(".gdots button").width >= 24 && size(".gdots button").height >= 24;
  }),
);
await M.p.locator(".gallery .gnav.before").click();
await shows(M, PAGE, 1);
await M.click(".gallery .gnav.before");
ok("before the first there is none", await shows(M, PAGE, 1));
await M.p
  .locator(".gpic")
  .first()
  .click({ position: { x: 150, y: 60 } });
ok("a click opens the photo", await isOpen(M));
ok(
  "it is whole, over the whole screen",
  await M.until(() => {
    const box = document.querySelector("dialog").getBoundingClientRect();
    const image = document.querySelector(".vstrip img");
    return box.width === innerWidth && box.height === innerHeight && getComputedStyle(image).objectFit === "contain";
  }),
);
await M.p.locator(".viewer .gnav.after").click();
ok("the next one there", (await shows(M, FULL, 2)) && (await M.says(".viewer .credit", "Ana Exemplo")));
ok("it says which one it is", await M.says(".vcount", "2/3"));
ok(
  "pictures can't be dragged out of the page",
  await M.p.evaluate(() =>
    [...document.querySelectorAll(".gstrip img, .vstrip img")].every((e) => {
      const drag = new DragEvent("dragstart", { bubbles: true, cancelable: true });
      e.dispatchEvent(drag);
      return drag.defaultPrevented && !(/** @type {any} */ (e).draggable);
    }),
  ),
);
await M.p.locator("#photoClose").click();
ok("closed: the page shows the photo that was looked at last", (await isClosed(M)) && (await shows(M, PAGE, 2)));
ok("closed: that photo has the focus", await M.until(() => !!document.activeElement?.matches(".gpic")));

/* ---------- the keyboard ---------- */
await M.p.keyboard.press("ArrowRight");
ok("keys: the arrow brings the next photo", await shows(M, PAGE, 3));
ok("keys: the focus goes along", (await focused(M)) === 3, String(await focused(M)));
await M.p.keyboard.press("Enter");
ok("keys: Enter opens it, at the same photo", (await isOpen(M)) && (await shows(M, FULL, 3)));
await M.p.keyboard.press("ArrowLeft");
ok("keys: the arrows work there too", await shows(M, FULL, 2));
await M.p.evaluate(() => {
  const key = (k) => document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  key("Home");
  setTimeout(() => key("ArrowRight"), 30);
  setTimeout(() => key("ArrowRight"), 60);
});
ok("keys: pressed quickly, each press counts", await shows(M, FULL, 3), String(await showing(M, FULL)));
await M.p.keyboard.press("Home");
await shows(M, FULL, 1);
for (let i = 0; i < 8; i++) await M.p.keyboard.press("Tab");
ok(
  "keys: the Tab key stays among the photo's buttons",
  await M.p.evaluate(
    () => document.activeElement === document.body || !!document.activeElement?.closest("dialog[open]"),
  ),
);
await M.p.keyboard.press("Escape");
ok("keys: Escape closes only the photo", (await isClosed(M)) && (await M.count(".dtitle")) === 1);
ok("keys: the focus is back on a photo", await M.until(() => !!document.activeElement?.matches(".gpic")));
await M.toList();
await M.openPlace("lost");
ok("a photo that can't be shown is a card, with words", (await M.has(".gpic .nopic")) && !(await M.count(".gdots")));
await M.ctx.close();

/* ---------- a finger ---------- */
const F = await open(t, "ben", { viewport: { width: 390, height: 844 } });
await F.openPlace("pics");
await F.click("#handle");
await F.until(() => document.querySelector("#sheet").getBoundingClientRect().top < 100);
await sleep(500);
const cdp = await F.ctx.newCDPSession(F.p);
const touch = (type, x, y) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
/** A finger from one point to another, in steps. (Not Input.synthesizeScrollGesture: on Linux that one moves nothing sideways.) */
const drag = async ([x, y], [toX, toY]) => {
  const steps = 15;
  await touch("touchStart", x, y);
  for (let i = 1; i <= steps; i++) {
    await touch("touchMove", x + ((toX - x) * i) / steps, y + ((toY - y) * i) / steps);
    await sleep(16);
  }
  await touch("touchEnd");
};
/** Swipe over the middle of an element. dx: how far the finger goes to the right. */
const swipe = async (sel, dx) => {
  const box = await F.p.locator(sel).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await drag([x - dx / 2, y], [x + dx / 2, y]);
};
ok("finger: no buttons at the sides of the page's photos", !(await F.p.locator(".gallery .gnav.after").isVisible()));
await swipe(PAGE, -300);
ok("finger: a swipe brings the next photo", await shows(F, PAGE, 2), String(await showing(F, PAGE)));
ok("finger: a swipe opens nothing", !(await F.count("dialog")));
await F.p.locator(".gpic").nth(1).tap();
ok("finger: a tap opens it", (await isOpen(F)) && (await shows(F, FULL, 2)));
await swipe(FULL, -300); // (it starts at the side, where a mouse has the button for the next one)
ok("finger: a swipe there brings the next one", await shows(F, FULL, 3), String(await showing(F, FULL)));
const top = () => F.p.evaluate(() => Math.round(document.querySelector("#sheet").getBoundingClientRect().top));
const was = await top();
await drag([195, 300], [195, 560]);
await sleep(300);
ok("finger: the drawer under it stays", Math.abs((await top()) - was) < 2);
await F.p.setViewportSize({ width: 844, height: 390 });
await sleep(500);
ok("turned on its side: still the same photo", await shows(F, FULL, 3), String(await showing(F, FULL)));
await F.click(".viewer .gnav.before"); // (one in the middle: the last one can't be passed by mistake)
await shows(F, FULL, 2);
await sleep(400);
await F.p.setViewportSize({ width: 390, height: 844 });
await sleep(500);
ok("upright again: still the same photo", await shows(F, FULL, 2), String(await showing(F, FULL)));
await F.p.setViewportSize({ width: 844, height: 390 });
await sleep(500);
ok("on its side with the second photo: that one stays", await shows(F, FULL, 2), String(await showing(F, FULL)));
await F.p.setViewportSize({ width: 390, height: 844 });
await F.p.evaluate(() => history.back());
ok("the phone's Back closes only the photo", (await isClosed(F)) && (await F.count(".dtitle")) === 1);

/* ---------- no connection ---------- */
// The full photo doesn't come: its small version stays.
await F.toList();
await F.ctx.route("**/api/blob/**", (r) => (r.request().url().endsWith("-s") ? r.fallback() : r.abort()));
await F.p.reload();
await F.loaded();
await F.openPlace("pics");
ok(
  "no full photo: the small one is shown",
  await F.until(() => {
    const image = /** @type {any} */ (document.querySelector(".gstrip img"));
    return image?.complete && image.naturalWidth > 0;
  }),
);
await F.click(".gpic");
ok(
  "no full photo: the small one over the whole screen too",
  await F.until(() => {
    const image = /** @type {any} */ (document.querySelector(".vstrip img"));
    return image?.complete && image.naturalWidth > 0;
  }),
);
await F.ctx.close();

/* ---------- many photos, on a wide and low screen ---------- */
must(
  await t.api(t.owner, "PATCH", "doc/places/pics", {
    imgs: [2, 3, 4, 5, 6].map(photo),
  }),
);
const L = await open(t, "mia", { viewport: { width: 700, height: 900 } });
await L.openPlace("pics");
ok("a dot for each photo", await L.until(() => document.querySelectorAll(".gdots button").length === 6));
const shape = () =>
  L.p.evaluate(() => {
    const box = document.querySelector(".gpic").getBoundingClientRect();
    return box.width / box.height;
  });
// (not while the page is still opening: then its size changes)
const isWide = await until(async () => Math.abs((await shape()) - 1.6) < 0.02);
ok("a photo is no strip on a wide screen", isWide, String(await shape()));

/* ---------- adding one on the page ---------- */
must(await t.api(t.owner, "PUT", "doc/places/bare", { name: "No Picture", cat: "sight", lat: 38.713, lng: -9.1301 }));
const E = await open(t, "ben");
const bareNow = async () => (await get(t, "places", "bare")).data;
const file = async (background, name = "photo.jpg") => ({
  name,
  mimeType: "image/jpeg",
  buffer: await sharp({ create: { width: 640, height: 480, channels: 3, background } })
    .jpeg()
    .toBuffer(),
});
await E.openPlace("bare");
const [chooser] = await Promise.all([E.p.waitForEvent("filechooser"), E.p.locator("#addPhoto").tap()]);
ok("“Add a photo” opens the phone's own list", !chooser.isMultiple() && (await E.count("#f")) === 0);
let letGo = () => {};
const held = new Promise((yes) => {
  letGo = () => yes(null);
});
await E.ctx.route("**/api/upload", async (r) => {
  await held;
  await r.continue();
});
await chooser.setFiles(await file("#cc6666"));
ok(
  "on its way: it shows where it will be, and that it is uploading",
  (await E.has(".gcoming img")) && (await E.says("#addPhotoMsg", "Uploading…")),
);
letGo();
ok("the photo is there, with Undo", (await E.has(".gpic")) && (await E.says("#undo", "Photo added")));
ok("it is the place's main photo", await until(async () => /^asset:/.test((await bareNow()).img)));
await E.click("#undoBtn");
ok(
  "Undo takes it away again",
  (await until(async () => !(await bareNow()).img)) && (await E.gone(".gpic")) && (await E.has(".addphoto")),
);
await E.ctx.unroute("**/api/upload");
await E.p.setInputFiles("#photoFile", await file("#cc6666"));
await until(async () => (await bareNow()).img);
await E.has(".gadd");
await E.p.setInputFiles("#photoFile", await file("#66cc66"));
ok(
  "the + on the photos adds one more, and it shows",
  (await until(async () => (await bareNow()).imgs?.length === 1)) && (await shows(E, PAGE, 2)),
);
await E.p.setInputFiles("#photoFile", { name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no picture") });
ok("a file that is no photo: said there", await E.says("#addPhotoMsg", "can’t be opened here"));
await E.ctx.setOffline(true);
await E.click("#addPhoto");
ok("no connection: said plainly", await E.says("#addPhotoMsg", "You’re offline. Add the photo later."));
await E.ctx.setOffline(false);
await E.p.setInputFiles("#photoFile", await file("#6666cc"));
await E.toList();
ok(
  "left meanwhile: the photo still gets to its place, with Undo",
  (await until(async () => (await bareNow()).imgs?.length === 2)) && (await E.says("#undo", "Photo added")),
);
await E.ctx.close();
must(await t.api(t.owner, "PATCH", "doc/places/pics", { imgs: [2, 3, 4, 5, 6, 7].map(photo) }));
await L.until(() => document.querySelectorAll(".gdots button").length === 7);
ok("seven photos: that is all there can be", (await L.count("#addPhoto")) === 0);

/* ---------- right to left ---------- */
must(await t.api(t.owner, "POST", "admin/strings", { lang: "he", name: "עברית", strings: { Trip: "טיול" } }));
await L.api("POST", "me", { lang: "he" });
await L.toList();
await L.p.reload();
await L.until(() => document.documentElement.dir === "rtl");
await L.loaded();
await L.openPlace("pics");
await L.has(".gpic");
await L.p.evaluate(() => /** @type {any} */ (document.querySelector(".gpic")).focus());
await L.p.keyboard.press("ArrowLeft");
ok("right to left: the left arrow goes on", await shows(L, PAGE, 2), String(await showing(L, PAGE)));
await L.p.keyboard.press("ArrowRight");
ok("right to left: the right arrow goes back", await shows(L, PAGE, 1));
await L.click(".gdots button:nth-child(3)");
ok("right to left: the third dot is the third photo", await shows(L, PAGE, 3));
await L.click(".gpic[tabindex='0']");
await isOpen(L);
ok("right to left: it opens at the third", await shows(L, FULL, 3));
await L.click(".viewer .gnav.after");
ok("right to left: the button for the next one", await shows(L, FULL, 4), String(await showing(L, FULL)));
await done();
