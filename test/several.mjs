// Someone in many trips: which of them opens by itself, what is a card, a line or folded away, what works without a
// connection, and that nothing is a dead end: signing out of one, being removed from it, an invitation opened again.
//   test/local.sh several
import { BASE, addPerson, device, done, emptyTrip, freshHost, must, ok, sleep, until } from "./helpers.mjs";

/** The date so many days from now, as this computer's calendar has it. */
const day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-");
};
const trip = async (name, from, to) => {
  const t = await emptyTrip({
    name,
    owner: "Olga",
    config: { city: name, ...(from === undefined ? {} : { start: day(from), end: day(to) }) },
  });
  must(await t.api(t.owner, "PUT", "doc/places/spot", { name: "A spot", cat: "sight", lat: 38.71, lng: -9.14 }));
  return Object.assign(t, { name, mia: await addPerson(t, "Mia", "member") });
};
const cookies = (...phones) =>
  phones.flatMap((p) =>
    [...p.jar].map(([name, value]) => ({
      name,
      value,
      url: BASE.replace("http:", "https:"),
      secure: true,
      httpOnly: true,
      sameSite: /** @type {const} */ ("Lax"),
    })),
  );
const path = (d) => new URL(d.p.url()).pathname;
const names = (d, sel) => d.texts(`${sel} b bdi`);
const list = async (d) => {
  await d.p.goto(`${BASE}/i18n-keys.json`); // (else only the part after "#" changes)
  await d.p.goto(`${BASE}/#trips`);
  await d.has(".tcard:not(.ghost), .tline");
};

const now = await trip("Alfama", -1, 3);
const soon = await trip("Belem", 10, 12);
const later = await trip("Cascais", 40, 45);
const someday = await trip("Dafundo");
const over = await trip("Estoril", -9, -1);

/* ---------- which one opens ---------- */
const M = await device({ who: "Mia", worker: true });
await M.ctx.addCookies(cookies(...[now, soon, later, someday, over].map((t) => t.mia)));
await M.p.goto(`${BASE}/`);
ok("of five trips the only one under way opens by itself", await until(() => path(M) === `/${now.slug}/`), M.p.url());
await M.live();
ok(
  "the trip's app may show the whole site",
  await M.p.evaluate(async () => {
    const link = /** @type {HTMLLinkElement} */ (document.querySelector('link[rel="manifest"]'));
    const manifest = await (await fetch(link.href, { credentials: "include" })).json();
    return manifest.scope === "/" && manifest.start_url === location.pathname && manifest.id !== "/";
  }),
);
await list(M);
ok("“/#trips” is the list all the same", path(M) === "/" && (await M.says("h1", "Your trips")));
await M.p.goto(`${BASE}/`);
ok("and next time it opens without asking first", (await M.has("#sheet")) && path(M) === `/${now.slug}/`);

/* ---------- the list ---------- */
await list(M);
ok("a picture for the trip under way only", (await names(M, ".tcard")).join() === "Alfama");
ok(
  "then what is coming up, the next one first and the one without dates last",
  (await names(M, ".coming .tline")).join() === "Belem,Cascais,Dafundo",
  (await names(M, ".coming .tline")).join(),
);
ok("with the days until then", (await M.texts(".coming .tend")).join() === "In 10 days,In 40 days");
ok(
  "and what is over, folded away",
  (await M.says("#past summary", "Past trips 1")) && !(await M.p.isVisible("#past .tline")),
);
const home = await M.p.evaluate(async () => {
  const link = /** @type {HTMLLinkElement} */ (document.querySelector('link[rel="manifest"]'));
  const answer = await fetch(link.href);
  return { type: answer.headers.get("content-type"), ...(await answer.json()) };
});
ok(
  "the home page can be installed as an app of its own",
  home.name === "Tripopotamus" && home.scope === "/" && home.start_url === "/" && /manifest\+json/.test(home.type),
  JSON.stringify(home).slice(0, 200),
);
must(await (await freshHost()).call("PATCH", `/api/trips/${later.id}`, { status: "archived" }));
await M.p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
ok("back on the page, the list is up to date", await M.says("#past summary", "Past trips 2"));
await M.click("#past summary");
ok(
  "an archived trip is among the past ones, and says so",
  (await M.says(`#past [data-trip="${later.id}"] .tend`, "Archived")) &&
    !(await M.count(`#past [data-trip="${over.id}"] .tend`)),
);
ok(
  "the page is no wider than the phone",
  await M.p.evaluate(() => {
    const page = document.querySelector(".homepage");
    return page.scrollWidth <= page.clientWidth;
  }),
);

/* ---------- someone who can't make trips ---------- */
await M.p.goto(`${BASE}/#new`);
ok(
  "for a guest “New trip” says whom to ask, and offers no passkey",
  (await M.says(".step", "Ask whoever runs this site")) && !(await M.count(".step .btn")),
  await M.text(".step"),
);

