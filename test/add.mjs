// Adding places: the search (asked only on Search), a pasted link, "I'm here", "Pick on the map", all but the search also without a
// connection; drafts that survive a stray tap and a reload; and importing a file with its preview, duplicates and undo.
// Invented places only.   test/local.sh add
import { done, get, docs, ok, oldNotes, open, sampleTrip, sleep, tab, until, waiting } from "./helpers.mjs";

const t = await sampleTrip();
await oldNotes(t, "tasca");
const HERE = { latitude: 38.7131, longitude: -9.1372, accuracy: 12 };
const A = await open(t, "anna", { geolocation: HERE, permissions: ["geolocation"] });
await A.live();
const { p } = A;
const val = (sel) => p.evaluate((s) => /** @type {any} */ (document.querySelector(s))?.value ?? "", sel);
const cat = () => p.evaluate(() => /** @type {any} */ (document.querySelector("#f-cats input:checked"))?.value);
const openAdd = async (d = A) => {
  await d.toList();
  await d.click("#addBtn");
  if (!(await d.has("#f-where"))) throw new Error("the form didn't open");
};
const save = (d = A) => d.click('#f button[type="submit"]');
const saved = (name) =>
  until(async () => (await docs(t)).find((d) => d.col === "places" && !d.deleted && d.data.name === name));
const kept = () => p.evaluate((id) => Object.keys(JSON.parse(localStorage.getItem(`tm.${id}.drafts`) || "{}")), t.id);

/** The id of what has the focus (or its tag). */
const focused = () => p.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
/** Until it has the focus. */
const isAt = (what) => until(async () => (await focused()) === what, 4000);

/** What can be pressed in the form or the import and is lower than a finger needs. */
const small = () =>
  p.evaluate(() =>
    [...document.querySelectorAll("#f, .import")]
      .flatMap((f) => [
        ...f.querySelectorAll(
          "button,summary,select,input:not([type=checkbox],[type=radio],[type=file]),label:has(input[type=checkbox],input[type=radio])",
        ),
      ])
      .filter((e) => e.getClientRects().length && !e.closest(".galthumb") && e.getBoundingClientRect().height < 43.5)
      .map((e) => e.id || e.textContent)
      .join(" | "),
  );

// --- search: a few taps, and polite ---
await openAdd();
await A.click("details.more summary");
await A.has("#f-addr");
ok("everything to press is at least 44 px high", (await small()) === "", await small());
/** How far each label under "More details" is from the field before it, where that is less than it should be. */
const tight = () =>
  p.evaluate(() => {
    const fields = [...(document.querySelector(".morefields")?.children || [])].map((x) => x.getBoundingClientRect());
    return fields.flatMap((x, i) => (i && x.top - fields[i - 1].bottom < 15.5 ? [x.top - fields[i - 1].bottom] : []));
  });
ok("under More details each label is well apart from the field before it", !(await tight()).length, `${await tight()}`);
/** How far the bar with Save is above the end of the panel. */
const under = () =>
  p.evaluate(() => {
    const [panel, bar] = ["#scroll", ".formbar"].map((x) => document.querySelector(x).getBoundingClientRect());
    return Math.round(panel.bottom - bar.bottom);
  });
