// What people say about a place, how the others hear of it, and what the app tells someone who may not write.
import { done, get, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const A = await open(t);
const M = await open(t, "mia");
/** Whether a part of the page comes to say something. */
const match = (d, sel, re) => until(async () => re.test(await d.text(sel)));
const inNews = (d) => d.p.evaluate(() => document.querySelector("#menuBtn .newbadge")?.textContent || "");

/* ---------- writing one ---------- */
await A.toList();
await M.openPlace("tasca");
ok("nothing said yet: only the field", (await M.has("#commentText")) && !(await M.count("#comments li")));
ok("an empty comment can't be sent", await M.p.isDisabled("#commentSend"));
await M.p.fill("#commentText", "Is there a lift?\nSee https://example.org");
await M.click("#commentSend");
ok(
  "it stands there with one's name, and the field is empty again",
  (await match(M, "#comments li", /You.*just now.*Is there a lift/s)) && (await M.p.inputValue("#commentText")) === "",
  await M.text("#comments li"),
);
ok("a web address in it can be pressed", (await M.count('#comments li a[href="https://example.org"]')) === 1);

/* ---------- the others ---------- */
ok(
  "the others hear who said what, and where",
  await match(A, "#toast", /Mia on .*Is there a lift/s),
  await A.text("#toast"),
);
ok("the menu counts it", await until(async () => (await inNews(A)) === "1"), await inNews(A));
await A.click("#menuBtn");
await A.click("#newsBtn");
ok("“What’s new” shows it with its place", await match(A, "#newComments", /Mia.*Is there a lift/s));
const B = await open(t, "ben");
await B.openPlace("tasca");
await B.click("#edit");
await B.p.fill("#f-hours", "Mon–Sun 09:00–18:00");
await B.click('#f button[type="submit"]');
ok(
  "…and what was changed on a place",
  await match(A, ".changed", /Changed by Ben: .*hours/is),
  await A.text(".changed"),
);
ok("looking at it is reading it", await A.gone("#menuBtn .newbadge"));
await A.click("#newComments .alink");
ok("a press on the place opens it", await match(A, "#comments li", /Mia.*Is there a lift/s));
await A.p.fill("#commentText", "Yes, by the back door");
await A.click("#commentSend");
ok("an answer arrives on the open page", await match(M, "#comments", /Anna.*Yes, by the back door/s));
ok("what one is looking at doesn't count as new", (await inNews(M)) === "");

/* ---------- without a connection ---------- */
await M.ctx.setOffline(true);
await M.p.fill("#commentText", "Written in the tunnel");
await M.click("#commentSend");
ok("offline it is there at once", await M.says("#comments", "Written in the tunnel"));
await M.ctx.setOffline(false);
ok("and is sent when there is a connection", await match(A, "#comments", /Written in the tunnel/));

/* ---------- deleting ---------- */
ok("one's own has a bin, somebody else's hasn't", (await M.count("#comments li .bin")) === 2);
await M.p.locator("#comments li .bin").last().click();
ok("one's own goes at once, and can come back", (await M.has(".undobar")) && (await M.count("#comments li")) === 2);
await M.click(".undobar button");
ok("Undo brings it back", await M.says("#comments", "Written in the tunnel"));
ok("an owner may delete anyone's", await until(async () => (await A.count("#comments li .bin")) === 3));
await A.p.locator("#comments li .bin").first().click();
ok("but is asked first", (await A.has("#comments .btn.danger")) && (await match(A, "#comments", /Is there a lift/)));
await A.click("#comments .btn.danger");
ok(
  "then it is gone for everyone",
  await M.until(() => !/Is there a lift/.test(document.querySelector("#comments").textContent)),
);

ok("what was brought back is back for the others too", await A.says("#comments", "Written in the tunnel"));

/* ---------- a new place on an open day, with its hours ---------- */
await A.toList();
await A.p.evaluate(() => /** @type {any} */ (document.querySelectorAll("#days button")[2])?.click());
await A.click("#addBtn");
ok("the form says which day the place goes on", await match(A, "#f-onday", /Goes on /), await A.text("#f-onday"));
await A.click("#f-noday");
ok("“No day” takes that away", await A.gone("#f-onday"));
await A.p.goBack();

/* ---------- what one may do ---------- */
await M.toList();
ok(
  "who can't add places reads why, and whom to ask",
  await match(M, "#rights", /not add or change places\. Ask .*Anna/),
  await M.text("#rights"),
);
await M.click("#rights .btn");
ok("once read, it is gone", await M.gone("#rights"));
await M.openPlace("tasca");
ok("on a place it says so where Edit would be", await M.says("#whatIMay", "Ask"));
must(await t.api(t.owner, "PATCH", "people/mia", { role: "editor" }));
ok("new rights are told at once", await M.says("#toast", "You can add and change places now."), await M.text("#toast"));
must(await t.api(t.owner, "PATCH", "doc/places/sample-9", { must: true }));
await sleep(700);
ok("what others do meanwhile doesn't push that away", await M.says("#toast", "You can add and change places now."));
ok("and Edit is there", (await M.has("#edit")) && (await M.gone("#whatIMay")));
must(await t.api(t.owner, "PATCH", "people/mia", { role: "viewer" }));
ok("so are fewer", await M.says("#toast", "you can look at this trip, but not change it"), await M.text("#toast"));
ok(
  "a viewer reads the comments, and writes none",
  (await M.count("#comments li")) === 2 && (await M.gone("#commentText")),
);

/* ---------- who was it ---------- */
must(await t.api(t.owner, "PATCH", "doc/places/tasca", { must: true, done: true }));
ok(
  "the page says who set the star, and who was there",
  (await match(M, "main, #sheet", /Anna/)) && (await get(t, "places", "tasca")).data.mustBy === "anna",
);
await done();
