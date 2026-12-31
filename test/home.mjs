// The home screen: what a stranger, a friend with one trip, someone with several and the host see; making a trip on a
// phone in four steps up to its first steps; copying, archiving, deleting and bringing back; export and import of a trip
// in the browser; the owner's import key.   test/local.sh home
import { readFileSync } from "node:fs";
import { openArchive } from "../lib/archive.ts";
import {
  BASE,
  checkedAgo,
  device,
  done,
  emptyTrip,
  freshHost,
  invite,
  keyDevice,
  must,
  ok,
  open,
  press,
  sampleTrip,
  signInAs,
  sleep,
  until,
} from "./helpers.mjs";

const path = (d) => new URL(d.p.url()).pathname;
const hash = (d) => new URL(d.p.url()).hash;
/** This phone's passkeys are gone: the browser's stand-in holds three at most. */
const forgetKeys = async (d) => {
  for (const key of await d.keys()) await d.lose(key);
};
/** The place search answers with an invented town that has an extent, as Photon does for towns. */
const TOWN = {
  type: "Feature",
  geometry: { type: "Point", coordinates: [-9.14, 38.71] },
  properties: {
    type: "city",
    name: "Vila Exemplo",
    state: "Exemplo",
    country: "Portugal",
    extent: [-9.23, 38.8, -9.08, 38.69],
  },
};
const town = (d) =>
  d.ctx.route(
    (u) => u.hostname === "photon.komoot.io",
    (r) =>
      r.fulfill({
        headers: { "access-control-allow-origin": "*" },
        contentType: "application/json",
        body: JSON.stringify({
          type: "FeatureCollection",
          features: new URL(r.request().url()).searchParams.get("q")?.includes("nowhere") ? [] : [TOWN],
        }),
      }),
  );
/** The download that a press starts, as {name, file}. */
const download = async (d, press) => {
  const [x] = await Promise.all([d.p.waitForEvent("download", { timeout: 60_000 }), press()]);
  return { name: x.suggestedFilename(), file: await x.path() };
};
const card = (id) => `[data-trip="${id}"]`;
const errorText = (d) => d.text("[role=alert]");

const one = await sampleTrip("First trip");
const two = await sampleTrip("Second trip");
must(await one.api(one.owner, "PATCH", "doc/trip/config", { title: "First trip" }));
must(
  await two.api(two.owner, "PATCH", "doc/trip/config", {
    title: "Second trip with a rather long name for a phone",
    start: "2020-04-10",
    end: "2020-04-15",
  }),
);

/* ---------- who sees what ---------- */
const S = await device();
await S.ctx.addInitScript(() => {
  const ask = requestAnimationFrame;
  window.drawn = 0; // how often something was drawn
  window.requestAnimationFrame = (then) => ask((now) => (window.drawn++, then(now)));
});
await S.p.goto(`${BASE}/`);
ok("a stranger sees how to get in", await S.has(".getin #incode"));

// Tripo there: the flat picture first, then the 3D toy, which can be turned (web/src/ui/home/toy/)
ok("the logo says the name", (await S.p.getAttribute(".homebar .logo", "aria-label")) === "Tripopotamus");
const boxOf = (sel) => S.p.locator(sel).evaluate((x) => JSON.stringify(x.getBoundingClientRect()));
const flat = [await boxOf(".toy"), await boxOf(".intro h1")].join();
ok("the 3D toy takes the place of the picture", await S.has(".toy.live", 40_000));
ok("and nothing around it jumps", flat === [await boxOf(".toy"), await boxOf(".intro h1")].join());
/** Whether nothing is drawn for half a second, within some seconds. */
const rests = async () => {
  for (let i = 0; i < 40; i++) {
    const before = await S.p.evaluate(() => window.drawn);
    await sleep(500);
    if (before === (await S.p.evaluate(() => window.drawn))) return true;
  }
  return false;
};
const lookNow = async () => (await S.p.locator(".toy canvas").screenshot()).toString("base64");
ok("at rest nothing is drawn", await rests());
const atFront = await lookNow();
const toy = await S.p.locator(".toy").boundingBox();
const middle = [toy.x + toy.width / 2, toy.y + toy.height / 2];
await S.p.mouse.move(middle[0], middle[1]);
await S.p.mouse.down();
await S.p.mouse.move(middle[0] + 60, middle[1] + 10, { steps: 6 });
await sleep(300);
const turned = await lookNow();
ok("a drag turns it", turned !== atFront);
await S.p.mouse.up();
ok(
  "let go of, it faces the front again",
  await until(async () => (await rests()) && (await lookNow()) === atFront, 40_000),
);
await S.p.locator(".toy").focus();
await S.p.keyboard.press("ArrowRight");
await sleep(300);
ok("an arrow key turns it too", (await lookNow()) !== atFront);
await S.p.evaluate(() => {
  const toy = document.querySelector(".toy");
  const send = (type, x, buttons) =>
    toy.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: x, clientY: 200, buttons, bubbles: true }));
  toy.blur(); // (or its focus ring is in the picture)
  toy.setPointerCapture = () => {}; // (it only takes real pointers)
  send("pointerdown", 100, 1);
  for (let x = 110; x < 200; x += 10) send("pointermove", x, 0);
  delete toy.setPointerCapture;
});
ok(
  "a mouse whose button is no longer down doesn't turn it",
  await until(async () => (await rests()) && (await lookNow()) === atFront, 40_000),
);
ok(
  "a finger going up or down still scrolls the page, and it has a name",
  await S.p.evaluate(() => {
    const x = document.querySelector(".toy");
    return getComputedStyle(x).touchAction === "pan-y pinch-zoom" && /Tripo/.test(x.getAttribute("aria-label") || "");
  }),
);
await S.p.evaluate(() => {
  const gl = document.querySelector(".toy canvas").getContext("webgl");
  window.taken = gl.getExtension("WEBGL_lose_context");
  window.taken.loseContext();
});
ok("the picture is back when the browser takes the graphics away", await S.gone(".toy.live"));
await S.p.evaluate(() => window.taken.restoreContext());
ok("and the toy when it gives them back", await S.has(".toy.live"));
// (at this width the canvas is to be 300 wide, as every new one is, but those are only 150 high)
const wide = await device({ model: "Desktop Chrome", viewport: { width: 1042, height: 800 } });
await wide.p.goto(`${BASE}/`);
await wide.has(".toy.live", 40_000);
const pixels = await wide.p.locator(".toy canvas").evaluate((x) => [x.width, x.height].join());
ok("its canvas is as high as wide", pixels === "300,300", pixels);
await wide.ctx.close();
const none = await device();
await none.ctx.addInitScript(() => {
  HTMLCanvasElement.prototype.getContext = () => null;
});
const quiet = none.p.waitForEvent("console", { predicate: (m) => /flat picture/.test(m.text()), timeout: 40_000 });
await none.p.goto(`${BASE}/`);
await quiet;
ok("without WebGL the picture stays", (await none.has(".toy img")) && !(await none.count(".toy.live")));
await none.ctx.close();

const words = await S.p.evaluate(() => document.body.innerText + document.documentElement.innerHTML);
ok(
  "a stranger sees nothing of any trip",
  !/First trip|Second trip|Lisbon/.test(words) &&
    !words.includes(one.slug) &&
    !words.includes(one.id) &&
    !(await S.count("[data-trip]")),
);
await S.p.goto(`${BASE}/#new`);
ok(
  "a stranger can't start a trip: the page asks for the host's passkey",
  (await S.has(".getin .btn")) && !(await S.count(".destq")),
);
await S.p.goto(`${BASE}/#`);
await S.p.reload();
await S.has(".getin #incode");
await S.until(() => document.activeElement?.matches(".homepage"));
await S.p.keyboard.press("End");
ok(
  "the keys scroll the page at once, before anything in it was pressed",
  await S.until(() => document.querySelector(".homepage").scrollTop > 100),
);
await S.p.locator(".footlang select").selectOption("sk");
ok(
  "a stranger can choose another language, by its own name",
  (await S.until(() => document.documentElement.lang === "sk")) &&
    (await S.says(".footlang option:checked", "Slovenčina")) &&
    (await S.says(".homefoot a", "O tejto stránke")),
);
await S.p.reload();
ok("the language is kept", await S.says(".homefoot a", "O tejto stránke"));
await S.p.locator(".footlang select").selectOption("en");
await S.click("#about");
ok(
  "About starts at its top, names itself in the browser's tab, and leads to the guide and the code",
  (await S.until(() => document.activeElement?.tagName === "H1" && !document.querySelector(".homepage").scrollTop)) &&
    /^About this site/.test(await S.p.title()) &&
    (await S.count('.about a[href$="/docs/GUIDE.md"]')) === 1,
  await S.p.title(),
);
await S.ctx.close();

