// Owners' passkeys in a real browser with a virtual authenticator: the browser itself makes and checks them, so its rules
// about addresses and the person being verified are tested too. The app's own screens are used where a person would.
//   test/local.sh passkeys
import {
  BASE,
  checkedAgo,
  done,
  freshHost,
  keyDevice as owner,
  must,
  ok,
  open,
  press,
  sampleTrip,
  sleep,
  theHost,
  until,
} from "./helpers.mjs";

const trip = await host();
const at = `/t/${trip.id}/api`;
async function host() {
  const h = await theHost();
  const r = must(
    await h.post("/api/trips", {
      name: "Passkey trip",
      owner: "Anna",
      config: { title: "Passkey trip", city: "Lisbon" },
    }),
  );
  return { id: r.id, slug: r.slug, link: r.join };
}
const call = (d, method, url, body) =>
  d.p.evaluate(
    async ([m, u, b]) => {
      const r = await fetch(u, {
        method: m,
        ...(b === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(b) }),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [method, url, body],
  );
const me = async (d) => (await call(d, "GET", `${at}/docs`)).body?.me;
const dialog = async (d, re) => {
  await d.has(".pdialog, .pkcard");
  await d.clickText(".pdialog button, .pkcard button", re);
};
/** People, from the trip's list. */
const people = async (d) => {
  await d.toList();
  await d.click("#menuPeople");
  await d.has(".people");
};
const lands = (d) => until(() => new URL(d.p.url()).pathname === `/${trip.slug}/`);

// 1. The invitation alone gives no owner's rights; the passkey does.
const A = await owner("Anna");
await press(A, trip.link);
await lands(A);
const who = await me(A);
ok(
  "an owner's invitation signs in without an owner's rights",
  who?.role === "viewer" && who.passkey === "create",
  JSON.stringify(who),
);
ok(
  "without an owner's rights nothing can be changed yet",
  (await call(A, "PATCH", `${at}/doc/trip/config`, { title: "x" })).status === 403,
);
await A.verified(false);
await dialog(A, /Create my passkey/);
ok(
  "without the person being verified no passkey is accepted",
  (await A.says(".pwrong", "No passkey was created")) && (await me(A)).role === "viewer",
  await A.text(".pwrong"),
);
await A.verified(true);
await dialog(A, /Create my passkey/);
ok("with the passkey they are the owner", await until(async () => (await me(A)).role === "owner"));
ok("with the passkey the app offers what owners have, without a reload", await A.has("#adminBtn"));
const [key] = await A.keys();
ok(
  "the passkey belongs to this site and can be found without a name",
  key.rpId === new URL(BASE).hostname && key.isResidentCredential && !!key.userHandle,
);

// 2. A new device: the passkey is enough, no link and no code.
const A2 = await owner("Anna's laptop", { model: "Desktop Chrome" });
await A2.bring(key);
await A2.p.goto(`${BASE}/${trip.slug}/`);
await A2.clickText(".getin button", /Sign in with my passkey/);
ok(
  "signed in on a new device with the passkey alone",
  (await until(async () => (await me(A2))?.role === "owner")) && (await lands(A2)),
  A2.p.url(),
);
const X = await owner("a stranger's laptop");
await X.p.goto(`${BASE}/${trip.slug}/`);
await X.clickText(".getin button", /Sign in with my passkey/);
ok(
  "a device without it stays out, and is told so",
  (await X.has(".getin .pwrong")) && (await call(X, "GET", `${at}/docs`)).status === 401,
  await X.text(".getin .pwrong"),
);
await X.ctx.close();

// 3. Serious steps ask for the passkey again after five minutes; everyday ones don't.
const ben = must({ ...(await call(A, "POST", `${at}/people`, { name: "Ben", role: "editor" })), text: "" });
await checkedAgo({ owner: { key: { id: Buffer.from(key.credentialId, "base64").toString("base64url") } } }, 6 * 60_000);
ok(
  "after five minutes: making someone an owner needs the passkey",
  (await call(A, "PATCH", `${at}/people/${ben.person.id}`, { role: "owner" })).body.error === "passkey_needed",
);
ok(
  "after five minutes: a connector, an export, a removal and signing everyone out need the passkey too",
  (
    await Promise.all(
      [
        ["POST", "people", { name: "Helper", role: "assistant" }],
        ["GET", "export"],
        ["DELETE", `people/${ben.person.id}`],
        ["POST", "admin/lockdown", {}],
      ].map(([m, u, b]) => call(A, m, `${at}/${u}`, b)),
    )
  ).every((r) => r.body.error === "passkey_needed"),
);
ok(
  "after five minutes: renaming a place doesn't need the passkey",
  (await call(A, "PUT", `${at}/doc/places/cafe`, { name: "Café", cat: "food", lat: 38.71, lng: -9.14 })).status === 200,
);
const row = async (d, name) => {
  await d.until(
    (n) => [...document.querySelectorAll(".prow button.phead")].some((x) => x.textContent.includes(n)),
    name,
  );
  await d.p.evaluate((n) => {
    const h = /** @type {any} */ (
      [...document.querySelectorAll(".prow button.phead")].find((x) => x.textContent.includes(n))
    );
    if (h.getAttribute("aria-expanded") !== "true") h.click();
  }, name);
  await d.has(".pbody");
};
await A.bring(key);
await people(A);
await row(A, "Ben");
await A.p.locator(".pbody select").first().selectOption("owner");
await A.clickText(".pbody button", /^Make Ben an owner/);
await dialog(A, /Check my passkey/);
ok(
  "the app asks for it and then does what was asked",
  await until(async () => !!(await call(A, "GET", `${at}/people`)).body.find((p) => p.name === "Ben").owner_until),
);

// 4. Ben is an owner only once he has a passkey of his own.
const B = await owner("Ben", { model: "iPhone 15" });
await press(B, ben.join).catch(() => {});
if ((await me(B))?.name !== "Ben") {
  const l = must({ ...(await call(A, "POST", `${at}/invites`, { person: ben.person.id })), text: "" });
  await press(B, l.join);
}
ok(
  "someone made an owner keeps the old role at first",
  (await me(B)).role === "editor" && (await me(B)).passkey === "create",
);
await lands(B);
await dialog(B, /Create my passkey/);
ok("someone made an owner is one with the passkey", await until(async () => (await me(B)).role === "owner"));
const cross = await call(B, "POST", `${at}/passkeys/options`, { purpose: "confirm" });
ok(
  "Ben's session is not asked for Anna's passkey",
  cross.status === 200 &&
    !JSON.stringify(cross.body).includes(Buffer.from(key.credentialId, "base64").toString("base64url")),
);

// 5. The last passkey can't be removed; a second one can.
const mine = (await call(A, "GET", `${at}/passkeys`)).body;
ok(
  "the last passkey can't be removed",
  mine.length === 1 && (await call(A, "DELETE", `${at}/passkeys/${mine[0].id}`)).status === 400,
);
await A2.bring(key);
await people(A2);
await A2.clickText(".people button", /Add a passkey/);
await A2.until(
  () =>
    !!document.querySelector(".pdialog") ||
    [...document.querySelectorAll(".people button")].some((b) => /Create the passkey/.test(b.textContent)),
);
if (await A2.count(".pdialog")) await A2.clickText(".pdialog button", /Check my passkey/);
await A2.clickText(".people button", /Create the passkey/);
ok(
  "a device that has the passkey already is not given a second one for nothing",
  await A2.has(".people .pwrong"),
  await A2.text(".people .pwrong"),
);
// (As with a security key: the new passkey goes somewhere else than the first. The virtual device holds one after the other.)
await A2.clickText(".people button", /Add a passkey/);
await A2.until(() =>
  [...document.querySelectorAll(".people button")].some((b) => /Create the passkey/.test(b.textContent)),
);
await A2.lose(key);
await checkedAgo({ owner: { key: { id: mine[0].id } } }, 6 * 60_000);
await A2.clickText(".people button", /Create the passkey/);
ok("the last check got too old while the new one was made: it is asked for", await A2.has(".pdialog"));
const [fresh] = await A2.keys();
await A2.lose(fresh);
await A2.bring(key);
await A2.clickText(".pdialog button", /Check my passkey/);
ok(
  "the new passkey is saved, not lost, when the last check got too old",
  await until(async () => (await call(A2, "GET", `${at}/passkeys`)).body.length === 2),
  await A2.text(".people .pwrong"),
);

await A2.click('.people [id^="passkey-"]');
ok(
  "removing a passkey says that other devices can only look, and where to sign them out",
  await A2.says(".people .rollbox", "Your other devices stay signed in, but can only look"),
  await A2.text(".people .rollbox"),
);
await A2.clickText(".people .rollbox button", /^Keep$/);

// 6. The phone is lost: the host's invitation lets Anna make a new passkey, and everything older ends.
const h = await freshHost();
const back = must(await h.post(`/api/trips/${trip.id}/owner-link`, { person: (await me(A)).id }));
const N = await owner("Anna's new phone");
await checkedAgo({ owner: { key: { id: mine[0].id } } }, 6 * 60_000); // …while one of her old devices is asked for the passkey
await people(A);
await row(A, "Ben");
await A.clickText(".pbody button", /^Remove…/);
await A.clickText(".pbody button", /^Remove Ben$/);
ok("an old device is asked for the passkey", await A.has(".pdialog"));
await press(N, back.join);
await lands(N);
ok(
  "an owner's new invitation asks for a new passkey",
  (await me(N)).passkey === "create" && (await me(N)).role === "viewer",
);
await dialog(N, /Create my passkey/);
ok("with the new passkey Anna is the owner again", await until(async () => (await me(N)).role === "owner"));
ok("the question on the old device goes with its sign-in", (await A.has(".getin")) && (await A.gone(".pdialog")));
ok(
  "after Anna's new passkey her old devices are out",
  (await call(A, "GET", `${at}/docs`)).status === 401 && (await call(A2, "GET", `${at}/docs`)).status === 401,
);
const O = await owner("someone with the old phone");
await O.bring(key);
await O.p.goto(`${BASE}/${trip.slug}/`);
await O.clickText(".getin button", /Sign in with my passkey/);
ok(
  "after Anna's new passkey the old one opens nothing any more",
  (await O.has(".getin .pwrong")) && (await call(O, "GET", `${at}/docs`)).status === 401,
);
ok(
  "the history shows that the host did it",
  (await call(N, "GET", `${at}/activity?kind=access&limit=50`)).body.some(
    (e) => /^host$/i.test(e.who) && e.action === "new-link",
  ),
);

// 7. A code for another phone signs in, without the owner's rights until the passkey is checked there.
const { body: code } = await call(N, "POST", `${at}/me/code`);
const P = await owner("Anna's tablet", { model: "iPad Mini" });
await P.bring((await N.keys())[0]);
await P.p.goto(`${BASE}/${trip.slug}/`);
await P.has("#incode");
await P.p.fill("#incode", code.code);
await P.clickText(".getin button", /Sign in with the code/);
ok(
  "a code from a signed-in phone signs in another",
  (await until(async () => (await me(P))?.name === "Anna")) &&
    (await me(P)).passkey === "confirm" &&
    (await me(P)).role === "viewer",
);
await lands(P);
await dialog(P, /Check my passkey/);
ok(
  "on a phone that signed in with a code the passkey gives the owner's rights",
  await until(async () => (await me(P)).role === "owner"),
);

// 8. Nobody else is ever asked for a passkey.
const t = await sampleTrip();
const M = await open(t, "mia");
ok(
  "a member is never asked for a passkey",
  !(await M.api("GET", "docs")).body.me.passkey &&
    !(await M.count(".pdialog, .pkcard")) &&
    (await M.api("POST", "passkeys/options", { purpose: "create" })).status === 403,
);

// 9. An owner who said "Not now" still gets into the trip, from the list of trips and from any page.
const later = must(
  await (await theHost()).post("/api/trips", { name: "Not now trip", owner: "Lea", config: { title: "Not now trip" } }),
);
const L = await owner("Lea");
await press(L, later.join);
const inTrip = () => until(() => new URL(L.p.url()).pathname === `/${later.slug}/`);
await inTrip();
ok("an owner who joins is asked for a passkey", await L.has(".pdialog"));
await L.live();
/** Out to the list of trips, and into the trip again from there. */
const again = async () => {
  await L.p.goto(`${BASE}/#trips`);
  await L.p.locator(`main a[href^="/${later.slug}/"]`).first().click();
  await L.has("#listTitle");
};
await again();
await L.has(".pdialog");
await sleep(1000); // (the way back out came a moment after the first picture)
ok("the trip opens from the list while the question is still open", await inTrip(), L.p.url());
await L.p.goBack();
ok(
  "Back closes the question and stays in the trip",
  (await L.until(() => !document.querySelector(".pdialog"))) && (await inTrip()),
  L.p.url(),
);
await again();
await sleep(1000);
ok(
  "after “Not now” the trip opens without the question, which waits in its list",
  (await inTrip()) && !(await L.count(".pdialog")) && (await L.has(".pkcard")),
  L.p.url(),
);
await done();