ok(
  "the bar with Save is at the end of the panel, with nothing under it",
  (await until(async () => !(await under()))) === true,
  `${await under()}`,
);
const phone = p.viewportSize();
await p.focus("#f-tips");
await p.setViewportSize({ width: phone.width, height: 400 });
ok(
  "with little height the bar makes room, and the field with the focus stays in view",
  await until(() =>
    p.evaluate(() => {
      const [panel, field, bar] = ["#scroll", "#f-tips", ".formbar"].map((x) =>
        document.querySelector(x).getBoundingClientRect(),
      );
      return field.top < panel.bottom - 40 && field.bottom > panel.top + 40 && bar.top > panel.bottom;
    }),
  ),
);
await p.setViewportSize(phone);
await A.click("details.more summary");
await p.locator("#f-where").pressSequentially("Nova");
await sleep(500);
ok("typing asks nobody", A.outside.searches.length === 0);
await p.keyboard.press("Enter");
ok(
  "Search finds places",
  (await A.says("#f-found", "Café Nova")) && A.outside.searches.length === 1,
  A.outside.searches.join(" "),
);
ok(
  "Search finds places near the trip, not near the phone",
  /lat=38\.711&lon=-9\.139/.test(A.outside.searches[0]) && !A.outside.searches[0].includes("38.7131"),
);
await A.click("#f-search");
await sleep(300);
ok("the same words are not asked twice", A.outside.searches.length === 1);
await A.click("#f-found button");
ok(
  "a result fills in name, address, pin and category",
  (await val("#f-name")) === "Café Nova" &&
    (await A.says("#f-ll", "38.71230, -9.14120")) &&
    (await A.text(".spot")).includes("Rua Exemplo 7") &&
    (await cat()) === "sweets",
  `${await val("#f-name")} ${await cat()}`,
);
await save();
const nova = await saved("Café Nova");
ok(
  "after a result was chosen, Save is all that is left",
  !!nova &&
    nova.data.lat === 38.7123 &&
    nova.data.address.startsWith("Rua Exemplo 7") &&
    nova.data.cat === "sweets" &&
    !nova.data.status &&
    nova.data.by === "anna",
  JSON.stringify(nova?.data),
);
await openAdd();
ok(
  "after saving, the form is empty again",
  (await val("#f-name")) === "" && (await A.count("#f-draft")) === 0 && (await kept()).length === 0,
);
await p.fill("#f-where", "Nova");
await A.click("#f-search");
await A.click("#f-found button");
ok("a place that is there already is pointed out", await A.says(".twin", "Café Nova"));
await p.fill("#f-where", "nowhere");
await A.click("#f-search");
ok("nothing found is said, with what else works", await A.says("#f-where-msg", "Nothing found"));
A.outside.down = true;
await p.fill("#f-where", "Other words");
await A.click("#f-search");
ok("a search service that doesn't answer is said", await A.says("#f-where-msg", "didn’t answer"));
A.outside.down = false;
await save(); // the name came from the result
ok("a name is enough to save", await A.has(".dtitle"));
await A.toList();
ok(
  "after saving, the + button is there for the next place",
  await until(() =>
    p.evaluate(() => {
      const x = document.querySelector("#addBtn");
      return !!x && getComputedStyle(/** @type {Element} */ (x.closest(".fab"))).visibility === "visible";
    }),
  ),
);

// --- links ---
await openAdd();
await p.fill("#f-where", "https://www.google.com/maps/place/Casa+Exemplo/@38.7,-9.1,17z/data=!3d38.7155!4d-9.1333");
ok(
  "a map link sets pin and name",
  (await A.says("#f-ll", "38.71550, -9.13330")) && (await val("#f-name")) === "Casa Exemplo",
);
let followed = 0;
await p.route("**/api/resolve-link", (r) => {
  followed++;
  return r.fulfill({
    json: { url: "https://www.google.com/maps/place/Outra/@38.7,-9.1,17z/data=!3d38.7166!4d-9.1344" },
  });
});
await p.fill("#f-where", "https://maps.app.goo.gl/Exemplo1");
ok(
  "a short link is opened by the server, once",
  (await A.says("#f-ll", "38.71660, -9.13440")) && followed === 1 && (await val("#f-name")) === "Outra",
  `${followed} ${await val("#f-name")}`,
);
await p.unroute("**/api/resolve-link");
await p.fill("#f-where", "https://example.com/menu");
ok("a link to a page is kept", await A.says("#f-pages", "example.com"));
await A.click("#f-pages button");
ok("and can be taken out again", (await A.gone("#f-pages")) && (await isAt("f-where")), await focused());
await p.fill("#f-where", "https://www.google.com/maps/@Lisboa");
ok("a map link without a place says so", await A.says("#f-where-msg", "No pin in that link"));

