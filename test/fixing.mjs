// Putting things right, by a trip's owner and by the site's admin: what needs attention, undoing everything one person did,
// archiving one's own trip; and over several trips finding a person by name and what happened in all of them.
//   test/local.sh fixing   (SHOTS=<folder>: pictures)
import { mkdirSync } from "node:fs";
import { BASE, checkedAgo, device, docs, done, emptyTrip, freshHost, must, ok, open, until } from "./helpers.mjs";

const dir = process.env.SHOTS;
if (dir) mkdirSync(dir, { recursive: true });
const shot = async (d, name) => {
  if (!dir) return;
  await d.p.waitForTimeout(400);
  await d.p.screenshot({ path: `${dir}/${name}.png` });
};
const place = (name, i) => ({ name, cat: "food", lat: 38.71 + i / 1000, lng: -9.14 });
const places = async (t) => (await docs(t)).filter((d) => d.col === "places" && !d.deleted).length;

/** A trip with twelve places and three people. */
const lisbon = await emptyTrip({ name: "Spring in Lisbon", owner: "Olga" });
for (let i = 0; i < 12; i++) must(await lisbon.api(lisbon.owner, "PUT", `doc/places/p${i}`, place(`Café ${i + 1}`, i)));
const { person: ben } = must(await lisbon.api(lisbon.owner, "POST", "people", { name: "Ben", role: "editor" }));
const porto = await emptyTrip({ name: "Porto on foot", owner: "Rui" });
must(await porto.api(porto.owner, "PUT", "doc/places/bridge", place("Old bridge", 1)));
const madeira = await emptyTrip({ name: "Madeira hikes", owner: "Benedita" });
must(await madeira.api(madeira.owner, "PUT", "doc/places/levada", place("Levada walk", 1)));

/* ---------- the owner of one trip ---------- */
const O = await open(lisbon, "owner", { cards: 12, model: "iPhone 15" });
await O.live();
const B = await open(lisbon, ben.id, { cards: 12 });
must(await B.api("PUT", "doc/places/own", place("Ben’s find", 20)));
// (an editor deletes only what they added; as an owner Ben can delete everything)
must(await lisbon.api(lisbon.owner, "PATCH", "doc/places/p1", { hours: "10–18" }));
for (let i = 2; i < 9; i++) must(await B.api("PATCH", `doc/places/p${i}`, { name: `Oops ${i}` }));
const settings = async (d) => {
  await d.toList();
  await d.click("#adminBtn");
  await d.has("#at-people");
};
await settings(O);
ok(
  "the owner of a trip with one passkey is told on top of the settings",
  await O.says("#matter-onePasskey", "Only one passkey"),
);
await shot(O, "1-settings");
await O.click("#at-history");
await O.click("#undoMany");
ok("undoing many changes asks whose and since when first", (await O.has("#undoWho")) && (await O.has("#undoHours")));
await shot(O, "2-undo-choose");
ok(
  "nobody is chosen yet, so nothing can be undone by accident",
  !(await O.count("#undoGo")) && (await O.p.locator("#undoWho option:checked").innerText()) === "Choose a person…",
);
await O.p.selectOption("#undoWho", "");
ok("everyone's changes come with a warning", await O.says("#undoBox", "what everybody did, also what was meant"));
await shot(O, "2-undo-everyone");
await O.p.selectOption("#undoWho", ben.id);
ok(
  "it says what would happen, before anything does",
  (await O.says("#undoBox", "7 items go back")) && (await O.says("#undoBox", "1 added item is removed")),
  await O.text("#undoBox"),
);
await shot(O, "2-undo-many");
await O.click("#undoGo");
ok(
  "one press undoes everything that one person did, and nothing else",
  (await O.says("#undoTitle", "Undone")) &&
    (await until(async () => !(await docs(lisbon)).some((d) => !d.deleted && /Oops|find/.test(d.data?.name)))) &&
    (await docs(lisbon)).find((d) => d.id === "p1").data.hours === "10–18",
);
ok(
  "the other phones have it at once",
  await B.until(() => !/Oops/.test(document.querySelector("#scroll")?.textContent)),
);
await shot(O, "3-undone");
await O.click("#undoBack");
ok(
  "and that can be taken back",
  await until(
    async () => (await docs(lisbon)).filter((d) => !d.deleted && /Oops|find/.test(d.data?.name)).length === 8,
  ),
);
await O.click("#undoClose");

