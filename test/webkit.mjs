// The main flows in WebKit, the engine of Safari: joining, two phones live, an edit through the form, the whole trip and
// its map offline after a reload, an edit made offline, and signing out.   TEST_BROWSER=webkit test/local.sh webkit
import {
  BASE,
  WEBKIT,
  device,
  docs,
  done,
  get,
  invite,
  isOut,
  mapDrawn,
  must,
  ok,
  oldNotes,
  open,
  press,
  sampleTrip,
  saveMap,
  savedMapFiles,
  savedPhotos,
  sleep,
  until,
} from "./helpers.mjs";

if (!WEBKIT) {
  console.log("  ✗ run it with TEST_BROWSER=webkit");
  process.exit(1);
}
const t = await sampleTrip();
await oldNotes(t, "tasca");
const iphone = { model: "iPhone 15" };

// Getting in, the way people do.
const S = await device({ who: "a stranger", ...iphone });
await S.p.goto(`${BASE}/${t.slug}/`);
ok(
  "without signing in: the ways in, and nothing of the trip",
  (await S.has(".getin")) && !(await S.count("#scroll .card")),
);
await press(S, await invite(t, "mia"));
ok("an invitation opens the trip", await S.loaded(), S.p.url());

const K = await open(t, "anna", { worker: true, ...iphone });
const B = await open(t, "ben", iphone);
ok("both phones are live", (await K.live()) && (await B.live()));
ok(
  "the map and the pins are drawn",
  (await mapDrawn(K, 60_000)) && (await K.until(() => /** @type {any} */ (window).__pinPts().length > 100)),
);

// Live both ways, by the form and by a button.
await B.openPlace("tasca");
await K.openPlace("tasca");
await K.click("#edit");
await K.has("#f-notes");
await K.p.fill("#f-notes", "Book the corner table");
await K.click('#f button[type="submit"]');
ok(
  "what Anna writes in the form is on Ben's screen",
  await B.until(() => document.body.innerText.includes("Book the corner table")),
);
await B.click("#tMust");
ok(
  "Ben's change is on Anna's screen",
  await K.until(() => document.querySelector("#tMust")?.getAttribute("aria-pressed") === "true"),
  await K.text("#tMust"),
);
// A photo over the whole screen, opened and closed with a finger, with the drawer fully open.
await B.click("#handle");
await sleep(800);
const drawerTop = () => B.p.evaluate(() => Math.round(document.querySelector("#sheet").getBoundingClientRect().top));
const wasAt = await drawerTop();
const photo = await B.p.locator(".gpic").first().boundingBox();
await B.p.touchscreen.tap(photo.x + photo.width / 2, photo.y + 20);
ok("a tap opens the photo", await B.has("dialog[open] .viewer"));
await B.p.locator("#photoClose").tap();
await B.gone("dialog");
await sleep(800);
ok("closed: the drawer is where it was", (await drawerTop()) === wasAt, `${wasAt} to ${await drawerTop()}`);
await K.toList();
await K.click("#sOpen");
await K.p.fill("#tq", "Tasca");
ok(
  "search finds the place",
  await K.until(() => {
    const c = [...document.querySelectorAll("#scroll .card")];
    return c.length < 10 && c.some((x) => /** @type {any} */ (x).dataset.id === "tasca");
  }),
);
await K.p.fill("#tq", "");
await K.loaded();

// Without a connection, from a fresh start.
const { media } = must(await t.api(t.owner, "GET", "media"));
ok(
  "all the photos are kept on the phone",
  await until(async () => (await savedPhotos(K)) >= media.length, 120_000),
  `${await savedPhotos(K)} of ${media.length}`,
);
ok(
  "the map is saved",
  (await saveMap(K)) && (await savedMapFiles(K)).length > 20,
  `${(await savedMapFiles(K)).length} files`,
);
ok("the app itself is saved", await K.until(() => !!navigator.serviceWorker.controller, undefined, 60_000));
await K.ctx.setOffline(true);
await K.p.reload();
ok(
  "offline: the app opens with every place",
  (await K.loaded()) &&
    (await K.cards()).length === (await docs(t)).filter((d) => d.col === "places" && d.data.cat !== "stay").length,
  `${(await K.cards()).length} cards`,
);
ok("offline: the map is drawn from the phone", await mapDrawn(K, 60_000));
await K.openPlace("tasca"); // (Safari loads only the pictures that are on the screen)
ok(
  "offline: a place shows its photo",
  await K.until(() =>
    [...document.querySelectorAll("img")].some(
      (x) => x.getClientRects().length && x.src.includes("/blob/") && x.naturalWidth > 200,
    ),
  ),
);
await K.click("#tDone");
ok("an offline edit says that it will be sent", await K.has(".syncdot.warn"));
await K.p.reload();
await K.loaded(); // the app was closed meanwhile
await K.ctx.setOffline(false);
ok("online again: sent", await until(async () => (await get(t, "places", "tasca")).data.done === true, 60_000));
ok("online again: the edit is on Ben's phone", await B.has('#tDone[aria-pressed="true"]'));

// An iPhone with iOS 15.8 lacks these (web/src/lib/old-browsers.ts).
await S.ctx.addInitScript(() => {
  delete (/** @type {any} */ (AbortSignal).timeout);
  delete (/** @type {any} */ (Element.prototype).checkVisibility);
});
await S.p.reload();
ok("an older iPhone: the trip opens and is live", (await S.loaded()) && (await S.live()));
await S.openPlace("tasca");
ok(
  "an older iPhone: a place opens, and its name has the focus",
  await S.until(() => !!document.activeElement?.matches(".dtitle")),
);

// Signing out takes the trip off the phone.
await B.toList();
await B.click("#menuPeople");
await B.clickText(".people button", /^Sign out…/);
await B.clickText(".people .rollbox button", /^Sign out$/);
ok("signing out removes the trip from the phone", (await isOut(B)) && !(await B.count("#scroll .card")));
await done();