const M = await open(one, "mia");
await M.p.goto(`${BASE}/`);
ok("someone with one trip goes straight there", (await until(() => path(M) === `/${one.slug}/`)) && (await M.loaded()));
await M.toList();
await M.has('#tripMenu a[href="/#trips"]');
await M.click('a[href="/#trips"]');
ok(
  "someone with one trip reaches the home screen from the menu",
  (await M.has(card(one.id))) && !(await M.count("#newTrip")) && !(await M.count(".tmore")),
);
const link2 = await invite(two, "mia");
await press(M, link2);
await M.loaded();
await M.p.goto(`${BASE}/`);
ok("with one trip to come and one that is over, the one to come opens", await until(() => path(M) === `/${one.slug}/`));
await M.p.goto(`${BASE}/#trips`);
ok(
  "in the list the coming one is a card, and the other among the past ones",
  (await M.has(`.tcard${card(one.id)}`)) && (await M.has(`#past ${card(two.id)}`)) && (await M.count(".tcard")) === 1,
  (await M.texts(".tname")).join(" | "),
);
await M.click("#past summary");
ok(
  "the trips on the home screen have their dates, and how long it is until then",
  /April 2027/.test(await M.text(".tcard .tfacts")) &&
    /In \d+ days/.test(await M.text(".tbadge")) &&
    /April 2020/.test(await M.text("#past .tline small")),
  `${await M.text(".tcard .tfacts")} · ${await M.texts(".tbadge")}`,
);
const small = await M.p.evaluate(() =>
  [...document.querySelectorAll(".homepage a, .homepage button")]
    .filter((x) => {
      const r = x.getBoundingClientRect();
      return r.width && (r.height < 43.5 || r.width < 43.5);
    })
    .map((x) => `${x.textContent} ${x.getBoundingClientRect().height}`),
);
ok("everything to press is at least 44 px", !small.length, small.join(" | "));
ok(
  "the page is no wider than the phone",
  await M.p.evaluate(() => {
    const h = document.querySelector(".homepage");
    return h.scrollWidth <= h.clientWidth;
  }),
  await M.p.evaluate(() => {
    const w = document.querySelector(".homepage").clientWidth;
    return [...document.querySelectorAll(".homepage *")]
      .filter((x) => x.getBoundingClientRect().right > w + 0.5)
      .map((x) => `${x.tagName}.${x.className?.baseVal ?? x.className}`)
      .slice(0, 5)
      .join(" ");
  }),
);
await M.ctx.route("**/api/me/trips", (r) => r.abort());
await M.p.reload();
ok(
  "without a connection: the trips this phone has kept, and it says so",
  (await M.has(".offnote")) && (await M.count("[data-trip]")) === 2,
);
await M.ctx.unroute("**/api/me/trips");
await M.clickText(".offnote button", /Try again/);
ok(
  "without a connection at first: trying again helps",
  (await M.gone(".offnote")) && (await M.count("[data-trip]")) === 2,
);
await M.ctx.close();

