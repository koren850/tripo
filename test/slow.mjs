// What only goes wrong on a slow phone or when people are quick: the same moments, made slow on purpose, so that they
// happen every time.   test/local.sh slow
import { BASE, done, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const at = (d) => new URL(d.p.url()).pathname;
const page = `/${t.slug}/`;
/** What is open. (While a screen's code is loading, the one before it is still in the page, hidden: opens() waits.) */
const screen = (d) =>
  d.p.evaluate(() =>
    document.querySelector(".dtitle")
      ? "place"
      : document.querySelector("#f")
        ? "form"
        : document.querySelector(".meet")
          ? "meet"
          : document.querySelector("#peopleBtn")
            ? "trip"
            : document.querySelector("#scroll .card")
              ? "list"
              : "",
  );
const opens = (d, name) => until(async () => (await screen(d)) === name);

// 1. The phone's history is slow: every step back takes 0.4 s (the phone's own Back button is d.p.goBack()).
const A = await open(t, "ben"); // (for an owner, People is a screen of the settings)
const slowHistory = () =>
  A.p.evaluate(() => {
    const back = History.prototype.back;
    History.prototype.back = function () {
      setTimeout(() => back.call(this), 400);
    };
  });
// (Come from another page. Before the first visit lies the invitation, and that one leads people who are in back to the trip.)
await A.p.goto("about:blank");
await A.p.goto(BASE + page);
await A.loaded();
await slowHistory();
await A.openPlace("tasca");
await A.p.evaluate(() => {
  for (let i = 0; i < 2; i++) /** @type {any} */ (document.querySelector("#back"))?.click();
});
await sleep(1200);
ok(
  "Back pressed twice in a row closes the screen, and doesn't leave the trip",
  at(A) === page && (await opens(A, "list")),
  A.p.url(),
);
if (at(A) !== page) {
  await A.p.goto(new URL(page, A.p.url()).href);
  await A.loaded();
  await slowHistory();
}
await A.openPlace("tasca");
await A.back();
await A.click("#tripBtn2");
await sleep(1200);
ok("a screen opened right after closing another one stays open", await opens(A, "trip"), await screen(A));
await A.toList();
await A.openPlace("tasca");
await A.clickText("#chips .chip", /^Food/); // a category closes the place in its own way
await A.click("#meetBtn");
await sleep(1200);
ok(
  "a screen opened right after closing one by choosing a category stays open",
  await opens(A, "meet"),
  await screen(A),
);
await A.p.goBack();
ok(
  "the phone's Back then closes that screen",
  at(A) === page && (await opens(A, "list")),
  `${A.p.url()} ${await screen(A)}`,
);
await A.click("#tripBtn2");
await A.click("#peopleBtn");
await A.has(".people");
await A.p.goBack();
ok("from People it goes back to the trip's page", at(A) === page && (await opens(A, "trip")), await screen(A));
await A.p.goBack();
ok("from the trip's page Back goes to the list", at(A) === page && (await opens(A, "list")), await screen(A));
await A.click("#tripBtn2");
await A.p.reload();
await A.loaded();
await A.click("#meetBtn");
await sleep(1200);
ok(
  "after a reload with a screen open, the next screen stays open",
  at(A) === page && (await opens(A, "meet")),
  await screen(A),
);
await A.toList();
await sleep(600);
// What lies over the list is closed by the phone's Back button too, one after the other, and the trip stays open.
await A.click("#fOpen");
await A.has('#fOpen[aria-expanded="true"]');
await A.click("#sOpen");
await A.p.fill("#tq", "tasca");
await A.has(".top.searching");
await A.openPlace("tasca");
await A.p.goBack();
ok(
  "Back from a place that was searched for: the search is still there",
  at(A) === page && (await opens(A, "list")) && (await A.p.inputValue("#tq")) === "tasca",
  A.p.url(),
);
await A.p.goBack();
ok(
  "Back closes the search",
  at(A) === page && (await A.gone(".top.searching")) && (await A.p.inputValue("#tq")) === "",
  A.p.url(),
);
ok(
  "the Back that closed the search doesn't close the filters yet",
  (await A.count('#fOpen[aria-expanded="true"]')) === 1,
);
await A.p.goBack();
ok("Back closes the filters", at(A) === page && (await A.has('#fOpen[aria-expanded="false"]')), A.p.url());
await A.click("#menuBtn");
await A.has("#tripMenu:not([hidden])");
await A.p.goBack();
ok("Back closes the menu", at(A) === page && (await A.has("#tripMenu[hidden]")) && (await opens(A, "list")), A.p.url());
await A.click("#menuBtn");
await A.click("#menuPeople");
await A.has(".people");
ok("People from the menu: its button leads to the list", await A.says("#back", "Places"), await A.text("#back"));
await A.p.goBack();
ok("People from the menu: Back leads to the list too", at(A) === page && (await opens(A, "list")), await screen(A));
await sleep(600);
await A.click("#menuBtn");
await A.click("#menuBtn");
await sleep(1200); // opened and closed: nothing left behind
const before = A.p.url();
await A.p.goBack().catch(() => {});
await sleep(600);
ok("with nothing open, Back leaves the trip as usual", A.p.url() !== before || at(A) !== page, A.p.url());
await A.ctx.close();

// 2. A screen whose code is still on its way: there is a way back from the first moment.
const B = await open(t, "ben");
await B.p.route(/\/assets\/PlaceForm-/, async (r) => {
  await sleep(1500);
  await r.continue();
});
await B.click("#addBtn");
ok("while the form is loading there is a Back button", (await B.has("#back", 1000)) && !(await B.count("#f")));
await B.back();
ok("the Back button works while the form is loading", await opens(B, "list"));
await B.click("#addBtn");
const first = await B.p.evaluate(async () => {
  for (;;) {
    if (document.querySelector("#f")) return !!document.querySelector("#back");
    await new Promise((r) => requestAnimationFrame(r));
  }
});
ok("the form never shows without its Back button", first);
ok(
  "the focus waits for the form's heading, and isn't lost with the first Back button",
  await until(() => B.p.evaluate(() => !!document.activeElement?.matches("#sheet h2"))),
);
await B.ctx.close();

// 3. The phone finds a better position while the map is still moving to the first one.
const SQUARE = { latitude: 38.7139, longitude: -9.1394, accuracy: 60 };
const RIVERSIDE = { latitude: 38.7076, longitude: -9.1365, accuracy: 10 };
const L = await open(t, "ben", { model: "iPhone 15", geolocation: SQUARE, permissions: ["geolocation"] });
/** How far the river side is from the middle of the free part of the map, and the dot from there, in pixels. */
const middle = () =>
  L.p.evaluate(() => {
    const m = /** @type {any} */ (window).__map;
    const p = m.latLngToContainerPoint([38.7076, -9.1365]);
    const r = document.querySelector("#meDot")?.getBoundingClientRect();
    const free = document.querySelector("#sheet").getBoundingClientRect().top;
    return {
      x: Math.round(p.x - innerWidth / 2),
      y: Math.round(p.y - free / 2),
      dot: r && Math.round(r.x + r.width / 2 - innerWidth / 2),
    };
  });
for (const ms of [0, 60, 200, 350]) {
  await L.ctx.setGeolocation(SQUARE);
  await L.p.evaluate(() => {
    /** @type {any} */ (window).__map.setView([38.7115, -9.1393], 14, { animate: false });
  });
  await L.click("#locBtn");
  await L.has("#meDot");
  await sleep(ms);
  await L.ctx.setGeolocation(RIVERSIDE);
  ok(
    `a better position ${ms} ms after the first: the map goes there`,
    await until(async () => {
      const q = await middle();
      return Math.abs(q.x) < 5 && Math.abs(q.y) < 60 && Math.abs(q.dot) < 5;
    }, 8000),
    JSON.stringify(await middle()),
  );
  await L.click("#locBtn");
  if (!(await L.has("#locBtn.off", 2000))) {
    await L.click("#locBtn");
    await L.has("#locBtn.off");
  }
}
await L.click("#locBtn");
await L.has("#meDot");
await sleep(600);
await L.openPlace("tasca");
await sleep(600);
const there = () => L.p.evaluate(() => JSON.stringify(/** @type {any} */ (window).__mapCenter));
const place = await there();
const dot = () =>
  L.p.evaluate(() => {
    const r = document.querySelector("#meDot").getBoundingClientRect();
    return `${r.x} ${r.y}`;
  });
const was = await dot();
await L.ctx.setGeolocation(SQUARE);
ok(
  "while a place is open, walking moves the dot but not the map away from the place",
  (await until(async () => (await dot()) !== was)) && (await sleep(600), (await there()) === place),
  `${place} → ${await there()}`,
);
await L.ctx.close();

// 4. The photos come while a message is being read: they say nothing over it.
const M = await open(t, "mia");
const waiting = [];
let hold = true;
await M.p.route("**/api/pack", async (r) => {
  if (hold) await new Promise((go) => waiting.push(go));
  await r.continue();
}); // the photos: held back
await M.p.evaluate(() => {
  // what is shown, and for how long
  const w = /** @type {any} */ (window);
  const now = () => document.querySelector("#toast")?.textContent || "";
  w.__shown = [];
  let text = now();
  let from = performance.now();
  new MutationObserver(() => {
    if (now() === text) return;
    if (text) w.__shown.push({ text, ms: Math.round(performance.now() - from) });
    text = now();
    from = performance.now();
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
});
await M.live();
await until(() => waiting.length > 0);
must(await t.api(t.owner, "POST", "meet", { lat: 38.712, lng: -9.14, hours: 1 }));
await M.has("#toast");
hold = false;
for (const go of waiting) go();
const shown = () => M.p.evaluate(() => /** @type {any} */ (window).__shown);
ok(
  "where to meet can be read in peace, and the photos that come meanwhile say nothing",
  (await until(async () => (await shown()).length > 0)) &&
    (await sleep(1000), await shown()).length === 1 &&
    (await shown())[0].ms > 2300 &&
    /where to meet/.test((await shown())[0].text),
  JSON.stringify(await shown()),
);
await M.ctx.close();

// 5. Choosing a point where a house or a "meet here" pin is: it is the point, and nothing else opens.
const P = await open(t, "anna", { model: "Desktop Chrome" });
for (const pin of [".home.mine", ".meetpin"]) {
  await P.click("#meetBtn");
  await P.click("#meetPick");
  await P.has(".crosshair");
  // The map starts near the point chosen last, so the pin may lie under the list: bring it to the middle of the free part.
  await until(async () => {
    const at = () => P.p.evaluate((s) => document.querySelector(s)?.getBoundingClientRect().x, pin);
    const before = await at();
    await sleep(300);
    return before !== undefined && before === (await at());
  });
  await P.p.evaluate((s) => {
    const middle = (x) => {
      const r = document.querySelector(x).getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    };
    const [pinAt, cross] = [middle(s), middle(".crosshair")];
    /** @type {any} */ (window).__map.panBy([pinAt[0] - cross[0], pinAt[1] - cross[1]], { animate: false });
  }, pin);
  await P.until((s) => {
    const e = document.querySelector(s);
    const r = e?.getBoundingClientRect();
    return !!r && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }, pin);
  await P.p.locator(pin).first().click();
  ok(
    `a point can be chosen on top of ${pin}`,
    (await P.gone("#pickHint")) &&
      (await P.until(() => /** @type {any} */ (document.querySelector("#meetShare"))?.disabled === false)),
    await P.text("#sheethead"),
  );
  await P.toList();
}
await P.ctx.close();

// 6. The service worker takes over a page that came from the server: that page is new already, and isn't loaded again.
const N = await open(t, "mia", { worker: true });
await N.until(() => !!navigator.serviceWorker.controller, undefined, 60_000);
/** Load the page, let the service worker "take over", and see when the page then loads itself again. */
async function takenOver(fromServer) {
  await N.p.evaluate((x) => {
    sessionStorage.fromServer = x ? "1" : "";
  }, fromServer);
  await N.p.reload();
  await N.loaded();
  await N.p.evaluate(async () => {
    await navigator.serviceWorker.ready;
    /** @type {any} */ (window).__same = true;
  });
  await sleep(1000); // the app has registered it by now
  await N.p
    .evaluate(() => {
      navigator.serviceWorker.dispatchEvent(new Event("controllerchange"));
    })
    .catch(() => {});
  const again = () => N.until(() => !(/** @type {any} */ (window).__same), undefined, 3000);
  if (await again()) return "in front of the person";
  await N.p
    .evaluate(() => {
      Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    })
    .catch(() => {});
  return (await again()) ? "in the background" : "never";
}
await N.p.addInitScript(() => {
  if (sessionStorage.fromServer)
    Object.defineProperty(ServiceWorkerContainer.prototype, "controller", { get: () => null });
});
const fromServer = await takenOver(true);
ok("a page from the server is not loaded a second time when offline use is ready", fromServer === "never", fromServer);
const fromBefore = await takenOver(false);
ok(
  "a page of the version before is, but only while nobody looks at it",
  fromBefore === "in the background",
  fromBefore,
);
await N.ctx.close();

// 7. The first visit over a slow connection: first what the list needs, and only that.
const F = await open(t, "ben");
const asked = [];
const network = await F.ctx.newCDPSession(F.p);
await network.send("Network.enable");
/** @type {Record<string, string>} */
const priority = {}; // what the browser asks for first when not all fits
network.on("Network.requestWillBeSent", (e) => {
  priority[new URL(e.request.url).pathname] = e.request.initialPriority;
});
F.p.on("request", (r) => {
  asked.push(new URL(r.url()).pathname);
});
await F.p.goto(new URL("/i18n-keys.json", F.p.url()).href); // signed in, but with nothing kept
await F.p.evaluate(
  (id) =>
    new Promise((gone) => {
      indexedDB.deleteDatabase(`tm-${id}`).onsuccess = gone;
    }),
  t.id,
);
let answer = /** @type {any} */ (null);
await F.p.route(/\/api\/docs\?/, async (r) => {
  await new Promise((go) => {
    answer = go;
  });
  await r.continue();
});
asked.length = 0;
await F.p.goto(new URL(page, F.p.url()).href);
await until(() => !!answer);
await sleep(2500);
const nth = (/** @type {RegExp} */ what) => asked.findIndex((x) => what.test(x));
const MAP = /\/assets\/base-[^/]+\.js$/;
const DOCS = /\/api\/docs$/;
ok(
  "the map's code (the largest part) is asked for while the places are on their way, but after them and with a low priority",
  nth(DOCS) >= 0 &&
    nth(MAP) > nth(DOCS) &&
    priority[asked[nth(MAP)]] === "Low" &&
    priority[asked[nth(DOCS)]] === "High" &&
    !(await F.count("#scroll .card[data-id]")),
  [DOCS, MAP].map((x) => `${asked[nth(x)]} ${priority[asked[nth(x)]]}`).join(", "),
);
answer();
ok(
  "the places come, and then the map",
  (await F.loaded()) && (await F.until(() => !!(/** @type {any} */ (window).__map))),
);
ok(
  "a phone in English fetches no Greek or Cyrillic letters",
  asked.some((x) => /inter-latin-400/.test(x)) && !asked.some((x) => /-(greek|cyrillic)-/.test(x)),
  asked
    .filter((x) => x.endsWith(".woff2"))
    .map((x) => x.split("/").pop())
    .join(" "),
);
const faces = await F.p.evaluate(() =>
  Promise.all(["a", "č", "Ж", "Ω"].map(async (x) => (await document.fonts.load("16px Inter", x)).length)),
);
ok("a phone in English fetches each script's font when it is needed", faces.join() === "1,1,1,1", faces.join());
await done();
