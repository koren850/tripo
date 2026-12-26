// The first moments: whatever address is opened or loaded again, the right screen comes first, and once. The server's
// answers are held back here, and every frame that is drawn is written down.   test/local.sh start
import {
  BASE,
  device,
  done,
  emptyTrip,
  freshHost,
  must,
  ok,
  open,
  press,
  sampleTrip,
  sleep,
  until,
} from "./helpers.mjs";

const one = await sampleTrip("Only trip");
must(await one.api(one.owner, "PATCH", "doc/trip/config", { title: "Only trip" }));
const two = await emptyTrip({ name: "Another trip", owner: "Olga" });
const path = (d) => new URL(d.p.url()).pathname;

/** From now on every page of this phone writes down what each frame shows, and when it changes. */
const watchFrames = (d) =>
  d.ctx.addInitScript(() => {
    const frames = /** @type {any[]} */ (/** @type {any} */ (window).__frames = []);
    const text = (sel) => document.querySelector(sel)?.textContent || "";
    const has = (sel) => !!document.querySelector(sel);
    const look = () => {
      const sheet = document.querySelector("#sheet");
      const now = {
        at: location.pathname,
        root: document.querySelector("#root")?.childElementCount || 0,
        welcome: has(".welcome, #before-app"),
        first: text(".firsttrip"),
        waits: has(".homewait"),
        lines: document.querySelectorAll(".tcard:not(.ghost), .tline").length,
        cards: document.querySelectorAll(".tcard:not(.ghost)").length,
        title: text("#listTitle"),
        tab: document.title,
        skeleton: has("#loadmsg:not([role=alert])"),
        places: document.querySelectorAll("#scroll .card:not(.ghost)").length,
        chips: text("#chips"),
        buttons: has("#addBtn") || has("#menuBtn"),
        badge: text(".livedot, .syncdot"),
        top: sheet ? Math.round(sheet.getBoundingClientRect().top) : 0,
        drawn: has(".maplibregl-canvas"),
      };
      if (JSON.stringify(now) !== JSON.stringify(frames.at(-1)?.now)) frames.push({ ms: performance.now(), now });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
/** What was drawn since the page was opened, without the frames from before the app. */
const frames = async (d) =>
  (await d.p.evaluate(() => /** @type {any} */ (window).__frames)).map(({ ms, now }) => ({
    ms: Math.round(ms),
    ...now,
  }));
/** @param {any[]} list @param {(f: any) => boolean} wrong */
const none = (name, list, wrong) => {
  const bad = list.filter(wrong);
  ok(name, list.some((f) => f.root) && !bad.length, bad.length ? JSON.stringify(bad[0]) : `${list.length} pictures`);
};
/** Every answer of the server comes this much later. */
const slow = async (d, ms = 700) => {
  await d.ctx.unrouteAll({ behavior: "ignoreErrors" });
  await d.ctx.route(
    (u) => u.origin === BASE && /^\/(api|t)\//.test(u.pathname),
    async (r) => {
      await sleep(ms);
      await r.continue().catch(() => {});
    },
  );
};
const hasWorker = (d) => d.until(() => !!navigator.serviceWorker.controller, undefined, 60_000);
/** As with Shift and Reload: past the service worker, from the server itself. */
const hardReload = async (d) => {
  const cdp = await d.ctx.newCDPSession(d.p);
  const loaded = d.p.waitForEvent("load");
  await cdp.send("Page.reload", { ignoreCache: true });
  await loaded;
  await cdp.detach();
};
const cookies = (jar) =>
  [...jar].map(([name, value]) => ({
    name,
    value,
    url: BASE.replace("http:", "https:"),
    secure: true,
    httpOnly: true,
    sameSite: /** @type {const} */ ("Lax"),
  }));

/* ---------- the host, on a device without a trip ---------- */
{
  const H = await device({ who: "the host", worker: true });
  await H.ctx.addCookies(cookies((await freshHost()).jar));
  await watchFrames(H);
  await slow(H);
  const forStrangers = (f) => f.welcome || /first trip|Where are you going/i.test(f.first);
  await H.p.goto(`${BASE}/`);
  await H.has(`.tcard[data-trip="${two.id}"]`);
  let seen = await frames(H);
  none("the host's first visit: a quiet page and then the trips, nothing for strangers", seen, forStrangers);
  ok(
    "and the quiet page is there while the answers are awaited",
    seen.some((f) => f.waits),
  );
  await hasWorker(H);
  for (const [how, again] of /** @type {[string, () => Promise<any>][]} */ ([
    ["loaded again", () => H.p.reload()],
    ["loaded again past the saved app", () => hardReload(H)],
  ])) {
    await again();
    await H.has(".tcard");
    await sleep(2500); // (the answers come, and change nothing)
    seen = (await frames(H)).filter((f) => f.root);
    none(`${how}: nothing for strangers`, seen, forStrangers);
    ok(
      `${how}: the trips are there with the first picture, and stay`,
      seen.length > 0 && seen.every((f) => f.lines === seen[0].lines && f.lines >= 2 && !f.waits),
      JSON.stringify(seen.map(({ ms, lines, waits }) => ({ ms, lines, waits }))),
    );
  }
  await H.ctx.setOffline(true);
  await H.p.reload();
  await H.has(".offnote");
  ok("without a connection the trips stay too", (await H.count(".tcard")) >= 2 && !(await H.count(".welcome")));
  await H.ctx.setOffline(false);

  // Signed out as the host: a device that others use too must not go on showing the site's trips.
  await H.p.goto(`${BASE}/#host/access`);
  const kept = () => H.p.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  ok("before the host signs out, the device remembers the list", (await kept()).includes("Another trip"));
  const T = await H.ctx.newPage();
  await T.goto(`${BASE}/`);
  await T.waitForSelector(".tcard");
  // (The other tests share this host's session: it goes from this device, not from the server.)
  await H.ctx.route(`${BASE}/api/host`, async (r) => {
    if (r.request().method() !== "DELETE") return r.fallback();
    await H.ctx.clearCookies();
    await r.fulfill({ contentType: "application/json", body: '{"ok":true}' });
  });
  await H.clickText(".btn", /Sign out as admin/);
  ok(
    "after it nothing of the list is left on the device",
    await until(async () => !/Another trip|Only trip/.test(await kept())),
    await kept(),
  );
  ok("nor in another tab", await until(async () => !(await T.locator(".tcard, .tline").count())));
  await H.p.goto(`${BASE}/`);
  await H.has(".welcome .getin");
  await H.p.reload();
  await H.has(".welcome .getin");
  await sleep(2000);
  seen = (await frames(H)).filter((f) => f.root);
  none("then it is a stranger's at once, and shows no trip", seen, (f) => !f.welcome || f.lines > 0);

  // …and when the session ends in another way, and the server says so.
  await H.ctx.addCookies(cookies((await freshHost()).jar));
  await H.p.evaluate(() => localStorage.removeItem("tm.home")); // (as /setup does after a sign-in)
  await H.p.reload();
  await H.has(".tcard");
  await until(async () => (await kept()).includes("Another trip"));
  await H.ctx.clearCookies();
  await H.p.reload();
  ok(
    "a session that ended elsewhere takes the list along",
    (await H.has(".welcome")) && !/Another trip|Only trip/.test(await kept()),
    await kept(),
  );
  await H.ctx.close();
}

/* ---------- someone in one trip ---------- */
{
  const M = await open(one, "mia", { worker: true });
  await M.live();
  await watchFrames(M);
  // The first time nobody knows whether this is the host too: the home page asks, quietly.
  await M.p.goto(`${BASE}/`);
  ok("someone in one trip gets there from the home page", await until(() => path(M) === `/${one.slug}/`));
  await M.loaded();
  await hasWorker(M);
  await slow(M);
  const elsewhere = (f) => f.root > 0 && (f.welcome || f.waits || f.cards > 0 || f.at === "/");
  for (const [how, again] of /** @type {[string, () => Promise<any>][]} */ ([
    ["the home page again", () => M.p.goto(`${BASE}/`)],
    [
      "the same without a connection",
      async () => {
        await M.ctx.setOffline(true);
        await M.p.goto(`${BASE}/`);
      },
    ],
  ])) {
    await again();
    await M.loaded();
    const seen = await frames(M);
    none(`${how}: straight to the trip, no other screen on the way`, seen, elsewhere);
    ok(`${how}: the address is the trip's`, path(M) === `/${one.slug}/`, M.p.url());
  }
  await M.ctx.setOffline(false);
  await M.p.goto(`${BASE}/#trips`);
  ok(
    "the list of trips still opens",
    (await M.has(`.tcard[data-trip="${one.id}"]`)) && path(M) === "/" && (await M.count(".tcard")) === 1,
  );
  await sleep(1500);
  ok("and stays", path(M) === "/" && (await M.count(".tcard")) === 1);

  // A second trip that isn't over either: the list, at the first picture from the next time on.
  await press(M, must(await two.api(two.owner, "POST", "people", { name: "Mia", role: "member" })).join);
  await until(() => path(M) === `/${two.slug}/`);
  await M.has("#emptyList, #starter, .card");
  for (let i = 0; i < 2; i++) {
    await M.p.goto(`${BASE}/`);
    ok(
      "in two trips: the list, the next one as a card and the other as a line",
      await M.until(
        () =>
          document.querySelectorAll(".tcard:not(.ghost)").length === 1 &&
          document.querySelectorAll(".coming .tline").length === 1,
      ),
    );
  }
  await M.until(() => /** @type {any} */ (window).__frames.some(({ now }) => now.root)); // (what is there may not be drawn yet)
  const seen = (await frames(M)).filter((f) => f.root);
  none("in two trips: with the first picture", seen, (f) => f.cards !== 1 || f.lines !== 2);
  await M.ctx.close();
}

/* ---------- a trip ---------- */
{
  const A = await open(one, "anna", { worker: true });
  await A.live();
  await hasWorker(A);
  await until(() => A.p.evaluate((id) => !!localStorage.getItem(`tm.${id}.session`), one.id));
  await sleep(1500); // (its copy is saved)
  await watchFrames(A);
  await slow(A);
  await A.p.reload();
  await A.loaded();
  await A.live();
  let seen = (await frames(A)).filter((f) => f.root);
  none("a trip that was open before never shows as an empty list", seen, (f) => f.skeleton || !f.places);
  none("nor under the app's own name", seen, (f) => f.title !== "Only trip" || f.tab !== "Only trip");
  none("nor with “All 0”", seen, (f) => !/All *[1-9]/.test(f.chips));
  none("nor as offline while it is still connecting", seen, (f) => f.badge && f.badge !== "Live");
  ok(
    "the drawer is where it belongs with the first picture",
    new Set(seen.map((f) => f.top)).size === 1,
    [...new Set(seen.map((f) => f.top))].join(),
  );
  ok("nothing lies over it that says so later", await A.has("#addBtn"));

  // The same phone without the copy, and a server that fails.
  const F = await device({ who: "anna's new phone" });
  await F.ctx.addCookies(cookies(one.owner.jar));
  await watchFrames(F);
  let fails = true;
  await F.ctx.route(`**/t/${one.id}/api/**`, async (r) => {
    await sleep(700);
    if (fails) await r.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
    else await r.continue().catch(() => {});
  });
  await F.p.goto(`${BASE}/${one.slug}/`);
  await F.has("#loadmsg[role=alert]");
  seen = (await frames(F)).filter((f) => f.title);
  none("on its way for the first time, the trip has its name already", seen, (f) => f.title !== "Only trip");
  none(
    "and nothing to press that does nothing yet",
    seen.filter((f) => f.skeleton),
    (f) => f.chips || f.buttons,
  );
  await sleep(2500);
  ok(
    "when it can't be had, there is no map of the whole world, and a way to the other trips",
    !(await F.count(".maplibregl-canvas")) && (await F.has("#menuBtn")) && !(await F.count("#addBtn")),
  );
  fails = false;
  await F.click("#loadmsg button");
  ok("and all of it once the server answers", (await F.loaded()) && (await F.has("#addBtn")));
  ok("with its map", await F.has(".maplibregl-canvas", 40_000));
  await F.live();

  // An edit: sent at once it says nothing; what the server doesn't take is said, quietly.
  const said = () => F.p.evaluate(() => document.querySelector(".grab span:not(.handle span)")?.textContent || "");
  await F.openPlace("tasca");
  await F.click("#tDone");
  await sleep(300);
  ok("an edit on its way says nothing at first", (await said()) === "Live", await said());
  await F.gone(".syncdot.warn");
  fails = true;
  await F.click("#tDone");
  ok("one that takes longer: “Saving…”", await F.says(".syncdot.warn", "Saving…"));
  ok(
    "one that the server doesn't take: where it is meanwhile",
    await F.says(".syncdot.warn", "No answer: will sync", 12_000),
    await said(),
  );
  ok(
    "all of it can be read beside the handle",
    await F.p.evaluate(() => {
      const text = document.querySelector(".syncdot.warn span");
      return !!text && text.scrollHeight <= text.clientHeight + 1;
    }),
  );
  if (process.env.SHOTS) await F.p.screenshot({ path: `${process.env.SHOTS}/badge.png` });
  fails = false;
  ok("and it is sent in the end", await F.gone(".syncdot.warn", 40_000));
}
await done();