/* ---------- the host makes a trip on a phone ---------- */
const H = await keyDevice("the host", { model: "iPhone 15", acceptDownloads: true });
const host = await freshHost();
await H.ctx.addCookies(
  [...host.jar].map(([name, value]) => ({
    name,
    value,
    url: BASE.replace("http:", "https:"),
    secure: true,
    httpOnly: true,
    sameSite: /** @type {const} */ ("Lax"),
  })),
);
await town(H);
await H.p.goto(`${BASE}/`);
ok(
  "the host sees every trip of the site, also without being in one, and one button for a new one",
  (await H.has(`.others ${card(one.id)}`)) &&
    (await H.count('a[href="/#new"]')) === 1 &&
    !(await H.count(".firsttrip")),
);
ok(
  "every trip there can be pressed",
  (await H.count(".tcard")) === (await H.count(".tcard > a[href]")) && (await H.count(".tcard")) >= 2,
);
await H.click(`${card(one.id)} > a`);
ok("a press opens it, also one that the host isn't in", (await H.has("#visiting")) && path(H) === `/${one.slug}/`);
await H.live();
const seenBy = must(await one.api(one.owner, "GET", "people"));
ok("the people of the trip don't see the host there", !seenBy.some((p) => /host|admin/i.test(p.name)));
await H.click("#menuBtn");
ok("what is only for the trip's people is not offered", (await H.has("#adminBtn")) && !(await H.count("#meetBtn")));
await H.click("#menuPeople");
ok(
  "among the people: who the host is here, and neither a code for a phone nor passkeys",
  (await H.has("#visiting")) && (await H.has("#invitePerson")) && !(await H.count(".you, #showCode, #addPasskey")),
);
await H.p.goBack();
await H.p.goto(`${BASE}/`);
ok("back among the trips it is still one the host isn't in", await H.has(`.others ${card(one.id)}`));
// joining: another trip than the ones below, whose people are counted
const J = await emptyTrip({ name: "Join me", owner: "Olga" });
await H.p.goto(`${BASE}/#open/${J.slug}`);
await H.click("#visiting a");
await H.has("#joinname");
await H.p.fill("#joinname", "Olga");
await H.click(".step form .btn");
ok("a name that is taken is refused with the way for whoever has it", await H.says(".step [role=alert]", "Is it you?"));
await H.p.fill("#joinname", "Hana");
await H.click(".step form .btn");
await H.has(".pkcard");
await H.clickText(".pkcard button", /Create my passkey/);
ok(
  "the host joins and is an owner whom the others see",
  (await until(() => path(H) === `/${J.slug}/`)) &&
    (await H.has("#sheet")) &&
    !(await H.count("#visiting")) &&
    must(await J.api(J.owner, "GET", "people")).some((p) => p.name === "Hana" && p.role === "owner"),
);
await H.has("#addBtn"); // (before that the app doesn't know yet that they may add something)
await H.click("#menuBtn");
await H.click("#homeBtn");
ok("Where I stay, in a trip without a stay, opens the form to add one", await H.has("#f-staytype"));
// a trip that is archived
const Z = await emptyTrip({ name: "Long over", owner: "Olga" });
must(await (await freshHost()).call("PATCH", `/api/trips/${Z.id}`, { status: "archived" }));
await H.p.goto(`${BASE}/#open/${Z.slug}`);
ok("an archived trip says that it is", await H.says("#archived", "nobody can change anything"));
ok("and offers no button that adds a place", (await H.has("#locBtn")) && !(await H.count("#addBtn")));
await H.click("#visiting a");
await H.clickText(".step button", /^Make it active again/);
ok("joining it begins with making it active again, on the same page", await H.has("#joinname"));
must(await (await freshHost()).call("DELETE", `/api/trips/${Z.id}`));
await H.p.goto(`${BASE}/#open/no-such-trip`);
ok("an address without a trip says so", await H.says("h1", "There is no trip"));
await H.p.goto(`${BASE}/#host`);
ok(
  "Admin opens with the site in numbers, what needs attention, the trips and what happened",
  (await H.says(".figures", "places")) &&
    (await H.says(".matters .m-onePasskey", "You have one passkey")) &&
    (await H.has(`.adminpart ${card(J.id)}`)) &&
    (await H.says(".loglines", "Joined a trip")),
);
await H.click('.adminnav a[href="/#host/trips"]');
ok(
  "a trip that was just joined isn't said to be empty",
  await H.until(
    (id) => /active just now/.test(document.querySelector(`.adminpart [data-trip="${id}"]`)?.textContent),
    J.id,
  ),
  await H.text(`.adminpart ${card(J.id)}`),
);
ok(
  "its list has every trip, also the deleted ones, and Back goes to the overview",
  (await H.has(`.adminpart ${card(one.id)}`)) &&
    (await H.p.goBack(), await H.has(".figures")) &&
    (await H.p.goForward(), await H.has(".adminseg")),
);
await H.clickText(".adminseg button", /^Deleted/);
ok("the deleted trips are one press away", await H.gone(`.adminpart ${card(one.id)}`));
await H.clickText(".adminseg button", /^All/);
await H.p.fill("#findTrip", "no trip is called this");
ok(
  "a search among the trips that finds nothing says so",
  await H.says(".adminpart [role=status]", "No trip has this name"),
);
await H.p.fill("#findTrip", J.slug);
ok("a trip is found by its address", await H.says(".adminpart [role=status]", "Found: 1"));
await H.click(`${card(J.id)} > a`);
ok(
  "a trip's page has its numbers, its people and what can be done",
  (await H.says(".figures", "places")) &&
    (await H.says(".whodid", "Owner")) &&
    (await H.has(".tmenu .bad")) &&
    (await H.says(".loglines", "Joined a trip")),
);
await H.p.goto(`${BASE}/#host/trip/${one.id}`);
await H.clickText(".tmenu button", /Invite, change and remove people/);
ok(
  "from a trip's page the admin manages its people without being in it",
  (await H.has("#invitePerson")) && path(H) === `/${one.slug}/` && hash(H) === "",
);
await H.p.goto(`${BASE}/#host/trip/${one.id}`);
await H.clickText(".tmenu button", /The history/);
ok("and opens its history", (await H.has(".arow")) && path(H) === `/${one.slug}/`);
await H.p.goto(`${BASE}/#host/trip/${one.id}`);
await H.click(".tmenu .bad");
await H.has(".pdialog");
await H.p.goBack();
ok(
  "the phone's Back closes a question and stays on the trip's page",
  (await H.gone(".pdialog")) && hash(H) === `#host/trip/${one.id}` && (await H.has(".tmenu .bad")),
);
await H.click(".step .back");
ok("and Back at the top leads to where one came from", await H.has(".adminnav"));
// later somebody makes them an ordinary member there: the admin's tools stay
{
  const { id } = must(await J.api(J.owner, "GET", "people")).find((p) => p.name === "Hana");
  must(await J.api(J.owner, "PATCH", `people/${id}`, { role: "member" }));
  await H.p.goto(`${BASE}/#host/trip/${J.id}`);
  await H.p.reload(); // (the list of the trips says what one is in each)
  await H.has("#tripPeople .whoopen");
  if (process.env.SHOTS) await H.p.screenshot({ path: `${process.env.SHOTS}/member-1-admin.png`, fullPage: true });
  await H.p.locator("#tripPeople .whoopen", { hasText: "Olga" }).click();
  ok("an admin who is a member there still opens people as the admin", await H.says("#visitOver", "Go on as Hana"));
  await H.live();
  ok("…and can do what an owner can", (await H.has("#invitePerson")) && path(H) === `/${J.slug}/`);
  if (process.env.SHOTS) await H.p.screenshot({ path: `${process.env.SHOTS}/member-2-people.png` });
  await H.click("#visitOver");
  ok("one press, and they go on as themselves", await H.gone("#visitOver"));
  ok(
    "a member again, on the same device",
    (await H.has("#menuBtn")) && (await H.gone("#invitePerson")) && !(await H.count(".signedout")),
  );
}
await H.p.goto(`${BASE}/#host/trip/no-such-trip`);
ok("a trip that isn't there is said to be gone", await H.says("h1", "There is no such trip"));
// a trip without an owner, looked after on the admin's page about it
const lost = must(await (await freshHost()).post("/api/trips", { name: "Without an owner", owner: "Vera" }));
must(await host.post(`/api/trips/${lost.id}/visit`, {}));
for (const { id } of must(await host.get(`/t/${lost.id}/api/invites`)))
  must(await host.call("DELETE", `/t/${lost.id}/api/invites/${id}`));
await H.p.goto(`${BASE}/#host`);
await H.p.reload();
await H.has(".loglines li");
await H.p.goto(`${BASE}/#host/trip/${lost.id}`);
ok("a trip that nobody can manage says so on its page", await H.has(".matters .m-noOwner"));
await H.clickText(".tmenu button", /^Let the owner back in/);
await H.clickText(".pdialog button", /Make the invitation/);
await H.clickText(".pdialog .linkbox button", /^Close$/);
ok("and no longer, once an invitation waits for the owner", await H.gone(".matters .m-noOwner"));
await H.clickText(".tmenu button", /^Archive/);
await H.clickText(".tmenu button", /active again/);
await H.p.goto(`${BASE}/#host`);
ok("what the admin just did is among what happened lately", await H.says(".loglines", "Trip archived"));
// an answer about the trips that was slower than a later one
await H.p.goto(`${BASE}/#trips`);
await H.has(`.others ${card(lost.id)}`);
let asked = 0;
let late = false; // the slow answer has come
await H.ctx.route("**/api/trips", async (r) => {
  if (r.request().method() !== "GET") return r.continue();
  const response = await r.fetch();
  const isFirst = !asked++;
  if (isFirst) await until(() => asked > 1);
  if (isFirst) await sleep(1500);
  await r.fulfill({ response });
  if (isFirst) late = true;
});
await H.p.evaluate(() => dispatchEvent(new Event("online"))); // (every list is asked for again then)
await until(() => asked === 1);
await H.click(`${card(lost.id)} .tmore`);
await H.clickText(".tmenu button", /^Archive/);
await until(() => late);
await sleep(500);
ok("an older list of the trips doesn't take the place of a newer one", await H.has(`.tfold ${card(lost.id)}`, 1000));
await H.ctx.unroute("**/api/trips");
must(await (await freshHost()).call("DELETE", `/api/trips/${lost.id}`));
await H.p.goto(`${BASE}/#host/log`);
await H.has(".loglines li");
await H.clickText(".adminseg button", /^Access/);
ok(
  "the log shows only who had access, when asked for that",
  await H.until(
    () => !/Joined a trip|Trip created/.test(document.querySelector(".loglines")?.textContent || "Trip created"),
  ),
);
await H.p.goto(`${BASE}/#host/access`);
ok("the devices where one is the admin are listed, this one named", await H.says("#hostDevices", "this device"));
let away = false; // the other device was signed out
const signedIn = (id, here) => ({
  id,
  device: here ? "Mac · Safari" : "Android · Chrome",
  created_at: 1,
  last_seen: 2,
  here,
});
await H.ctx.route("**/api/host/sessions", (r) =>
  r.fulfill({ json: { sessions: [signedIn("a", true), ...(away ? [] : [signedIn("b", false)])] } }),
);
await H.ctx.route("**/api/host/sessions/b", (r) => {
  away = r.request().method() === "DELETE";
  return r.fulfill({ json: { ok: true, signedOut: 1 } });
});
await H.p.reload();
await H.click("#hostDevices button");
ok("another device can be signed out", (await until(() => away)) && (await H.gone("#hostDevices button")));
await H.ctx.unroute("**/api/host/sessions");
await H.ctx.unroute("**/api/host/sessions/b");
// The admin's session ends while the page is open (it comes back after this).
await H.p.goto(`${BASE}/#host/trips`);
await H.has(".adminseg");
const cookies = await H.ctx.cookies();
await H.ctx.clearCookies();
await H.click('.adminnav a[href="/#host/log"]');
ok(
  "signed out meanwhile: the page says so and offers to sign in again, right there",
  (await H.says("h1", "You’re signed out as the admin")) && hash(H) === "#host/log",
);
await H.ctx.addCookies(cookies);
await H.p.reload();
ok("signed in again, the page goes on where it was", await H.has(".adminnav"));
must(await (await freshHost()).call("DELETE", `/api/trips/${J.id}`));
await forgetKeys(H);
await H.p.goto(`${BASE}/`);
await H.p.reload();
const began = Date.now();
await H.click('a[href="/#new"]');
await H.has(".destq");
await H.p.fill(".destq", "nowhere");
await H.p.keyboard.press("Enter");
ok("a search that finds nothing says so", await H.says(".dest", "Nothing found"));
await H.p.fill(".destq", "Vila Exemplo");
await H.p.keyboard.press("Enter");
await H.has(".destlist");
ok("a search says how many it found", await H.says(".dest [role=status]", "1 result"));
await H.clickText(".destlist button", /Vila Exemplo/);
ok("choosing a destination goes on to the dates", (await H.has("input[type=date]")) && hash(H) === "#new/when");
await H.p.locator("input[type=date]").first().fill("2030-06-10");
await H.p.locator("input[type=date]").last().fill("2030-06-05");
ok(
  "a last day before the first is not accepted",
  (await H.says(".step .pwrong", "before")) && (await H.p.locator(".btn.big").isDisabled()),
);
await H.p.locator("input[type=date]").last().fill("2030-06-14");
ok("the form for a new trip counts the days", await H.says(".step [role=status]", "5 days"));
await H.click(".btn.big");
await H.has(".style");
await H.p.goBack();
ok(
  "the phone's back button goes one step back and keeps what was typed",
  await H.until(() => /** @type {any} */ (document.querySelector("input[type=date]"))?.value === "2030-06-10"),
);
await H.p.reload();
await H.has("input[type=date]");
ok(
  "a reload keeps the step and what was typed",
  await H.until(() => /** @type {any} */ (document.querySelector("input[type=date]"))?.value === "2030-06-10"),
);
await H.click(".btn.big");
await H.has(".style");
ok("each style has its picture", (await H.count(".style .scene")) === 5);
await H.click('.style input[value="nature"]');
ok("the chosen kind is marked", (await H.has(".style.on input:checked")) && (await H.count(".style.on")) === 1);
ok(
  "the bar with Next is flush with the lower edge, and the last kind ends above it",
  await H.until(() => {
    const page = document.querySelector(".homepage");
    page.scrollTop = page.scrollHeight;
    const bar = document.querySelector(".stickygo").getBoundingClientRect();
    const last = [...document.querySelectorAll(".style")].at(-1).getBoundingClientRect();
    return Math.abs(bar.bottom - innerHeight) < 1 && last.bottom < bar.top;
  }),
);
await H.click(".btn.big");
await H.has("#newname");
ok("a name is suggested", (await H.p.inputValue("#newname")) === "Vila Exemplo 2030", await H.p.inputValue("#newname"));
const cardColor = () =>
  H.p.evaluate(() => /** @type {HTMLElement} */ (document.querySelector(".preview .scene")).getAttribute("style"));