// --- a stray tap and a reload lose nothing ---
// Messages go after a moment, and a busy computer can miss one: the page writes them down.
const said = /** @type {string[]} */ ([]);
await p.exposeFunction("__said", (x) => {
  said.push(x);
});
await p.evaluate(() => {
  new MutationObserver(() => {
    const x = document.querySelector("#toast")?.textContent;
    if (x) /** @type {any} */ (window).__said(x);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
});
await p.fill("#f-name", "Half typed");
await p.evaluate(() =>
  /** @type {any} */ (window).__map.fire("click", {
    latlng: { lat: 0, lng: 0 },
    containerPoint: (() => {
      const m = /** @type {any} */ (window).__map;
      const q = /** @type {any} */ (window).__pinPts()[0];
      const r = m.getContainer().getBoundingClientRect();
      return m.latLngToContainerPoint(m.containerPointToLatLng([q.x - r.left, q.y - r.top]));
    })(),
  }),
);
ok(
  "a stray tap on a pin leaves the form, and says the draft is kept",
  (await A.has(".dtitle")) && (await until(() => said.some((x) => x.includes("Kept as a draft")))),
  said.join(" | "),
);
await p.reload();
await A.loaded();
await openAdd();
ok(
  "the draft is back after a reload",
  (await val("#f-name")) === "Half typed" && (await A.count("#f-draft")) === 1 && (await A.says("#f-ll", "38.71660")),
);
await A.click("#f-over");
ok("the question of Start over has the focus on Keep", await isAt("f-over-no"), await focused());
ok(
  "Start over asks first",
  (await A.says("#f-draft", "Throw away")) && (await val("#f-name")) === "Half typed" && (await kept()).length === 1,
);
await A.click("#f-over-no");
ok(
  "Keep in the question of Start over keeps what was typed",
  (await A.has("#f-over")) && (await val("#f-name")) === "Half typed" && (await kept()).length === 1,
);
ok("after Keep the focus is back on Start over", await isAt("f-over"), await focused());
await A.click("#f-over");
await A.click("#f-over2");
ok(
  "Start over empties it",
  (await A.until(
    () => /** @type {any} */ (document.querySelector("#f-name")).value === "" && !document.querySelector("#f-draft"),
  )) && (await kept()).length === 0,
);
await p.fill("#f-name", "Not this");
await A.click("#f-discard");
await A.clickText(".formbar button", /^Keep$/);
ok("after Keep the focus is back on Discard", await isAt("f-discard"), await focused());
await A.click("#f-discard");
await A.click("#f-discard2");
ok("Discard asks once, then forgets", (await A.gone("#f")) && (await kept()).length === 0);
await openAdd();
await save();
ok(
  "without a name it says what is missing, at the name",
  (await A.says("#f-name-msg", "Give it a name")) && (await p.evaluate(() => document.activeElement?.id === "f-name")),
);
ok("no category is chosen for you", (await cat()) === undefined);
await p.fill("#f-name", "Azul");
await save();
ok(
  "without a category it says so, at the categories",
  (await A.says("#f-cat-msg", "Choose a category")) &&
    (await p.evaluate(() => /** @type {any} */ (document.activeElement)?.name === "f-cat")),
);
await p.fill("#f-name", "Azul Museum");
ok(
  "a name that says what it is chooses it",
  (await until(async () => (await cat()) === "museum")) && (await A.gone("#f-cat-msg")),
);
await p.fill("#f-name", "Azul");
ok("…and takes it back", await until(async () => (await cat()) === undefined));
await A.click("#f-discard");
await A.click("#f-discard2");

// an edit's draft starts where the edit began: someone else's newer notes are not replaced unseen
await A.toList();
await A.openPlace("tasca");
await A.click("#edit");
await A.has("#f-notes");
await p.fill("#f-notes", "Anna's draft");
await p.fill("#f-hours", "10-20");
await A.back();
await A.gone("#f");
const r = await A.api("PATCH", "doc/places/tasca", { notes: "Written meanwhile" });
await A.heard("places", "tasca", r.body.version);
await A.click("#edit");
await A.has("#f-draft");
await save();
ok(
  "a kept edit doesn't overwrite what was written meanwhile",
  (await A.has("#notSaved")) && (await get(t, "places", "tasca")).data.notes === "Written meanwhile",
);
await A.click("#notSaved");
await A.clickText("#notSavedList button", /Discard/);
await A.gone("#notSaved");

// --- without a connection ---
await openAdd(); // (its code is loaded now)
await A.ctx.setOffline(true);
ok("offline: it says that only the search has to wait", await A.says("#f-where-msg", "search has to wait"));
await p.fill("#f-where", "Something");
const before = A.outside.searches.length;
await A.click("#f-search");
ok(
  "searching offline asks nobody",
  (await A.says("#f-where-msg", "Search needs a connection")) && A.outside.searches.length === before,
);
await A.click("#f-here");
ok("offline: I’m here works", await A.says("#f-ll", "38.71310, -9.13720"), await A.text("#f-ll"));
ok("what was typed to search for it is its name", (await p.inputValue("#f-name")) === "Something");
await p.fill("#f-name", "A name");
await p.fill("#f-where", "Something else");
await A.click("#f-pick");
await A.has(".crosshair");
await sleep(500);
const want = await p.evaluate(() => {
  const c = document.querySelector(".crosshair").getBoundingClientRect();
  const m = /** @type {any} */ (window).__map;
  const q = m.containerPointToLatLng([c.left + c.width / 2, c.top + c.height / 2]);
  return [q.lat, q.lng];
});
ok(
  "Pick on the map starts at the point so far",
  Math.abs(want[0] - 38.7131) < 1e-4 && Math.abs(want[1] + 9.1372) < 1e-4,
  want.join(),
);
await p.evaluate(() => /** @type {any} */ (window).__map.panBy([60, 40], { animate: false }));
await p.locator("#pinHere").click();
ok(
  "offline: Pick on the map takes the spot under the crosshair, and a name that is there stays",
  (await A.gone(".crosshair")) &&
    !(await A.text("#f-ll")).includes("38.71310") &&
    (await A.has(".spot.set")) &&
    (await p.inputValue("#f-name")) === "A name",
  await A.text("#f-ll"),
);
await A.click("#f-pick");
await A.has(".crosshair");
await sleep(400);
await p.keyboard.press("Escape");
ok(
  "Escape cancels it and the form is as it was",
  (await A.gone(".crosshair")) && (await A.count("#f")) === 1 && (await A.gone("#pickHint")),
);
await A.click("#f-pick");
await A.has(".crosshair");
await sleep(400);
await p.evaluate(() => history.back());
ok(
  "the phone's back button cancels it too, and the form stays",
  (await A.gone(".crosshair")) &&
    (await A.count("#f")) === 1 &&
    (await A.has(".spot.set")) &&
    (await p.evaluate(() => !!history.state?.pt)),
);
await A.click("#f-pick");
await A.has(".crosshair");
await sleep(400);
await p.mouse.click(120, 420);
ok("a tap on the map works too", (await A.gone(".crosshair")) && (await A.says(".spot b", "Point on the map")));
await p.fill("#f-name", "Offline find");
await A.click("#f-cats input[value=sight]");
await save();
ok(
  "offline: saved on the phone",
  (await A.says(".dtitle", "Offline find")) && (await until(async () => (await waiting(A)).length === 1)),
);
await A.ctx.setOffline(false);
ok("a place that was added offline is sent when the connection is back", !!(await saved("Offline find")));

// --- a stay: who can read it ---
await openAdd();
await p.locator("#f-cats label:has(input[value=stay])").click(); // (waits until the drawer has come up)
ok(
  "the stay form says that everyone can read it",
  (await A.says("#f-everyone", "Everyone on the trip can read this")) && (await A.count("#f-from")) === 1,
);
await p.fill("#f-name", "Casa Datas");
const { start: S, end: E } = (await get(t, "trip", "config")).data;
const day = (d, n) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
const refused = async (from, to, at, says) => {
  await p.fill("#f-from", from);
  await p.fill("#f-to", to);
  await save();
  return (
    (await A.says("#f-dates-msg", says)) &&
    (await A.count("#f")) === 1 &&
    (await p.evaluate(
      (x) => document.activeElement?.id === x && document.activeElement.getAttribute("aria-invalid") === "true",
      at,
    )) &&
    (await kept()).length === 1
  );
};
ok(
  "a check-out before the check-in is said, and nothing is dropped",
  (await refused(day(S, 2), day(S, 1), "f-to", "before the check-in")) && (await val("#f-to")) === day(S, 1),
  await A.text("#f-dates-msg"),
);
ok(
  "a check-in outside the trip is said",
  await refused(day(E, 25), day(E, 22), "f-from", "outside the trip"),
  await A.text("#f-dates-msg"),
);
ok(
  "a check-out without a check-in is said",
  await refused("", day(S, 1), "f-from", "Add the check-in"),
  await A.text("#f-dates-msg"),
);
await p.fill("#f-from", S);
ok("correcting it clears the message", await A.gone("#f-dates-msg"));
await save();
const casa = await saved("Casa Datas");
ok("both dates are saved", casa?.data.from === S && casa.data.to === day(S, 1), JSON.stringify(casa?.data));
await A.has(".dtitle");
await A.click("#edit");
await A.has("#f-from");
await p.fill("#f-from", day(S, 2));
await save();
ok(
  "an edit that moves the check-in past the check-out is stopped",
  (await A.says("#f-dates-msg", "before the check-in")) && (await get(t, "places", casa.id)).data.to === day(S, 1),
);
await A.click("#f-discard");
await A.click("#f-discard2");
await A.gone("#f");

// --- import ---
const features = [
  ["Tasca Exemplo", 38.71, -9.135, "Restaurants"],
  ["Miradouro Novo", 38.7142, -9.1311, "Viewpoints"],
  ["Livraria Nova", 38.7152, -9.1322, ""],
  ["Livraria Nova", 38.7152, -9.1322, ""],
  ["Far away", 10, 10, ""],
].map(([name, lat, lng, category]) => ({
  type: "Feature",
  properties: { name, category },
  geometry: { type: "Point", coordinates: [lng, lat] },
}));
const GEO = JSON.stringify({
  type: "FeatureCollection",
  features: [
    ...features,
    {
      type: "Feature",
      properties: { name: "Route" },
      geometry: {
        type: "LineString",
        coordinates: [
          [1, 2],
          [3, 4],
        ],
      },
    },
  ],
});
const give = (d, name, text) =>
  d.p.setInputFiles("#i-file", { name, mimeType: "application/octet-stream", buffer: Buffer.from(text) });
/** The owner opens it in the settings, an editor at the end of the trip info. */
const toImport = async (d = A) => {
  await d.toList();
  if (d === B) {
    await d.click("#tripBtn2");
    await d.click("#importPlaces");
  } else {
    await d.click("#adminBtn");
    await d.click("#at-places");
  }
  await d.has("#i-choose");
};
let B = /** @type {any} */ (null);
const places = async () => (await docs(t)).filter((d) => d.col === "places" && !d.deleted).length;
const n0 = await places();
await toImport();
ok(
  "the import opens with the focus on its heading",
  await until(() => p.evaluate(() => document.activeElement?.textContent === "Import places"), 4000),
  await focused(),
);
await A.back();
ok("back from the import, the focus is on the row that opened it", await isAt("at-places"), await focused());
await A.click("#at-places");
await A.has("#i-choose");
await give(A, "photo.txt", "just words");
ok("a file with no places says what is needed", await A.says("#i-wrong", "GeoJSON, KML"));
await give(A, "my places.geojson", GEO);
await A.has("#i-rows");
ok(
  "the preview shows what is in the file",
  (await A.count("#i-rows li")) === 5 &&
    (await A.says("#i-sums", "5 places in the file")) &&
    (await A.says("#i-sums", "1 line or area is left out")),
  await A.text("#i-sums"),
);
ok(
  "known ones and repeated ones are marked and not ticked",
  (await p.evaluate(() =>
    [...document.querySelectorAll("#i-rows input")].map((x) => +(/** @type {any} */ (x).checked)).join(""),
  )) === "01101" &&
    (await A.says("#i-rows li:nth-child(1)", "Already on the map")) &&
    (await A.says("#i-rows li:nth-child(4)", "Twice in this file")) &&
    (await A.says("#i-rows li:nth-child(5)", "Outside the trip’s map")),
);
ok("everything to press in the preview is at least 44 px high", (await small()) === "", await small());
ok("nothing is added by looking", (await places()) === n0);
await p.locator("#i-rows input").nth(4).uncheck();
await p.locator(".groups select").last().selectOption("shopping/books");
await p.evaluate(() => history.back());
ok("back goes from the preview to the settings", (await A.has("#at-places")) && (await A.gone("#i-rows")));
await A.click("#at-places");
await A.has("#i-rows");
ok(
  "back in the import, the chosen file is still there, as it was left",
  (await p.evaluate(() =>
    [...document.querySelectorAll("#i-rows input")].map((x) => +(/** @type {any} */ (x).checked)).join(""),
  )) === "01100" && (await p.locator(".groups select").last().inputValue()) === "shopping/books",
);
await A.click("#i-add");
ok(
  "the ticked ones are added",
  (await A.says("#i-done", "2 places added")) && (await until(async () => (await places()) === n0 + 2)),
);
const novo = await saved("Miradouro Novo");
const livraria = await saved("Livraria Nova");
ok(
  "imported places have the category of their folder, or the one chosen for the others",
  novo.data.cat === "sight" &&
    novo.data.sub === "views" &&
    livraria.data.cat === "shopping" &&
    livraria.data.sub === "books",
  JSON.stringify([novo.data, livraria.data]),
);
await A.click("#i-undo");
ok(
  "Undo takes the whole import back",
  (await A.says("#i-done", "taken back")) && (await until(async () => (await places()) === n0)),
);
ok("after Undo the focus is on what it says", await isAt("i-done"), await focused());

// the other formats, and an undo much later on another page
for (const [name, text] of [
  [
    "m.kml",
    `<kml><Document><Folder><name>Museums</name><Placemark><name>K one</name><Point><coordinates>-9.131,38.7171</coordinates></Point></Placemark></Folder></Document></kml>`,
  ],
  ["m.gpx", `<gpx><wpt lat="38.7181" lon="-9.1321"><name>G one</name></wpt></gpx>`],
  ["m.csv", "name;latitude;longitude\nC one;38,7191;-9,1331\nC two;;\n"],
]) {
  await toImport();
  await give(A, name, text);
  await A.has("#i-rows");
  await A.click("#i-add");
  const added = await A.has("#i-done");
  const there = !!(await saved(`${name[2].toUpperCase()} one`));
  ok(
    `${name} comes in`,
    added && there,
    added && there
      ? ""
      : `added ${added}, on the server ${there}, waiting ${(await waiting(A)).length}, ${await A.text("#app .sheet")}`,
  );
  if (name !== "m.gpx") continue;
  await A.click("#i-show");
  await A.gone(".import");
  await sleep(600);
  const { zoom, y } = await p.evaluate(() => {
    const m = /** @type {any} */ (window).__map;
    return { zoom: m.getZoom(), y: m.latLngToContainerPoint([38.7181, -9.1321]).y / innerHeight };
  });
  ok("Show them on the map shows the imported ones, above the list", zoom >= 15 && y > 0.1 && y < 0.5, `${zoom} ${y}`);
}
B = await open(t, "ben");
await toImport(B);
ok(
  "an editor sees the imports, and that only the owner can take them back",
  (await B.count(".earlier li")) === 3 &&
    (await B.count(".earlier .danger")) === 0 &&
    (await B.says(".earlier", "Only the trip’s owner")),
);
await give(B, "b.csv", "name,lat,lng\nB one,38.72,-9.135\n");
ok("an editor is told before adding that only the owner can take an import back", await B.has("#i-owner"));
await B.click("#i-add");
const { id: one } = (await saved("B one")) || {};
await B.toList();
await B.openPlace(one);
ok("who imported a place may delete it, as every place they added", await B.has("#del", 5000));
// half of an import, as another phone sees it while the rest is being sent
for (const n of [1, 2])
  ok(
    `half an import, ${n}`,
    (await A.api("PUT", `doc/places/imp-halfimport-${n}-5`, { name: `H${n}`, cat: "food", order: n })).status === 200,
  );
const A2 = await tab(A);
await p.close();
await A2.p.goto(A2.outside && `${process.env.BASE}/${t.slug}/`);
await A2.loaded();
await toImport(A2);
ok(
  "an import that isn't all here says so",
  await A2.until(() => (document.querySelector(".earlier li:last-child")?.textContent || "").includes("2 of 5 places")),
  await A2.text(".earlier"),
);
await A2.click(".earlier li:last-child .danger");
ok(
  "that a part of the import is missing is also said before it is taken back",
  await A2.says("#i-partly", "Not all of its places are here"),
);
await A2.click("#i-undo2");
ok(
  "the owner finds every import again, an editor's too",
  await A2.until(() => document.querySelectorAll(".earlier li").length === 4),
  await A2.text(".earlier"),
);
await A2.click(".earlier li:first-child .danger");
await A2.click("#i-undo2");
ok(
  "the owner takes one import back",
  (await until(async () => !(await docs(t)).some((d) => d.data?.name === "B one" && !d.deleted))) &&
    (await A2.count(".earlier li")) === 3,
);
await A2.ctx.setOffline(true);
await give(
  A2,
  "off.csv",
  `name,lat,lng\n${Array.from({ length: 500 }, (_, i) => `O${i},${38.66 + i / 5000},-9.2`).join("\n")}`,
);
await A2.has("#i-rows");
const began = Date.now();
await A2.click("#i-add");
ok(
  "offline: a big import waits on the phone",
  (await A2.has("#i-done")) && (await until(async () => (await waiting(A2)).length === 500)),
  `500 places, ${Date.now() - began} ms`,
);
await A2.click("#i-undo");
ok(
  "an import that is taken back before it was sent leaves no trace",
  await until(async () => (await waiting(A2)).length === 0),
);
await A2.ctx.setOffline(false);
await done();
