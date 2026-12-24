// People and devices through the screens: inviting (the page, one use, a new one ends the old), what a viewer and a member
// may do, signing a device out, adding a phone with a code, the group link, removing someone.   test/local.sh people
import { BASE, device, done, get, isOut, must, ok, open, press, sampleTrip, until } from "./helpers.mjs";

const t = await sampleTrip();
const A = await open(t);
const at = `${BASE}/t/${t.id}/api`;
const list = async () => must(await t.api(t.owner, "GET", "people"));
const named = async (n) => (await list()).find((p) => p.name === n);
/** Open the People screen, and (row) someone's part of it. */
const people = async (d) => {
  await d.toList();
  await d.click("#tripBtn2");
  await d.click("#peopleBtn");
  await d.has(".people");
};
const row = (d, name) =>
  d.p.locator(".prow").filter({ has: d.p.locator(".achip", { hasText: new RegExp(`^${name}$`) }) });
const openRow = async (d, name) => {
  const h = row(d, name).locator(".phead");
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
await A.p.locator("form", { hasText: "Invite someone" }).locator("input").first().fill("Vera");
await A.p.locator("form", { hasText: "Invite someone" }).locator("select").first().selectOption("viewer");
await A.p.locator("form", { hasText: "Invite someone" }).locator("button.primary").click();
await A.has(".linkbox code");
const link = await A.text(".linkbox code");
ok(
  "the owner gets an invitation to send, with a QR code",
  link.startsWith(`${BASE}/join/${t.id}~`) && (await A.count(".linkbox svg.qr")) === 1,
  link.replace(/~.+/, "~…"),
);
ok("the role chosen is kept", (await named("Vera")).role === "viewer");

const V = await device({ model: "iPhone 15", who: "Vera" });
await V.p.goto(link);
ok(
  "the invitation greets her and says which trip",
  /Vera/.test(await V.text("h1")) && (await V.text("main")).includes("Sample trip"),
);
await V.p.reload(); // looking again (or a chat's preview) uses nothing up
await press(V, link);
ok("pressing Join opens the trip", await V.loaded(), V.p.url());
const again = await device({ who: "someone else" });
const used = await again.p.goto(link);
ok(
  "the link worked once: now it says how to get in again",
  used.status() === 404 &&
    /new invitation/.test(await again.text("main")) &&
    !/Sample trip|Vera/.test(await again.text("main")),
);
await V.openPlace("pastelaria");
ok(
  "a viewer sees no buttons to edit or add",
  !(await V.count("#tDone")) && !(await V.count("#edit")) && !(await V.count("#addBtn")),
);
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
  "the owner sees her device, online, with its type",
  await until(async () => /iPhone/.test(await vera.innerText()) && (await vera.locator(".dot.on").count()) === 1),
  (await vera.innerText()).slice(0, 160).replace(/\n/g, " "),
);
await vera.locator(".devs button").first().click();
ok("a signed-out phone is cut off at once", await isOut(V, 15_000));
ok("a signed-out phone is cut off on the server too", (await asVera("GET", "docs")).status() === 401);
ok("the trip is gone from a signed-out phone", await V.until(() => !document.querySelector("#scroll .card")));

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

// The group link.
await A.p.reload();
await A.loaded();
await people(A);
await A.clickText("#groupLink button", /Make a group link/);
await A.clickText("#groupLink button", /Make the link/);
await A.has("#groupLink .linkbox code");
const group = await A.text("#groupLink .linkbox code");
const G = await joinAs(group, {}, "Gus");
ok("someone joins with the group link and a name", (await G.loaded()) && (await named("Gus")).role === "member");
const twin = await joinAs(group, {}, "Gus");
ok("a name that is taken is refused, and can be changed", await twin.says("main", "already has this name"));
await A.clickText("#groupLink button", /Turn it off/);
ok("switched off, it lets nobody in", await until(async () => (await again.p.goto(group)).status() === 404));

// Removing someone.
await openRow(A, "Vera").then((r) => r.getByRole("button", { name: /^Remove…/ }).click());
await row(A, "Vera").getByRole("button", { name: "Remove Vera" }).click();
ok("someone who is removed is out on every device", (await isOut(V, 15_000)) && (await isOut(F, 15_000)));
ok(
  "the history shows it, and nothing about her devices any more",
  must(await t.api(t.owner, "GET", "activity?kind=access&limit=50")).some(
    (e) => e.action === "revoke" && e.name === "Vera",
  ) &&
    !must(await t.api(t.owner, "GET", "activity?kind=access&limit=200")).some(
      (e) => e.name === "Vera" && e.changes.device,
    ),
);
ok("an owner can't remove themselves", (await t.api(t.owner, "DELETE", "people/anna")).status === 400);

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
await done();