const chosen = await cardColor();
await H.p.fill("#newname", "Another name altogether");
ok("the card keeps its colour while the name is typed", (await cardColor()) === chosen, chosen);
await H.p.fill("#newname", "Vila Exemplo 2030");
await H.p.fill("#newowner", "Nora");
await H.click(".btn.big");
ok("the trip is made, and the last step is the owner's passkey", await H.has(".pkcard"), await errorText(H));
await H.clickText(".pkcard button", /Create my passkey/);
ok(
  "then its map opens, with the first steps on top",
  (await until(() => path(H) === "/vila-exemplo-2030/")) && (await H.has("#starter")),
  H.p.url(),
);
console.log(`    (made in ${Math.round((Date.now() - began) / 1000)} s, with the detours above)`);
const slug = path(H).split("/")[1];
const call = (d, method, url, body, headers = {}) =>
  d.p.evaluate(
    async ([m, u, b, h]) => {
      const r = await fetch(u, {
        method: m,
        headers: { ...(b === undefined ? {} : { "content-type": "application/json" }), ...h },
        body: b === undefined ? undefined : JSON.stringify(b),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [method, url, body, headers],
  );
const { body: at } = await call(H, "GET", `/api/at/${slug}`);
const api = `/t/${at.id}/api`;
const docsOf = async (d, id = at.id) => (await call(d, "GET", `/t/${id}/api/docs`)).body;
const made = await docsOf(H);
const cfg = made.docs.find((x) => x.id === "config").data;
ok(
  "the settings are those that were chosen",
  cfg.city === "Vila Exemplo" &&
    cfg.start === "2030-06-10" &&
    cfg.end === "2030-06-14" &&
    cfg.preset === "nature" &&
    cfg.mapStyle === "topo" &&
    !!cfg.categories.trail &&
    /^#/.test(cfg.color) &&
    chosen.includes(cfg.color),
  JSON.stringify(cfg).slice(0, 200),
);
ok(
  "the new trip's map reaches further than the town, and the offline part lies inside",
  cfg.bounds[0][0] < 38.69 &&
    cfg.bounds[1][0] > 38.8 &&
    cfg.offline.bounds[0][0] >= cfg.bounds[0][0] &&
    cfg.offline.bounds[1][1] <= cfg.bounds[1][1],
  JSON.stringify([cfg.bounds, cfg.offline]),
);
ok("Nora is its owner", made.me.role === "owner" && made.me.name === "Nora");

// Back from the new trip: not to a form that would make it again
await H.live();
await H.p.goBack();
ok(
  "Back from the new trip doesn't lead to its form, but to the trips",
  (await H.has(`.tcard${card(at.id)}`)) && !(await H.count("#newname")) && hash(H) === "#trips",
  `${H.p.url()} ${(await H.text("main")).slice(0, 200)}`,
);
await H.p.goto(`${BASE}/${slug}/`);
await H.has("#starter");
await H.live();

// the first step: a stay, whatever the search says it is
await H.clickText("#starter button", /Add where you stay/);
ok(
  "“Add where you stay” opens a stay",
  (await H.has("#f-staytype")) && !(await H.count("#f-cats")) && (await H.says("#sheet h2", "Where you stay")),
  await H.text("#sheet h2"),
);
await H.p.fill("#f-where", "Vila");
await H.click("#f-search");
await H.click("#f-found button");
ok(
  "a search result doesn't make something else of the stay that is being added",
  (await H.until(() => !!(/** @type {any} */ (document.querySelector("#f-name"))?.value))) &&
    (await H.count("#f-staytype")) === 1 &&
    !(await H.count("#f-cats")),
);
await H.click('#f button[type="submit"]');
await H.has(".staybox");
await H.toList();
ok(
  "with a stay added, that first step is done, and only the next one shows",
  await H.until(() => /Add three places.*1 of/.test(document.querySelector("#starter")?.textContent || "")),
  (await H.texts("#starter li")).join(" | "),
);
ok("with only a stay, the heading counts no places", !/place/.test(await H.text(".headtext .small")));
for (const p of (await docsOf(H)).docs.filter((x) => x.col === "places"))
  must({ ...(await call(H, "DELETE", `${api}/doc/places/${p.id}`)), text: "" });
await H.gone("#startMore");

// the first steps tick themselves off
for (let i = 0; i < 3; i++)
  must({
    ...(await call(H, "PUT", `${api}/doc/places/p-${i}`, {
      name: `Trail ${i}`,
      cat: "trail",
      lat: 38.71 + i / 1000,
      lng: -9.14,
      notes: "private words",
      done: i === 0,
    })),
    text: "",
  });
must({
  ...(await call(H, "PUT", `${api}/doc/places/s-1`, {
    name: "The hut",
    cat: "stay",
    stayType: "hut",
    lat: 38.72,
    lng: -9.14,
    from: "2030-06-10",
    to: "2030-06-14",
    guests: [made.me.id],
  })),
  text: "",
});
await H.click("#startMore");
ok(
  "the first steps tick themselves off",
  await H.until(() => document.querySelectorAll("#starter .ok").length === 2),
  (await H.texts("#starter li")).join(" | "),
);
await H.clickText("#starter button", /Invite the others/);
ok("a first step leads to where it is done", await H.has("#invitePerson"));
await H.back();
ok("Back from a first step leads to the list again", await H.has("#starter"));
await H.click("#startMore");
ok(
  "looking at the people is not yet an invitation",
  (await H.count("#starter .ok")) === 2 && !/Invite/.test((await H.texts("#starter .ok")).join()),
);
await H.clickText("#starter button", /^Hide$/);
ok("whoever hides the first steps isn't told how it works", (await H.gone("#starter")) && !(await H.count("#hint")));

/* ---------- answers that get lost while a trip is made ---------- */
const siteTrips = async (name) => must(await host.call("GET", "/api/trips")).trips.filter((x) => x.name === name);
/** The server does it, but the first answer never arrives. */
const loseFirst = async (d, url, method = "POST") => {
  let n = 0;
  await d.ctx.route(url, async (r) => {
    if (r.request().method() === method && n++ === 0) {
      await r.fetch({ maxRedirects: 0 });
      await r.abort();
    } else await r.continue();
  });
};
/** To the last step, without a place or dates. */
const lastStep = async (d) => {
  await d.p.goto(`${BASE}/#new`);
  await d.p.reload();
  await d.clickText(".step .linkish", /Decide this later/);
  await d.has("input[type=date]");
  await d.p.goto(`${BASE}/#new/name`);
  await d.has("#newname");
};
const newTripUpTo = async (d, name) => {
  await lastStep(d);
  await d.p.fill("#newname", name);
  await d.p.fill("#newowner", "Nora");
  await d.click(".step .btn.big");
};
await loseFirst(H, "**/api/trips");
await newTripUpTo(H, "Lost answer");
await H.has(".pwrong");
await H.ctx.unroute("**/api/trips");
await H.p.reload();
await H.has("#newname");
await H.click(".step .btn.big"); // also after a reload: the same trip
ok(
  "the answer to making a trip got lost: trying again goes on with it",
  (await H.has(".pkcard")) && (await siteTrips("Lost answer")).length === 1,
  `${(await siteTrips("Lost answer")).length} trips · ${await errorText(H)}`,
);
ok(
  "after trying again to make the trip, the step's heading has the focus",
  await H.until(() => document.activeElement?.tagName === "H1"),
);
await loseFirst(H, "**/join/**");
await newTripUpTo(H, "Lost join");
await H.has(".pwrong");
ok(
  "the answer to joining got lost: it says that the trip is made, with a way home",
  (await H.says(".step", "The trip is made")) && (await H.texts(".step button")).includes("Your trips"),
  await H.text(".step"),
);
await H.clickText(".step button", /Try again/);
ok(
  "after a lost answer, trying to join again gets in",
  (await H.has(".pkcard")) && (await siteTrips("Lost join")).length === 1,
  await errorText(H),
);
await H.ctx.unroute("**/join/**");
let blocked = 0;
await H.ctx.route("**/join/**", (r) => (blocked++ ? r.continue() : r.abort()));
await newTripUpTo(H, "Join never arrived");
await H.has(".pwrong");
await H.clickText(".step button", /Try again/);
ok(
  "trying to join again also works when the request never arrived",
  (await H.has(".pkcard")) && (await siteTrips("Join never arrived")).length === 1,
  await errorText(H),
);
await H.ctx.unroute("**/join/**");
for (const name of ["Lost answer", "Lost join", "Join never arrived"])
  must(await (await freshHost()).call("DELETE", `/api/trips/${(await siteTrips(name))[0].id}`));

/* ---------- a trip made in Hebrew ---------- */
await H.p.goto(`${BASE}/#`);
await H.p.locator(".footlang select").selectOption("he");
await H.until(() => document.documentElement.dir === "rtl");
await H.p.goto(`${BASE}/#new`);
await H.p.reload();
await H.click(".step .linkish"); // (decide this later)
await H.has("input[type=date]");
await H.p.goto(`${BASE}/#new/name`);
await H.has("#newname");
await H.p.fill("#newname", "טיול לדוגמה");
await H.p.fill("#newowner", "Nora");
await H.click(".step .btn.big");
await H.has(".pkcard");
await H.p.goBack();
ok(
  "Back from “… is ready” goes to the trips, not into the used up steps",
  await until(async () => hash(H) === "#trips" && !(await H.count(".pkcard"))),
  H.p.url(),
);
const [inHebrew] = await siteTrips("טיול לדוגמה");
const itsLanguages = (await docsOf(H, inHebrew.id)).docs.filter((x) => x.col === "i18n").map((x) => x.id);
ok("a trip made on the page in Hebrew has Hebrew", itsLanguages.join() === "he", itsLanguages.join());
await H.p.goto(`${BASE}/${inHebrew.slug}/`);
await H.loaded(0);
ok(
  "and opens in it, from right to left",
  await H.until(() => document.documentElement.lang === "he" && document.documentElement.dir === "rtl"),
);
await H.p.goto(`${BASE}/#`); // (first: the page of a deleted trip goes home by itself, at the same moment)
must(await (await freshHost()).call("DELETE", `/api/trips/${inHebrew.id}`));
await H.p.locator(".footlang select").selectOption("en");
await H.until(() => document.documentElement.lang === "en");

/* ---------- copy ---------- */
await H.p.goto(`${BASE}/`);
ok("the host stays on the home screen, also with one trip", (await H.has(`.tcard${card(at.id)}`)) && hash(H) === "");
const more = async (id) => {
  await H.click(`${card(id)} .tmore`);
  await H.has(".pdialog .tmenu");
};
await more(at.id);
await H.clickText(".tmenu button", /Copy as a new trip/);
await H.has(".choices");
await H.clickText(".step .btn.big", /Copy the trip/);
ok("a copy is made up to its passkey", await H.has(".pkcard", 40_000), await errorText(H));
await H.clickText(".pkcard button", /Create my passkey/);
ok("a copy is filled once it has its passkey", await H.says("h1", "Everything is in", 40_000), await errorText(H));
await H.clickText(".btn.big", /Open the trip/);
await H.has("#sheet");
const copyAt = (await call(H, "GET", `/api/at/${path(H).split("/")[1]}`)).body;
const copy = await docsOf(H, copyAt.id);
const copied = copy.docs.filter((x) => x.col === "places");
ok(
  "the copy has the places and settings, not the stay, notes or ticks",
  copied.length === 3 &&
    copied.every((x) => !x.data.notes && !x.data.done) &&
    copy.docs.find((x) => x.id === "config").data.preset === "nature" &&
    copy.docs.find((x) => x.id === "config").data.title === "Vila Exemplo 2030 again" &&
    !copy.docs.find((x) => x.id === "config").data.start,
  JSON.stringify(copied.map((x) => x.data)).slice(0, 300),
);

/* ---------- a copy that stops half-way ---------- */
const importStep = (r, step) => (r.request().postData() || "").includes(`"step":"${step}"`);
let stopped = 0;
let bar = 0; // how high the bar with the progress is, on the way
await H.ctx.route("**/api/import", async (r) => {
  if (!importStep(r, "finish")) return r.continue();
  bar ||= await H.p.evaluate(() => document.querySelector("progress")?.getBoundingClientRect().height || 0);
  stopped++;
  await r.abort();
});
await H.p.goto(`${BASE}/#copy/${at.id}`);
await H.p.reload();
await H.has(".choices");
await H.p.locator(".step .form input:not([type])").first().fill("Half a copy");
await H.clickText(".step .btn.big", /Copy the trip/);
await H.has(".pkcard", 40_000);
await H.clickText(".pkcard button", /Create my passkey/);
await until(() => stopped, 60_000);
ok("a bar shows how far the copy is", bar > 0, String(bar));
H.p.once("dialog", (x) => x.accept().catch(() => {}));
await H.p.goto("about:blank");
await H.ctx.unroute("**/api/import"); // the phone closes the page
const half = (await siteTrips("Half a copy"))[0];
await H.p.goto(`${BASE}/${half.slug}/`);
ok(
  "a copy that stopped says so on its page, in place of the first steps",
  (await H.has("#unfinished")) && !(await H.count("#starter")) && (await H.says("#unfinished", "isn’t complete")),
  await H.text("#unfinished"),
);
await H.p.evaluate(() => {
  const f = document.createElement("i");
  f.id = "still";
  document.body.append(f);
});
must({ ...(await call(H, "PATCH", `${api}/doc/places/p-1`, { about: "Changed since" })), text: "" }); // so this is not the same copy any more
await H.clickText("#unfinished button", /Finish the copy/);
if (await H.has(".pdialog", 1500)) await H.clickText(".pdialog button", /Check my passkey/);
ok(
  "a copy that stopped is finished with one press, also when the other trip has changed since",
  (await H.gone("#unfinished", 60_000)) &&
    (await H.until(() => document.querySelectorAll("#scroll .card").length === 3)),
  await errorText(H),
);
ok(
  "the finished copy has what is in the other trip now, and takes edits",
  (await docsOf(H, half.id)).docs.find((x) => x.id === "p-1")?.data.about === "Changed since" &&
    (await call(H, "PUT", `/t/${half.id}/api/doc/places/new-1`, { name: "New", cat: "trail" })).status === 200 &&
    (await H.count("#still")) === 1,
);
must(await (await freshHost()).call("DELETE", `/api/trips/${half.id}`));
await forgetKeys(H);

// a file that stopped, whose owner no longer has it
const E = await emptyTrip({ name: "Half a file", owner: "Olga" });
const send = (step, more) => E.api(E.owner, "POST", "import", { key: "b".repeat(64), step, ...more });
const O = await open(E, "owner", { cards: 0 });
await O.has("#scroll .empty");
must(await send("begin", { last: 0, bytes: 0 }));
must(
  await send("docs", {
    docs: [
      {
        col: "places",
        id: "half",
        version: 1,
        updated_at: 1,
        data: { name: "Half", cat: "food", lat: 38.7, lng: -9.1 },
      },
    ],
  }),
);
ok("while a file is being brought in, an open phone says so", await O.has("#unfinished"));
await O.click("#addBtn");
await O.has("#f-name");
await O.p.fill("#f-name", "Mine");
await O.click("#f button[type=submit]");
ok(
  "while a file is brought in, an edit is refused with the reason, and stays in its form",
  (await O.says("#toast", "still being brought")) &&
    !(await O.count("#notSaved")) &&
    (await O.p.inputValue("#f-name")) === "Mine",
  await O.text("#toast"),
);
await O.toList();
await O.clickText("#unfinished button", /Choose the file/);
ok("it leads to where the file is chosen", (await O.has("#tripfile")) && (await O.has("#unfinished")));
await O.clickText("#unfinished button", /empty trip/);
ok(
  "or the owner starts with an empty trip, which takes edits",
  (await O.gone("#unfinished")) &&
    !(await O.api("GET", "docs")).body.docs.some((x) => x.col === "places" && !x.deleted) &&
    (await O.api("PUT", "doc/places/mine", { name: "Mine", cat: "food" })).status === 200,
  await errorText(O),
);
await O.ctx.close();
must(await (await freshHost()).call("DELETE", `/api/trips/${E.id}`));

/* ---------- archive, delete, bring back ---------- */
await H.p.goto(`${BASE}/`);
await H.has(card(copyAt.id));
await more(copyAt.id);
await H.clickText(".tmenu button", /^Archive/);
ok(
  "an archived trip moves to its own list",
  (await H.has(`.tfold ${card(copyAt.id)}`)) && (await docsOf(H, copyAt.id)).status === "archived",
);
await H.p.evaluate(() => {
  for (const x of document.querySelectorAll(".tfold")) /** @type {any} */ (x).open = true;
});
await more(copyAt.id);
await H.clickText(".tmenu button", /active again/);
ok("an archived trip moves back to the others", await H.has(`.coming ${card(copyAt.id)}`));
await more(copyAt.id);
await H.clickText(".tmenu button", /^Delete/);
await H.has("#delname");
ok(
  "before deleting it says what happens to changes that were not sent",
  /not sent yet wait on those phones/.test(await H.text(".deltrip")),
  await H.text(".deltrip"),
);
ok(
  "deleting offers an export and wants the name typed",
  /Export it first/.test(await H.text(".pdialog")) && (await H.p.locator(".pdialog .btn.danger").isDisabled()),
);
await H.p.fill("#delname", "vila exemplo 2030 again");
await H.click(".pdialog .btn.danger");
ok(
  "a deleted trip waits in the trash",
  (await H.has(`#trash ${card(copyAt.id)}`)) && /30 days/.test(await H.text("#trash")),
  await errorText(H),
);
ok("a deleted trip answers 410", (await call(H, "GET", `/t/${copyAt.id}/api/docs`)).status === 410);
await H.p.evaluate(() => {
  /** @type {any} */ (document.querySelector("#trash")).open = true;
});
await H.clickText("#trash button", /Bring back/);
ok(
  "bringing it back brings everything back",
  (await H.has(`.coming ${card(copyAt.id)}`)) &&
    (await docsOf(H, copyAt.id)).docs.filter((x) => x.col === "places").length === 3,
);
// Too late: the 30 days are over (the server's answer then).
await more(copyAt.id);
await H.clickText(".tmenu button", /^Delete/);
await H.p.fill("#delname", "Vila Exemplo 2030 again");
await H.click(".pdialog .btn.danger");
await H.has(`#trash ${card(copyAt.id)}`);
await H.ctx.route(`**/api/trips/${copyAt.id}`, (r) => r.fulfill({ status: 410, json: { error: "trip_deleted" } }));
await H.p.evaluate(() => {
  /** @type {any} */ (document.querySelector("#trash")).open = true;
});
await H.clickText("#trash button", /Bring back/);
ok("a trip that is being erased says that it is too late", await H.says(".toast", "too late"), await H.text(".toast"));
await H.ctx.unroute(`**/api/trips/${copyAt.id}`);

/* ---------- the owner who can't get in, the host's security ---------- */
await more(one.id);
await H.clickText(".tmenu button", /^Let the owner back in/);
ok(
  "what the menu leads to is read out: the focus is in the new question",
  await H.until(() => document.activeElement?.textContent === "Cancel" && !!document.activeElement.closest(".rollbox")),
);
await H.clickText(".pdialog button", /Make the invitation/);
ok(
  "the host makes an invitation for an owner who lost their passkey",
  await H.has(".pdialog .linkbox .qr"),
  await errorText(H),
);
await H.p.goto(`${BASE}/#host/access`);
ok("the host's passkeys are there", await H.has(".people .devs li"));

const invented = (id) => ({ id, label: `Phone ${id}`, created_at: 1, last_used: null });
await H.ctx.route("**/api/host/passkeys", (r) => r.fulfill({ json: { passkeys: [invented("a"), invented("b")] } }));
await H.p.reload();
await H.click("#passkey-a");
ok(
  "before the host's passkey is removed it says that the other devices are signed out",
  await H.says(".people .rollbox", "Your other devices are signed out as admin."),
);
await H.ctx.route("**/api/host/sessions", (r) =>
  r.fulfill({ json: { sessions: [signedIn("a", true), ...(away ? [] : [signedIn("b", false)])] } }),
);
away = false;
await H.p.reload();
await H.has("#hostDevices button");
await H.ctx.route("**/api/host/passkeys/a", (r) => {
  away = true; // (the server signs the other devices out)
  return r.fulfill({ json: { ok: true } });
});
await H.click("#passkey-a");
await H.clickText(".people .rollbox button", /^Remove it$/);
ok(
  "and then they are gone from the list of devices",
  (await until(() => away)) && (await H.gone("#hostDevices button")),
);
await H.ctx.unroute("**/api/host/passkeys/a");
await H.ctx.unroute("**/api/host/sessions");
await H.ctx.unroute("**/api/host/passkeys");

// The admin signs in where a code is asked for.
await freshHost();
await H.p.reload();
await H.click("#addPasskey");
await H.clickText(".people .rollbox button", /Create the passkey/);
await H.until(() => document.querySelectorAll('[id^="passkey-"]').length === 2);
const [hostKey] = await H.keys();
const K = await keyDevice("the host's laptop", { model: "Desktop Chrome" });
await K.bring(hostKey);
await K.p.goto(`${BASE}/#join`);
await K.clickText(".getin button", /Sign in with my passkey/);
ok("signed in with the passkey at “Enter a code”, the trips are shown", await K.has(`${card(one.id)}`));
// (this device is in none of the trips: only the admin is signed in on it)
await K.p.goto(`${BASE}/${one.slug}/`);
ok("at the address of a trip they aren't in, the admin can open it", await K.has("#openAsHost"));
await K.click("#openAsHost");
ok("and it opens", (await K.has("#scroll .card[data-id]")) && K.p.url().includes(`/${one.slug}/`), K.p.url());
await K.ctx.close();

/* ---------- the owner: export, import key, import ---------- */
const A = await keyDevice("anna", { model: "Desktop Chrome", acceptDownloads: true });
A.trip = one;
await signInAs(A, "anna");
await A.loaded();
await A.p.goto(`${BASE}/${one.slug}/#settings`);
ok("the address with #settings opens the settings", (await A.has("#at-export")) && hash(A) === "");
await A.click("#at-export");
await A.has("#exportAll");
const zip = await download(A, () => A.click("#exportAll"));
const archive = await openArchive(new Blob([readFileSync(zip.file)]));
ok(
  "the whole trip comes as one file",
  zip.name.endsWith(".zip") &&
    archive.docs.filter((x) => x.col === "places").length === 124 &&
    archive.media.length === 80 &&
    !archive.skipped.length,
  zip.name,
);
const geo = await download(A, () => A.click("#exportGeo"));
const features = JSON.parse(readFileSync(geo.file, "utf8")).features;
ok(
  "places as GeoJSON: without stays unless asked",
  features.length === 122 &&
    features[0].geometry.type === "Point" &&
    Math.abs(features[0].geometry.coordinates[1] - 38.7) < 0.2,
);
const kml = await download(A, () => A.click("#exportKml"));
const xml = readFileSync(kml.file, "utf8");
ok(
  "places as KML, well formed",
  (xml.match(/<Placemark>/g) || []).length === 122 &&
    (await A.p.evaluate(
      (x) => !new DOMParser().parseFromString(x, "application/xml").querySelector("parsererror"),
      xml,
    )),
);
await checkedAgo(one, 6 * 60_000);
await A.click("#exportAll");
ok("after five minutes an export asks for the passkey", await A.says(".pdialog", "Is it you?"));
await A.clickText(".pdialog button", /Cancel/);

await H.p.goto(`${BASE}/#import`);
await H.has("#tripfile");
await H.p.setInputFiles("#tripfile", {
  name: "holiday.zip",
  mimeType: "application/zip",
  buffer: Buffer.from("not a zip"),
});
ok(
  "a wrong file is refused before anything is made",
  await H.says(".step .pwrong", "can’t be used"),
  await errorText(H),
);
await H.p.setInputFiles("#tripfile", zip.file);
ok(
  "a good one says what is in it",
  (await H.says(".inside", "124 places")) &&
    (await H.says(".inside", "40 photos")) &&
    (await H.says(".inside", "3 people")),
  await H.text(".inside"),
);
await H.p.locator(".step .form input").fill("Brought in");
await H.click(".step .btn.big");
await H.has(".pkcard", 40_000);
let tries = 0;
await H.ctx.route("**/api/passkeys", async (r) => {
  if (r.request().method() !== "POST") return r.continue();
  if (tries++) await r.fetch();
  await r.abort();
}); // the first never arrives; of the second only the answer gets lost
await H.clickText(".pkcard button", /Create my passkey/);
await H.until(() => !!document.querySelector(".step [role=alert]"));
ok(
  "the new passkey didn't reach the server: the step stays, nothing is filled in yet",
  (await H.has(".pkcard .pwrong")) && !(await H.says("h1", "Filling", 1000)),
  await H.text(".step"),
);
await H.clickText(".pkcard button", /Create my passkey/);
ok(
  "the file arrives whole in a new trip, also when only the passkey's answer got lost",
  await H.says("h1", "Everything is in", 90_000),
  await errorText(H),
);
await H.ctx.unroute("**/api/passkeys");
await H.clickText(".btn.big", /Open the trip/);
await H.loaded();
const inAt = (await call(H, "GET", `/api/at/${path(H).split("/")[1]}`)).body;
const brought = await docsOf(H, inAt.id);
ok(
  "the trip from the file has its new name, its owner and its people",
  brought.docs.find((x) => x.id === "config").data.title === "Brought in" &&
    brought.me.id === "anna" &&
    brought.me.role === "owner" &&
    brought.roster.length === 3,
  JSON.stringify([brought.me, brought.roster]),
);
await H.p.goto(`${BASE}/${path(H).split("/")[1]}/#settings`);
ok(
  "the settings of the trip from the file open",
  await H.has("#at-import"),
  `${H.p.url()} ${(await H.p.evaluate(() => document.body.innerText)).slice(0, 300)}`,
);
await H.click("#at-import");
await H.has("#tripfile");
await H.p.setInputFiles("#tripfile", zip.file);
await H.click("#importGo");
ok(
  "the same file again: nothing is sent, and it says when it came",
  (await H.says("#imported", "already here")) && /Nothing was sent now/.test(await H.text("#imported")),
  await errorText(H),
);
await H.click("#back");
await H.click("#at-import");
await H.p.evaluate(() => {
  /** @type {any} */ (document.querySelector("#importKey")).open = true;
});
await H.click("#importToken");
ok(
  "no import key for a trip that has places",
  await H.says("#importKey .pwrong", "has places already"),
  await errorText(H),
);

// a new, empty trip: the key works, once
await lastStep(H);
await forgetKeys(H);
ok(
  "the next new trip starts empty",
  (await H.p.inputValue("#newname")) === "" && (await H.says(".preview", "No dates yet")),
  await H.text(".preview"),
);
await H.p.fill("#newname", "Empty one");
await H.p.fill("#newowner", "Nora");
await H.click(".btn.big");
await H.has(".pkcard");
await H.clickText(".pkcard button", /Create my passkey/);
ok(
  "a trip can be made without a place or dates",
  await H.has("#starter"),
  `${H.p.url()} ${(await H.p.evaluate(() => document.body.innerText)).slice(0, 500)}`,
);
await H.live();
ok(
  "its first step is to choose where it goes",
  /Choose where you’re going/.test((await H.texts("#starter li"))[0]) && !(await H.count("#starter .ok")),
  (await H.texts("#starter li")).join(" | "),
);
// typed in the settings and not chosen: the map still shows the whole world, and it says so
await H.p.goto(`${BASE}/${path(H).split("/")[1]}/#settings`);
await H.click("#at-trip");
await H.p.fill("#tripSettings .destq", "Vila Exemplo");
await H.click("#tripSave");
ok("a place that was only typed: it says that the map has no area", await H.says("#mapStays", "whole world"));
await H.clickText("#mapStays button", /Choose where/);
await H.has("#areaForm .destq");
ok("the place is there to search for", (await H.p.inputValue(".destq")) === "Vila Exemplo");
await H.p.fill(".destq", "Vila Exempl");
await H.clickText(".destgo", /Search for “Vila Exempl”/);
await H.clickText(".destlist button", /Vila Exemplo/);
ok(
  "the first place is saved at once, and the map goes there",
  (await H.has(".areafig")) &&
    !(await H.count("#areaSave")) &&
    (await H.until(() => Math.abs(/** @type {any} */ (window).__map?.getCenter().lat - 38.71) < 0.5)),
  JSON.stringify(await H.p.evaluate(() => /** @type {any} */ (window).__map?.getCenter())),
);
await H.toList();
ok(
  "the place is in the part of the map that the drawer leaves free, not under its edge",
  await H.until(() => {
    const spot = /** @type {any} */ (window).__map.latLngToContainerPoint([38.71, -9.14]);
    const end = document.querySelector("#grab")?.getBoundingClientRect().top || 0;
    return Math.abs(spot.y - end / 2) < end / 5;
  }),
);
await H.click("#startMore");
ok(
  "the first step is ticked, and stays in the list",
  await H.until(() => /Choose where/.test(document.querySelector("#starter .ok")?.textContent || "")),
  (await H.texts("#starter li")).join(" | "),
);
// Name and dates: another place, with the map
await H.click("#adminBtn");
await H.click("#at-trip");
await H.p.fill("#tripSettings .destq", "Vila");
await H.p.keyboard.press("Enter");
await H.clickText("#tripSettings .destlist button", /Vila Exemplo/);
ok("a place that is chosen in Name and dates offers to move the map", await H.has("#moveMap input:checked"));
await H.click("#tripSave");
ok("and the bar with Save goes when it is saved", (await H.gone("#tripSave")) && !(await H.count("#mapStays")));
await H.click("#back");
await H.click("#at-langs");
await H.has('#langsReady [data-lang="sk"]');
await H.p.focus('#langsReady [data-lang="sk"]');
await H.p.keyboard.press("Enter");
ok(
  "one press adds a ready-made language, which moves to those of the trip and keeps the focus",
  (await H.until(() => document.activeElement?.id === "lang-sk")) &&
    (await H.says("#langsHere", "Slovenčina")) &&
    !(await H.count('#langsReady [data-lang="sk"]')),
  await H.text(".langs"),
);
await H.click("#back");
await H.toList();
const emptyAt = (await call(H, "GET", `/api/at/${path(H).split("/")[1]}`)).body;
await H.p.goto(`${BASE}/${path(H).split("/")[1]}/#settings`);
ok(
  "“Archive or delete” is in the settings, and it is asked once before it archives",
  (await H.has(".rows #at-danger")) &&
    (await H.click("#at-danger"), await H.click("#archiveBtn"), await H.says(".admin .rollbox", "nobody can change")),
);
await H.clickText(".admin .rollbox button", /Cancel/);
await H.click("#back");
ok(
  "the settings of an empty trip open",
  await H.has("#at-import"),
  `${H.p.url()} ${(await H.p.evaluate(() => JSON.stringify([history.length, history.state]) + document.body.innerText)).slice(0, 400)}`,
);
await H.click("#at-import");
await H.has("#importKey");
await H.p.evaluate(() => {
  /** @type {any} */ (document.querySelector("#importKey")).open = true;
});
await H.click("#importToken");
ok("an owner makes an import key in the app", await H.has("#importKey .linkbox code"), await errorText(H));
const key = (await H.texts("#importKey .linkbox code")).find((x) => x.startsWith(`${emptyAt.id}~`));
const byKey = (p) =>
  fetch(`${BASE}/t/${emptyAt.id}/api/${p}`, {
    method: p === "import" ? "POST" : "GET",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    ...(p === "import" ? { body: JSON.stringify({ key: archive.key, step: "nonsense" }) } : {}),
  }).then((r) => r.status);
ok(
  "the import key opens the import of this trip and nothing else",
  (await byKey("import")) === 400 && [401, 403].includes(await byKey("docs")),
  `${await byKey("import")} ${await byKey("docs")}`,
);
ok(
  "the key isn't printed anywhere but in its box",
  (await H.p.evaluate((k) => document.body.innerText.split(k).length - 1, key)) === 1,
);

await H.click("#back");
await H.click("#at-trip");
await H.has("#tripSettings");
ok("a settings screen takes the focus to its title", await H.until(() => document.activeElement?.id === "adminTitle"));
await H.click("#back");
ok(
  "Back returns the focus from a settings screen to its row",
  await H.until(() => document.activeElement?.id === "at-trip"),
);

/* ---------- a trip deleted while it is open; the keyboard ---------- */
must(await (await freshHost()).call("DELETE", `/api/trips/${emptyAt.id}`));
ok(
  "a trip that is deleted closes on the open phone, with a way home",
  await H.has('.signedout a[href="/#trips"]', 30_000),
);
ok(
  "it says which one, and who does that",
  /^“.+” is deleted$/.test((await H.text(".signedout h1")) || "") &&
    (await H.says(".signedout", "The site’s admin removed it")),
  await H.text(".signedout"),
);
await H.p.goto(`${BASE}/`);
await H.has(".tcard .tmore");
ok(
  "it is gone from this phone's trips",
  (await H.has(`#trash ${card(emptyAt.id)}`)) && (await H.gone(`:is(.tcard, .coming .tline)${card(emptyAt.id)}`)),
);
await H.p.focus(".tcard .tmore");
await H.p.keyboard.press("Enter");
await H.has(".pdialog .tmenu");
ok(
  "the menu opens with the keyboard and takes the focus",
  await H.until(() => !!document.activeElement?.closest(".pdialog")),
);
await H.p.keyboard.press("Escape");
ok(
  "Escape closes the menu, and the focus goes back",
  (await H.gone(".pdialog")) && (await H.until(() => document.activeElement?.className === "tmore")),
);
/* ---------- a copy of every trip ---------- */
await H.p.goto(`${BASE}/#host/trips`);
await H.has("#saveAllBtn");
const copies = [];
H.p.on("download", (one) => copies.push(one.suggestedFilename()));
const there = await H.count(".tlines li");
await H.click("#saveAllBtn");
await H.clickText("#saveAll .rollbox button", /Save them/);
ok(
  "the admin saves all trips at once",
  await H.until(() => /\d trips? saved/.test(document.querySelector("#saveAll").textContent), null, 120_000),
  await H.text("#saveAll"),
);
ok(
  "a file for each",
  await until(async () => {
    const n = Number((await H.text("#saveAll")).match(/(\d+) trips? saved/)?.[1]); // (the list shows the first 50)
    return n >= there && copies.length === n && copies.every((name) => /\.zip$/.test(name));
  }),
  copies.join(),
);
ok("and when it was is remembered", await H.says("#saveAll", "Last saved on this device"));
/* ---------- the host signs out ---------- */
// What they only looked at goes from this device: its copy, and what it noted.
const visits = () =>
  H.p.evaluate(async () => {
    const cards = Object.keys(localStorage).filter((key) => /^tm\..+\.card$/.test(key));
    const ids = cards.filter((key) => JSON.parse(localStorage[key]).visiting).map((key) => key.split(".")[1]);
    return ids.concat((await indexedDB.databases()).map((db) => db.name || ""));
  });
const visited = (await visits()).filter((name) => !name.startsWith("tm-"));
await H.p.goto(`${BASE}/#host/access`);
// (The tests after this one share this host's session: it goes from this device, not from the server.)
await H.ctx.route(`${BASE}/api/host`, async (r) => {
  if (r.request().method() !== "DELETE") return r.fallback();
  await H.ctx.clearCookies();
  await r.fulfill({ contentType: "application/json", body: '{"ok":true}' });
});
await H.clickText(".btn", /Sign out as admin/);
ok(
  "signing out as admin takes the trips they only looked at off this device",
  visited.length > 0 &&
    (await until(async () => {
      const left = await visits();
      return visited.every((id) => !left.includes(id) && !left.includes(`tm-${id}`));
    })),
  JSON.stringify([visited, await visits()]),
);
await done();