await checkedAgo(lisbon, 1000);
await settings(O);
await O.click("#at-danger");
await O.click("#archiveBtn");
await shot(O, "4-archive");
await O.clickText(".rollbox button", /Archive the trip/);
ok(
  "an owner archives their own trip, and every phone hears of it",
  (await O.says("#archiveBtn", "Make it active again")) &&
    (await until(async () => (await B.api("PUT", "doc/places/late", place("Too late", 3))).status === 403)),
);
ok("deleting it stays with the site's admin", (await O.has("#askHost")) && !(await O.count("#deleteBtn")));
await O.click("#archiveBtn");
ok(
  "and opens it again",
  (await O.says("#archiveBtn", "Archive the trip")) &&
    (await B.api("PUT", "doc/places/late", place("In time", 3))).status === 200,
);
ok("nobody else can", (await B.api("POST", "status", { status: "archived" })).status === 403);

/* ---------- the admin of the site ---------- */
for (const model of ["iPhone 15", "desktop"]) {
  const H = await device({
    who: "the host",
    ...(model === "desktop" ? { model, viewport: { width: 1280, height: 860 } } : { model }),
  });
  const tag = model === "desktop" ? "desktop" : "phone";
  await H.ctx.addCookies(
    [...(await freshHost()).jar].map(([name, value]) => ({
      name,
      value,
      url: BASE.replace("http:", "https:"),
      secure: true,
      httpOnly: true,
    })),
  );
  await H.p.goto(`${BASE}/#host`);
  ok(`${tag}: the overview says what people did in the trips`, await H.says(".loglines", "Olga"));
  ok(
    `${tag}: what one person did at one go is one line`,
    await H.until(() =>
      [...document.querySelectorAll(".loglines li")].some((row) =>
        /Olga restored .+ and 6 more/.test(row.textContent || ""),
      ),
    ),
    (await H.texts(".loglines li")).join(" | "),
  );
  await shot(H, `${tag}-1-overview`);
  if (dir) await H.p.screenshot({ path: `${dir}/${tag}-1-overview-full.png`, fullPage: true });
  await H.p.evaluate(() => document.querySelector(".loglines")?.scrollIntoView());
  await shot(H, `${tag}-2-lately`);
  await H.p.goto(`${BASE}/#host/log`);
  await H.clickText(".adminseg button", /^In the trips/);
  await H.p.fill(".asearch", "levada");
  ok(
    `${tag}: the log finds a place in whichever trip it is`,
    await H.until(() => {
      const rows = [...document.querySelectorAll(".loglines li")];
      return rows.length > 0 && rows.every((row) => /Benedita.*Levada walk.*Madeira hikes/.test(row.textContent || ""));
    }),
    await H.text(".loglines"),
  );
  await H.p.fill(".asearch", "");
  await H.until(() => document.querySelectorAll(".loglines li").length > 5);
  await shot(H, `${tag}-3-log`);
  await H.clickText(".loglines .linkish", /Madeira hikes/);
  ok(
    `${tag}: a trip's name there leads to its history, where it can be undone`,
    (await H.has(".arow")) && (await H.has("#undoMany")),
  );
  await H.p.goto(`${BASE}/#host/trips`);
  await H.p.fill("#findTrip", "ben");
  ok(
    `${tag}: a search among the trips finds the people of that name in all of them`,
    (await H.says("#foundPeople", "Ben · Spring in Lisbon")) &&
      (await H.says("#foundPeople", "Benedita · Madeira hikes")),
    await H.text("#foundPeople"),
  );
  await shot(H, `${tag}-4-people`);
  await H.clickText("#foundPeople .whoopen", /Ben · Spring/);
  ok(
    `${tag}: a press leads to that person in their trip, with their row open`,
    await H.until(
      (id) => !!document.querySelector(`#role-${id}`) && document.querySelectorAll(".prow .pbody").length === 1,
      ben.id,
    ),
  );
  await shot(H, `${tag}-5-person`);
  await H.p.goto(`${BASE}/#host/trip/${lisbon.id}`);
  ok(`${tag}: a trip's page says what happened in it`, await H.says(".loglines", "Olga"));
  await shot(H, `${tag}-6-trip`);
  if (dir) await H.p.screenshot({ path: `${dir}/${tag}-6-trip-full.png`, fullPage: true });
}
ok("the trips kept their places", (await places(porto)) === 1 && (await places(madeira)) === 1);
await done();