/* ---------- no connection ---------- */
await list(M);
await M.until(() => !!navigator.serviceWorker.controller, undefined, 60_000);
await M.ctx.setOffline(true);
await list(M).catch(() => {});
await M.p.goto(`${BASE}/#trips`);
await M.p.reload();
ok("without a connection it says no more than that", await M.says(".offnote", "No connection. Try again"));
ok("the trip that was opened here is as always", (await M.has(".tcard")) && !(await M.count(".tcard.away")));
ok(
  "one that was never opened here needs a connection",
  (await M.says(`.away[data-trip="${soon.id}"] small`, "Needs a connection")) &&
    (await M.count(".coming .tline.away")) === 2,
);
await M.ctx.setOffline(false);
await M.gone(".offnote");

/* ---------- the language and the first hint are the person's ---------- */
for (const t of [now, soon])
  must(await t.api(t.owner, "POST", "admin/strings", { lang: "sk", name: "Slovenčina", strings: {} }));
await M.p.goto(`${BASE}/${now.slug}/`);
await M.click("#rights .btn"); // (Mia may not add places: that is said first, then how it works)
await M.click("#hintx");
await M.gone("#hint");
ok(
  "a trip that nobody chose a language for leaves the device's alone",
  (await M.p.evaluate(() => localStorage.getItem("pt.chosenLang"))) === null,
);
await list(M);
await M.p.locator(".footlang select").selectOption("sk");
await M.until(() => document.documentElement.lang === "sk");
const speaks = async (t, lang) => {
  await M.p.goto(`${BASE}/${t.slug}/`);
  await M.live();
  await M.until((l) => document.documentElement.lang === l, lang);
  await sleep(500);
  return (await M.p.evaluate(() => document.documentElement.lang)) === lang;
};
ok("the language chosen on the home page is that of a trip that has it", await speaks(soon, "sk"));
ok("“How it works” isn't told again in another trip", !(await M.count("#hint")));
ok("also of one that was open in English before", await speaks(now, "sk"));
ok("and of one that has only English", await speaks(someday, "sk"));
await speaks(now, "sk");
await M.click("#menuPeople");
await M.click('#sheet .langsel button[lang="en"]');
ok("a choice in one trip counts in the others", await speaks(soon, "en"));

/* ---------- an invitation, opened again ---------- */
const two = await trip("Foz with everybody from the office and their families", 0, 1);
const group = must(await two.api(two.owner, "POST", "invites", { role: "member" })).join;
await M.ctx.addCookies(cookies(two.mia));
await M.p.goto(group);
ok("the group link leads who is in the trip straight to it", await until(() => path(M) === `/${two.slug}/`), M.p.url());
ok(
  "and uses nothing up",
  must(await two.api(two.owner, "GET", "invites")).every((i) => !i.uses),
);
await M.live();

/* ---------- two under way ---------- */
await M.p.goto(`${BASE}/`);
ok(
  "with two under way: the list, and both with their picture",
  (await M.until(() => document.querySelectorAll(".tcard:not(.ghost)").length === 2)) && path(M) === "/",
);
const wide = await device({ who: "Mia's laptop", model: "Desktop Chrome" });
await wide.ctx.addCookies(cookies(...[now, soon, two].map((t) => t.mia)));
await wide.p.goto(`${BASE}/`);
await wide.until(() => document.querySelectorAll(".tcard:not(.ghost)").length === 2);
const boxes = await wide.p
  .locator(".tcard")
  .evaluateAll((all) => all.map((x) => x.getBoundingClientRect()).map(({ top, width }) => ({ top, width })));
ok(
  "on a computer they are two equal halves",
  boxes[0].top === boxes[1].top && Math.abs(boxes[0].width - boxes[1].width) < 1,
  JSON.stringify(boxes),
);
await wide.ctx.close();

/* ---------- no dead ends ---------- */
const open = async (t) => {
  await M.p.goto(`${BASE}/${t.slug}/`);
  await M.live();
};
await open(two);
await M.click("#menuBtn");
await M.click("#menuPeople");
await M.clickText(".people button", /^Sign out…/);
await M.clickText(".people .rollbox button", /^Sign out$/);
ok(
  "who signs out of one trip comes to the others, and reads what happened",
  (await M.says(".toast", "Signed out of “Foz with")) && path(M) === "/" && new URL(M.p.url()).hash === "#trips",
  M.p.url(),
);
ok(
  "the message lies inside the screen, at its lower edge",
  await M.p.evaluate(() => {
    const { left, right, bottom } = document.querySelector(".toast").getBoundingClientRect();
    return left >= 0 && right <= innerWidth && bottom <= innerHeight && bottom > innerHeight - 40;
  }),
);
ok("which doesn't show that one any more", (await names(M, ".tcard")).join() === "Alfama");
await M.p.reload();
await M.has(".tcard");
ok("it is said once", !(await M.count(".toast")));
await open(now);
must(await now.api(now.owner, "DELETE", `people/${now.mia.id}`));
ok(
  "who is removed reads from which trip",
  await M.says(".getin h1", "You’re no longer in “Alfama”"),
  await M.text(".getin"),
);
ok(
  "the main button leads to the other trips, and the ways back in are folded",
  (await M.says('.getin > a.btn.primary[href="/#trips"]', "Your trips")) && !(await M.p.isVisible("#incode")),
);
await M.click(".getin > a.btn.primary");
ok("where the next one is on top now", (await M.has(".tcard")) && (await names(M, ".tcard")).join() === "Belem");
await done();
