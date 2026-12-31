// People and devices through the screens: inviting (the page, one use, a new one ends the old), what a viewer and a member
// may do, signing a device out, adding a phone with a code, the group link, removing someone.   test/local.sh people
import { BASE, device, done, get, isOut, must, ok, open, press, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const A = await open(t);
await A.ctx.addInitScript(() => {
  /** Whether this has the focus. */
  /** @type {any} */ (window).focused = (selector) => !!document.activeElement?.matches(selector);
});
await A.p.reload();
await A.loaded();
const at = `${BASE}/t/${t.id}/api`;
const list = async () => must(await t.api(t.owner, "GET", "people"));
const named = async (n) => (await list()).find((p) => p.name === n);
/** Open the People screen, and (row) someone's part of it. */
const people = async (d) => {
  await d.toList();
  await d.click("#menuPeople");
  await d.has(".people");
};
const row = (d, name) =>
  d.p.locator(".prow").filter({ has: d.p.locator(".achip", { hasText: new RegExp(`^${name}$`) }) });
const openRow = async (d, name) => {
  const h = row(d, name).locator("button.phead");
  await h.waitFor();
  if ((await h.getAttribute("aria-expanded")) !== "true") await h.click();
  return row(d, name);
};
const joinAs = async (link, options, name) => {
  const d = await device({ who: "invited", ...options });
  await d.p.goto(link);
  if (name) await d.p.fill("#name", name);
  await d.p.click("form button");
  d.trip = t;
  return d;
};

await A.live();
// The owner invites Vera, who may only look, from the screen.
await people(A);
ok("inviting comes before the people", await A.has("#invitePerson ~ .prow"));
await A.click("#invitePerson");
await A.has("#addPerson");
ok("the form to invite someone starts in the field for the name", await A.until(() => focused("#addPerson input")));
await A.p.keyboard.press("Escape");
ok("Escape closes the form, back to its button", await A.until(() => focused("#invitePerson")));
await A.click("#invitePerson");
await A.p.fill("#addPerson input", "Vera");
await A.p.keyboard.press("Escape");
ok(
  "but a name that was typed doesn't go with one key",
  (await A.p.inputValue("#addPerson input")) === "Vera" && (await A.until(() => !focused("#addPerson input"))),
);
ok(
  "what they can do has the whole width",
  await A.p.evaluate(() => {
    const wide = (s) => document.querySelector(s).getBoundingClientRect().width;
    return Math.abs(wide("#addPerson select") - wide("#addPerson input")) < 1;
  }),
);
await A.p.locator("#addPerson select").first().selectOption("viewer");
await A.click("#addPerson button.primary");
await A.has(".linkbox code");
ok(
  "the invitation says whose it is, in a heading that has the focus and is on the screen",
  await A.until(() => {
    const title = document.querySelector(".linkbox :is(h2, h3, h4)");
    const { top = -1 } = title?.getBoundingClientRect() || {};
    return title?.textContent === "Invitation for Vera" && title === document.activeElement && top > 0 && top < 300;
  }),
  await A.text(".linkbox"),
);
ok(
  "the ways to send it come before the QR code",
  await A.p.evaluate(() => {
    const y = (s) => document.querySelector(s).getBoundingClientRect().top;
    return y(".linkbox .btn.primary") < y(".linkbox .qr");
  }),
);
const link = await A.text(".linkbox code");
ok(
  "the owner gets an invitation to send, with a QR code",
  link.startsWith(`${BASE}/join/${t.id}~`) && (await A.count(".linkbox svg.qr")) === 1,
  link.replace(/~.+/, "~…"),
);
await A.clickText(".linkbox button", /^Close$/);
ok(
  "closing the invitation gives the focus back to the button that made it",
  await A.until(() => focused("#invitePerson")),
);
ok("the role chosen is kept", (await named("Vera")).role === "viewer");

const V = await device({ model: "iPhone 15", who: "Vera" });
await V.p.goto(link);
ok(
  "the invitation greets her and says which trip",
  /Vera/.test(await V.text(".hello")) && (await V.text("main")).includes("Sample trip"),
);
await V.p.reload(); // looking again (or a chat's preview) uses nothing up
await press(V, link);
ok("pressing Join opens the trip", await V.loaded(), V.p.url());
const again = await device({ who: "someone else" });
const used = await again.p.goto(link);
ok(
  "the link worked once: now it says how to get in again",
  used.status() === 404 &&
    /Ask the trip’s owner for a new one/.test(await again.text("main")) &&
    !/Sample trip|Vera/.test(await again.text("main")),
);
await V.openPlace("pastelaria");
ok(
  "a viewer sees no buttons to edit or add",
  !(await V.count("#tDone")) && !(await V.count("#edit")) && !(await V.count("#addBtn")),
);
must(await t.api(t.owner, "PATCH", "doc/places/pastelaria", { done: true, book: true }));
ok(
  "a viewer sees that a place is done; then nothing says to book it",
  (await V.says(".badge.b-done", "Been there")) && !(await V.count(".bookbox")),
);
must(await t.api(t.owner, "PATCH", "doc/places/pastelaria", { done: null, book: null }));
const asVera = (m, u, b) =>
  V.ctx.request.fetch(`${at}/${u}`, { method: m, headers: m === "GET" ? {} : { Origin: BASE }, data: b });
ok(
  "the server refuses a viewer's changes",
  (await asVera("PATCH", "doc/places/pastelaria", { must: true })).status() === 403 &&
    (await asVera("PUT", "doc/marks/pastelaria.anna", { want: true })).status() === 403,
);
ok(
  "only an owner sees devices and invitations, or adds people",
  (await (await asVera("GET", "people")).json()).every((p) => !("devices" in p)) &&
    (await asVera("POST", "people", { name: "Sneaky", role: "editor" })).status() === 403 &&
    (await asVera("GET", "invites")).status() === 403,
);

// What she reads about herself, on top of People.
await V.toList();
await V.click("#menuPeople");
await V.has(".you");
ok(
  "People begins with you: what you may do in plain words, and who can change your name",
  (await V.p.evaluate(() => document.querySelector(".people").firstElementChild.className)) === "you" &&
    /^You\s*Vera\s*Can only view\s*You can look at everything, but not change it\. To change your name, ask an owner\./.test(
      await V.text(".you"),
    ),
  await V.text(".you"),
);
ok(
  "with another phone, and signing out; and the others without her",
  (await V.count(".you #showCode")) === 1 &&
    (await V.count(".you #leaveTrip")) === 1 &&
    (await V.has(".people > .prow")) &&
    !(await V.texts(".people > .prow bdi")).includes("Vera"),
);
/** How far each row's name is from its middle. */
const offCentre = (d) =>
  d.p.evaluate(() =>
    [...document.querySelectorAll(".people .prow.ptop")].map((row) => {
      const [first, ...rest] = [row, ...row.children].map((x) => x.getBoundingClientRect());
      const top = Math.min(...rest.map((r) => r.top));
      const bottom = Math.max(...rest.map((r) => r.bottom));
      return Math.abs((top + bottom - first.top - first.bottom) / 2);
    }),
  );
ok(
  "names stand in the middle of their rows",
  (await offCentre(V)).every((off) => off < 1),
  (await offCentre(V)).join(),
);
await V.toList();
// Nothing written: no empty page in the menu of who can't write it.
const info = (await get(t, "trip", "brief")).data.text;
must(await t.api(t.owner, "PATCH", "doc/trip/brief", { text: "" }));
ok("no Trip info for a viewer while it is empty", await V.gone("#tripBtn2"));
must(await t.api(t.owner, "PATCH", "doc/trip/brief", { text: info || "Trams are slow." }));
ok("it is there as soon as something is written", await V.has("#tripBtn2"));

// A member: marks done, writes notes, adds nothing.
const M = await open(t, "mia");
await M.openPlace("tasca");
await M.click("#tDone");
ok("a member marks a place done", await until(async () => (await get(t, "places", "tasca")).data.done === true));
ok(
  "a member may not change a place's name or add one",
  (await M.api("PATCH", "doc/places/tasca", { name: "Mine" })).status === 403 && !(await M.count("#addBtn")),
);

// The owner sees Vera's device, online, and signs it out.
let vera = await openRow(A, "Vera");
ok(
  "in someone's row too, what they can do has the whole width",
  await A.p.evaluate(() => {
    const pick = document.querySelector('.pbody [id^="role-"]');
    const { left, right } = pick.closest(".pfields").getBoundingClientRect();
    return Math.abs(right - left - pick.getBoundingClientRect().width) < 1;
  }),
);
ok(
  "the owner sees her device, online, with its type",
  await until(async () => /iPhone/.test(await vera.innerText()) && (await vera.locator(".dot.on").count()) === 1),
  (await vera.innerText()).slice(0, 160).replace(/\n/g, " "),
);
await vera.locator(".devs button").first().click();
await until(async () => (await vera.locator(".rollbox").count()) === 1);
ok(
  "signing a phone out is asked first, by name",
  /Sign Vera out on iPhone/.test(await vera.locator(".rollbox").innerText()),
);
await vera.locator(".rollbox button.danger").click();
ok("a signed-out phone is cut off at once", await isOut(V, 15_000));
ok("a signed-out phone is cut off on the server too", (await asVera("GET", "docs")).status() === 401);
ok("the trip is gone from a signed-out phone", await V.until(() => !document.querySelector("#scroll .card")));
ok("the address no longer names the place that was open", await V.until(() => !location.hash), V.p.url());

// A new invitation ends the one before it.
const first = must(await t.api(t.owner, "POST", "invites", { person: (await named("Vera")).id })).join;
await A.p.reload();
await A.loaded();
await people(A);
vera = await openRow(A, "Vera");
await vera.getByRole("button", { name: /New invitation/ }).click();
await vera.getByRole("button", { name: "Make the invitation" }).click();
await A.has(".linkbox code");
const second = await A.text(".linkbox code");
ok(
  "a new invitation ends the earlier one",
  second !== first && (await again.p.goto(first)).status() === 404 && (await again.p.goto(second)).status() === 200,
);
await press(V, second);
ok("she is back", await V.loaded());

// A second phone, with the code the first one shows.
await people(V);
await V.clickText(".people button", /Show a code/);
await V.has(".pcode");
const code = await V.text(".pcode");
const W = await device({ who: "Vera's tablet", model: "iPad Mini" });
await W.p.goto(`${BASE}/${t.slug}/`);
await W.has("#incode");
await W.p.fill("#incode", code.toLowerCase());
await W.clickText(".getin button", /Sign in with the code/);
ok("a code from a signed-in phone adds another one", await W.loaded(), W.p.url());
await again.p.goto(`${BASE}/`);
await again.has("#incode");
await again.p.fill("#incode", code);
await again.clickText(".getin button", /Sign in with the code/);
ok("the code worked once", await again.has(".getin .pwrong"), await again.text(".getin .pwrong"));
ok(
  "a code that is refused is selected in its field, which says what is wrong",
  await again.until(() => {
    const field = /** @type {any} */ (document.querySelector("#incode"));
    return (
      field === document.activeElement &&
      field.selectionEnd - field.selectionStart === field.value.length &&
      field.getAttribute("aria-invalid") === "true" &&
      document.getElementById(field.getAttribute("aria-describedby"))?.matches(".pwrong")
    );
  }),
);

// No more devices than allowed: refused, nothing used up, and the owner can see that it happened.
must(await t.api(t.owner, "PATCH", `people/${(await named("Vera")).id}`, { max_devices: 2 }));
const third = must(await t.api(t.owner, "POST", "invites", { person: (await named("Vera")).id })).join;
const F = await joinAs(third);
ok(
  "one device too many is refused, and told why",
  await F.says("main", "as many devices as allowed"),
  (await F.text("main")).slice(0, 80),
);
ok(
  "the owner sees in the history that a device was one too many",
  must(await t.api(t.owner, "GET", "activity?kind=access&limit=20")).some((e) => e.action === "blocked"),
);
await W.ctx.request.fetch(`${at}/me`, { method: "DELETE", headers: { Origin: BASE } });
await press(F, third);
ok("once a device is signed out, the invitation that was refused still works", await F.loaded());

// Where people sleep: a line on the closed card, the choice in the open one.
const stay = must(await t.api(t.owner, "GET", "docs")).docs.find((d) => d.col === "places" && d.data?.cat === "stay");
must(await t.api(t.owner, "PATCH", `doc/places/${stay.id}`, { $add: { guests: [(await named("Vera")).id] } }));
await A.p.reload();
await A.loaded();
await people(A);
ok(
  "a closed card says where the person sleeps, without the choice",
  (await until(async () => (await row(A, "Vera").locator(".pstayline").count()) === 1)) &&
    !(await A.count(".pstay select")),
  await row(A, "Vera").innerText(),
);
ok("the open card has the choice", (await (await openRow(A, "Vera")).locator(".pstay select").count()) === 1);

// The group link.
await A.clickText("#groupLink button", /Make a group link/);
await A.clickText("#groupLink button", /Make the link/);
await A.has("#groupLink .linkbox code");
const group = await A.text("#groupLink .linkbox code");
const G = await joinAs(group, {}, "Gus");
ok(
  "someone joins with the group link and a name, and may add places",
  (await G.loaded()) && (await named("Gus")).role === "editor",
);
// Whoever is removed could come back with the group link: the question says so, with a button to turn it off.
await openRow(A, "Gus").then((r) => r.getByRole("button", { name: /^Remove…/ }).click());
ok("while the group link is on, the question before removing says so", await A.says("#linkStillOn", "still on"));
await row(A, "Gus").getByRole("button", { name: "Keep" }).click();
const twin = await joinAs(group, {}, "Gus");
ok("a name that is taken is refused, and can be changed", await twin.says("main", "already has this name"));
await openRow(A, "Gus").then((r) => r.getByRole("button", { name: /^Remove…/ }).click());
await row(A, "Gus").getByRole("button", { name: "Turn it off" }).click();
ok(
  "it can be turned off right there, and the card of the link knows",
  (await A.says("#linkStillOn", "The group link is off")) && (await A.says("#makeGroupLink", "Make a group link")),
);
await row(A, "Gus").getByRole("button", { name: "Keep" }).click();
await row(A, "Gus").locator("button.phead").click(); // folded again
ok("switched off, it lets nobody in", await until(async () => (await again.p.goto(group)).status() === 404));

// Removing someone. The question has the focus on "Keep", and gives it back.
await openRow(A, "Vera").then((r) => r.getByRole("button", { name: /^Remove…/ }).click());
await sleep(500);
ok("without a group link there is nothing to say about it", !(await A.count("#linkStillOn")));
ok(
  "the question before removing is a group with its text as its name, and the focus is on what changes nothing",
  (await A.until(() => document.activeElement?.textContent === "Keep")) &&
    /signed out everywhere/.test(
      await A.p.evaluate(() => {
        const box = document.activeElement.closest("[role=group]");
        return document.getElementById(box?.getAttribute("aria-labelledby"))?.textContent || "";
      }),
    ),
);
await A.p.keyboard.press("Enter");
ok("Keep gives the focus back to Remove…", await A.until(() => focused("[id^=remove-]")));
await openRow(A, "Vera").then((r) => r.getByRole("button", { name: /^Remove…/ }).click());
await row(A, "Vera").getByRole("button", { name: "Remove Vera" }).click();
ok(
  "with the row gone, the focus is on Invite someone",
  await A.until(() => !document.querySelector("[id^=remove-]") && focused("#invitePerson")),
  await A.p.evaluate(() => document.activeElement?.outerHTML.slice(0, 120) || ""),
);
ok("someone who is removed is out on every device", (await isOut(V, 15_000)) && (await isOut(F, 15_000)));
ok(
  "and reads that the owner can invite them again",
  /^You’re no longer in “.+”$/.test((await V.text(".getin h1")) || ""),
);
ok(
  "the history shows it, and nothing about her devices any more",
  must(await t.api(t.owner, "GET", "activity?kind=access&limit=50")).some(
    (e) => e.action === "revoke" && e.name === "Vera",
  ) &&
    !must(await t.api(t.owner, "GET", "activity?kind=access&limit=200")).some(
      (e) => e.name === "Vera" && e.changes.device,
    ),
);
// A large group: the first few, a search, and a button for all.
const long = "Maximiliane-Alexandra Oberwiesenthaler";
for (const name of [...Array.from({ length: 13 }, (_, i) => `Guest ${String.fromCharCode(65 + i)}`), long])
  must(await t.api(t.owner, "POST", "people", { name, role: "viewer" }));
await A.p.reload();
await A.loaded();
await people(A);
await A.has("#allPeople");
ok("of a large group only the first are shown", (await A.count(".people > .prow")) === 8);
await A.p.fill("#findPerson", "maxim");
ok("a name is found among all of them", await A.until(() => document.querySelectorAll(".people > .prow").length === 1));
await A.p.fill("#findPerson", "nobody");
ok("and nobody of that name says so", await A.says(".people [role=status]", "nobody"));
await A.p.fill("#findPerson", "");
await A.click("#allPeople");
ok("or all are shown", await A.until(() => document.querySelectorAll(".people > .prow").length > 13));
await people(G);
await G.click("#allPeople");
ok(
  "a long name too stands in the middle of its row, inside it",
  (await G.until((x) => document.querySelector(".people").textContent.includes(x), long)) &&
    (await offCentre(G)).every((off) => off < 1) &&
    (await G.p.evaluate(() =>
      [...document.querySelectorAll(".people .prow")].every((x) => x.scrollWidth <= x.clientWidth + 1),
    )),
);
await G.toList();

ok("an owner can't remove themselves", (await t.api(t.owner, "DELETE", "people/anna")).status === 400);

// A device that doesn't say what it is (the owner's here signed in without a browser) has its name in the app's language.
must(await t.api(t.owner, "PATCH", "people/anna", { lang: "ru" }));
await A.p.reload();
await A.loaded();
await people(A);
await (await openRow(A, "Anna")).locator(".devs").waitFor();
const names = await A.texts(".devs .dname bdi");
ok(
  "Russian: an unknown device is called Устройство",
  names.includes("Устройство") && !names.includes("Device"),
  names.join(", "),
);
must(await t.api(t.owner, "PATCH", "people/anna", { lang: "en" }));
await A.p.reload();
await A.loaded();

// Leaving by oneself.
await people(G);
await G.clickText(".people button", /^Sign out…/);
await G.clickText(".people .rollbox button", /^Sign out$/);
ok(
  "signing out here removes the trip from the phone",
  (await isOut(G)) &&
    !(await G.count("#scroll .card")) &&
    (await until(async () => !(await G.ctx.cookies()).some((c) => c.name.includes(t.id)))),
); // the socket may tell of it before the answer that takes the cookie away
ok(
  "and says of which trip, not that someone else did it",
  /^Signed out of “.+”$/.test((await G.text(".getin h1")) || ""),
  await G.text(".getin h1"),
);
await done();
