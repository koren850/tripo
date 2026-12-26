// A trip's page is /<name>/: the same page for everyone who isn't signed in, whether or not the trip exists; a new name
// loses nothing on the phones; the installed app stays one app.   test/local.sh address
import {
  BASE,
  device,
  done,
  invite,
  must,
  ok,
  open,
  press,
  sampleTrip,
  savedPhotos,
  sleep,
  until,
} from "./helpers.mjs";

const t = await sampleTrip();
const old = t.slug;
const slug = `lisbon-${Date.now().toString(36)}`;
const path = (d) => new URL(d.p.url()).pathname;

// Someone without a sign-in: a real trip's address and an invented one look and answer the same.
const S = await device();
const looks = [];
for (const name of [old, "no-such-trip-here"]) {
  const asked = [];
  const note = (r) => {
    const u = new URL(r.url());
    if (/^\/(api|t)\//.test(u.pathname))
      r.text()
        .then((x) => asked.push(`${u.pathname.replace(name, "…")} ${r.status()} ${x}`))
        .catch(() => {});
  };
  S.p.on("response", note);
  const r = await S.p.goto(`${BASE}/${name}/`);
  await S.p.waitForLoadState("networkidle");
  await sleep(500);
  looks.push({
    status: r.status(),
    text: (await S.p.evaluate(() => document.body.innerText)).replaceAll(name, "…"),
    title: await S.p.title(),
    asked: asked.sort().join("\n"),
  });
  S.p.off("response", note);
}
ok(
  "a stranger can't tell a trip's address from an invented one",
  JSON.stringify(looks[0]) === JSON.stringify(looks[1]),
  looks[0].status === looks[1].status ? "" : JSON.stringify(looks),
);
ok(
  "the page says how to get in",
  (await S.has(".getin")) || /invitation/i.test(looks[0].text),
  looks[0].text.slice(0, 150),
);
ok(
  "it doesn't claim that there is a trip, and leads home",
  /doesn’t open anything here/.test(looks[0].text) && (await S.count('.getin a[href="/"]')) === 1,
);

// The Worker's own pages: the app's fonts, no program needed, and room on the smallest phone with the largest letters
const plain = await S.p
  .context()
  .browser()
  .newContext({ javaScriptEnabled: false, viewport: { width: 320, height: 640 } });
const groupLink = must(await t.api(t.owner, "POST", "invites", { role: "viewer" })).join;
const invited = await plain.newPage();
for (const [what, address] of [
  ["an invitation", groupLink],
  ["a link that doesn't work", `${BASE}/join/nosuchtrip~${"x".repeat(32)}`],
  ["/setup", `${BASE}/setup`],
]) {
  await invited.goto(address, { waitUntil: "networkidle" });
  const fonts = await invited.evaluate(() =>
    [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replaceAll('"', "")),
  );
  ok(`${what}: has the app's fonts`, fonts.includes("Bricolage Grotesque") && fonts.includes("Inter"), fonts.join());
  await invited.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  ok(
    `${what}: fits 320 px with letters twice as large`,
    await invited.evaluate(() =>
      [document.documentElement, document.querySelector(".card")].every((x) => x.scrollWidth <= x.clientWidth),
    ),
  );
}
// Someone's second phone: the name is theirs already
await t.api(t.owner, "POST", "people", { name: "Tomas", role: "viewer" });
await invited.goto(groupLink);
await invited.fill("#name", "Tomas");
await invited.click("button");
ok(
  "a name that is taken: how to come in as oneself, and where",
  /Is that you\?.*Show a code/s.test(await invited.locator(".isyou").innerText()) &&
    (await invited.locator(".isyou a").getAttribute("href")) === "/#join",
);
await plain.close();
await S.p.goto(`${BASE}/t/${t.id}/`);
ok("the fixed address gives a stranger nothing either", path(S) === "/", S.p.url());
await S.ctx.close();

const K = await open(t, "anna", { worker: true });
const B = await open(t, "ben");
await K.p.goto(`${BASE}/t/${t.id}/`);
await K.loaded();
ok("the fixed address leads to the trip's page", path(K) === `/${old}/`, K.p.url());
const manifest = async (d) => {
  // as the browser fetches it: the address in the page, with the cookie
  const href = await d.p.evaluate(() => {
    const l = document.querySelector('link[rel="manifest"]');
    return l && { href: /** @type {any} */ (l).href, with: l.getAttribute("crossorigin") };
  });
  return (
    href && {
      with: href.with,
      ...(await d.p.evaluate(async (u) => (await fetch(u, { credentials: "include" })).json(), href.href)),
    }
  );
};
let m = await manifest(K);
ok(
  "the installed app: the trip's name, its page, and an id that never changes",
  m &&
    m.with === "use-credentials" &&
    m.name === "Sample trip" &&
    m.id === `/t/${t.id}/` &&
    m.start_url === `/${old}/` &&
    m.scope === "/",
  JSON.stringify(m)?.slice(0, 200),
);

// The owner gives the trip another address.
const { media } = must(await t.api(t.owner, "GET", "media"));
await until(async () => (await savedPhotos(K)) >= media.length, 120_000);
ok("an editor can't change the address", (await B.api("PUT", "slug", { slug })).status === 403);
for (const bad of ["api", "join", "setup", "A b", "x"])
  if ((await K.api("PUT", "slug", { slug: bad })).status !== 400) ok(`"${bad}" is refused as an address`, false);
must(await t.api(t.owner, "PUT", "slug", { slug }));
await K.p.goto(`${BASE}/${old}/`);
await K.loaded();
ok(
  "the old address still leads there, and the new one is shown",
  await until(() => path(K) === `/${slug}/`),
  K.p.url(),
);
ok("nothing was lost or fetched again: the photos are still on the phone", (await savedPhotos(K)) >= media.length);
m = await manifest(K);
ok(
  "the installed app is still the same one, at the new address",
  m?.id === `/t/${t.id}/` && m.start_url === `/${slug}/`,
);
ok("the app itself is saved", await K.until(() => !!navigator.serviceWorker.controller, undefined, 60_000));
await K.ctx.setOffline(true);
/** Offline at an address: whether the trip opens, and if not, what is there instead. */
const opens = async (name, slug) => {
  const went = await K.p.goto(`${BASE}/${slug}/`).then(
    () => "",
    (e) => String(e).split("\n")[0],
  );
  const yes = await K.loaded();
  ok(
    name,
    yes && !went,
    yes
      ? went
      : `${went} · ${K.p.url()} · ${await K.p.evaluate(() => `${document.readyState} · ${localStorage.getItem("tm.trips")} · ${document.body.innerText.slice(0, 200)}`).catch(String)}`,
  );
};
await opens("offline, the new address opens the trip", slug);
await opens("offline, so does the old one", old);
await K.ctx.setOffline(false);

// With the service worker in charge, the pages the Worker makes are still its own.
const link = await invite(t, "mia");
await K.p.goto(link);
ok(
  "an invitation is the Worker's page, not the saved app",
  (await K.count("form button")) === 1 && !(await K.count("#root")),
  (await K.p.evaluate(() => document.body.innerText)).slice(0, 80),
);
await K.p.goto(`${BASE}/setup`);
ok("/setup is the Worker's page, not the saved app", !(await K.count("#root")) && (await K.p.title()) !== "");
await B.p.goto(`${BASE}/`);
ok(
  "the first page offers this phone's trip",
  await B.until(
    (s) =>
      [...document.querySelectorAll("a")].some((a) => new URL(a.href).pathname === `/${s}/`) ||
      location.pathname === `/${s}/`,
    slug,
  ),
  B.p.url(),
);
const M = await device({ who: "mia" });
await press(M, link);
ok("an invitation ends at the trip's page", path(M) === `/${slug}/` && (await M.loaded()), M.p.url());
await done();
