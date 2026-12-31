// Adding places without a screen: reading files (web/src/lib/importers.ts), links, which category fits, what is on the map
// already, the plan of an import and taking it back, and being easy on the search service. Invented places only.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { zipSync } from "fflate";
import { checkWrite } from "../../lib/schema.ts";
import { presetConfig } from "../../lib/presets.ts";

registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(s.endsWith("/i18n") ? `${s}/index.ts` : `${s}.ts`, c)
      : next(s, c),
});
await import("../../web/src/data/store.ts"); // first: it and i18n need each other
const { readPlaces, table, MAX_PLACES } = await import("../../web/src/lib/importers.ts");
const { readLink, shortLink } = await import("../../web/src/ui/add/link.ts");
const { guessCat } = await import("../../web/src/ui/add/guess.ts");
const { finder } = await import("../../web/src/ui/add/dupes.ts");
const { plan, toSave, imports } = await import("../../web/src/ui/add/plan.ts");
const { dateSlip } = await import("../../web/src/ui/add/dates.ts");
const { draftOf, keepDraft } = await import("../../web/src/ui/add/drafts.ts");
const { useApp } = await import("../../web/src/data/store.ts");
const { setCategories } = await import("../../web/src/lib/places.ts");
const { search, setGeocoder, GeocodeError } = await import("../../web/src/lib/geocode.ts");

const file = (text) => new TextEncoder().encode(text);
const read = (text) => readPlaces(file(text));
const fails = (bytes, code) =>
  assert.throws(
    () => readPlaces(typeof bytes === "string" ? file(bytes) : bytes),
    (e) => e.code === code,
    code,
  );

test("GeoJSON: points with their texts; lines are counted; 0, 0 is no position; Takeout's nested address", () => {
  const f = (properties, geometry) => ({ type: "Feature", properties, geometry });
  const r = read(
    JSON.stringify({
      type: "FeatureCollection",
      features: [
        f(
          {
            name: "Tasca Azul",
            description: "Fish<br>and <b>wine</b> &amp; more",
            category: "Restaurants",
            website: "https://example.com/a",
          },
          { type: "Point", coordinates: [-9.14, 38.71] },
        ),
        f(
          { name: "Walk" },
          {
            type: "LineString",
            coordinates: [
              [0, 1],
              [1, 2],
            ],
          },
        ),
        f(
          {
            location: { name: "Jardim Verde", address: "Rua Exemplo 5" },
            google_maps_url: "https://maps.google.com/?cid=1",
            Comment: "at noon",
          },
          { type: "Point", coordinates: [0, 0] },
        ),
        f({}, { type: "Point", coordinates: [-9.1, 38.7] }),
        f({ name: "Off" }, { type: "Point", coordinates: [500, 99] }),
        f(null, null),
      ],
    }),
  );
  assert.deepEqual(r, {
    lines: 1,
    more: 0,
    places: [
      {
        name: "Tasca Azul",
        lat: 38.71,
        lng: -9.14,
        about: "Fish\nand wine & more",
        group: "Restaurants",
        url: "https://example.com/a",
      },
      { name: "Jardim Verde", address: "Rua Exemplo 5", notes: "at noon", gmaps: "https://maps.google.com/?cid=1" },
      { name: "38.70000, -9.10000", lat: 38.7, lng: -9.1 },
      { name: "Off" },
    ],
  });
  fails("{", "broken");
  fails('{"a":1}', "unknown");
  fails('{"type":"FeatureCollection","features":[]}', "empty");
});

const KML = `<?xml version="1.0"?><!-- <Placemark> --><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>My map</name>
  <Folder><name>Caf&#233;s &amp; bars</name><Placemark><name><![CDATA[A & B]]></name><description><![CDATA[<p>One</p><p>Two</p><script>x()</script>]]></description><Point><coordinates> -9.14,38.71,0 </coordinates></Point></Placemark></Folder>
  <Placemark><name>Area</name><Polygon><outerBoundaryIs><LinearRing><coordinates>1,2 3,4</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
  <Placemark><name>Old mill</name><address>Rua Exemplo 9</address><ExtendedData><Data name="type"><value>Sights</value></Data></ExtendedData></Placemark></Document></kml>`;
test("KML: folders, CDATA, HTML and areas; KMZ; a file that only points to a map; one cut short", () => {
  const want = {
    lines: 1,
    more: 0,
    places: [
      { name: "A & B", lat: 38.71, lng: -9.14, about: "One\nTwo", group: "Cafés & bars" },
      { name: "Old mill", address: "Rua Exemplo 9", group: "Sights" },
    ],
  };
  assert.deepEqual(read(KML), want);
  assert.deepEqual(readPlaces(zipSync({ "images/x.png": file("x"), "doc.kml": file(KML) })), want);
  fails(zipSync({ "a.txt": file("x") }), "unknown");
  fails(new Uint8Array([0x50, 0x4b, 3, 4, 9]), "broken");
  fails(
    "<kml><Document><NetworkLink><Link><href>https://example.com</href></Link></NetworkLink></Document></kml>",
    "linked",
  );
  fails(KML.slice(0, 500), "broken");
  fails("<html><body>Hi</body></html>", "unknown");
  // no entities of the file's own: nothing grows and nothing is fetched
  assert.equal(
    read(
      '<!DOCTYPE kml [<!ENTITY a "aaaa">]><kml><Placemark><name>&a;x</name><Point><coordinates>1,2</coordinates></Point></Placemark></kml>',
    ).places[0].name.includes("aaaa"),
    false,
  );
});
test("GPX: waypoints come in, tracks and routes are counted", () => {
  assert.deepEqual(
    read(
      `<gpx version="1.1"><wpt lat="46.5" lon="8.1"><ele>2100</ele><name>Hut</name><cmt>key under the stone</cmt><desc>Beds</desc><sym>Lodging</sym><link href="https://example.com/hut"/></wpt><trk><trkseg><trkpt lat="1" lon="2"/></trkseg></trk><rte/></gpx>`,
    ),
    {
      lines: 2,
      more: 0,
      places: [
        {
          name: "Hut",
          lat: 46.5,
          lng: 8.1,
          about: "Beds",
          notes: "key under the stone",
          group: "Lodging",
          url: "https://example.com/hut",
        },
      ],
    },
  );
});
test("CSV: separators, quotes, decimal commas, WKT, one column for both, links, old Windows letters", () => {
  assert.deepEqual(table('a;"b;""c""\nd"\r\n\r\ne;f'), [
    ["a", 'b;"c"\nd'],
    ["e", "f"],
  ]);
  assert.deepEqual(read('\ufeffName;Latitude;Longitude;Notes\r\nCafé Sol;38,71;-9,14;"good; cheap"\r\n').places, [
    { name: "Café Sol", lat: 38.71, lng: -9.14, notes: "good; cheap" },
  ]);
  assert.deepEqual(read('WKT,name,description\n"POINT (-9.14 38.71)",Mill,Old\n').places, [
    { name: "Mill", lat: 38.71, lng: -9.14, about: "Old" },
  ]);
  assert.deepEqual(read('title,coordinates\nA,"38.71, -9.14"\nB,\n').places, [
    { name: "A", lat: 38.71, lng: -9.14 },
    { name: "B" },
  ]);
  assert.deepEqual(read('Title,Note,URL\nLua,,"https://www.google.com/maps/place/Lua/@38.7,-9.1,17z"\n').places, [
    { name: "Lua", lat: 38.7, lng: -9.1, gmaps: "https://www.google.com/maps/place/Lua/@38.7,-9.1,17z" },
  ]);
  assert.equal(
    readPlaces(new Uint8Array([...file("name,address\nCaf"), 0xe9, ...file(",x\n")])).places[0].name,
    "Café",
  );
  // Google My Maps writes lines and areas into the same column
  const lines = read(
    'WKT,name\n"LINESTRING (-9.14 38.71, -9.15 38.72)",Route\n"POLYGON ((1 2, 3 4, 1 2))",Area\n"POINT (-9.14 38.71)",Mill\n',
  );
  assert.deepEqual([lines.lines, lines.places.map((p) => p.name)], [2, ["Mill"]]);
  fails('name,lat,lng\n"A,38.7,-9.1\nB,38.8,-9.2\nC,38.9,-9.3\n', "broken"); // a quote that never closes
  fails("one,two\n1,2\n", "columns");
  fails("name,colour\nA,red\n", "columns");
  fails("just some words", "unknown");
  fails("  ", "empty");
  fails("name,lat,lng\n", "empty");
});
test("a big file: only so many come in, and the rest is counted; long texts are cut", () => {
  const r = read(
    `name,lat,lng,notes\n${Array.from({ length: MAX_PLACES + 3 }, (_, i) => `P${i},38.${i},-9,${i ? "" : "x".repeat(9000)}`).join("\n")}`,
  );
  assert.deepEqual([r.places.length, r.more, r.places[0].notes.length], [MAX_PLACES, 3, 6000]);
  const cutName = read(`name,lat,lng\n${"🌊".repeat(150)},38.7,-9.1\n`).places[0].name;
  assert.equal(cutName, `${"🌊".repeat(99)}…`); // no half of one at the end
  fails(new Uint8Array(10_000_001), "too_large");
});

test("links: the pin and the name in them; OpenStreetMap's; short ones", () => {
  assert.deepEqual(
    readLink("https://www.google.com/maps/place/Caf%C3%A9+Sol/@38.7,-9.1,17z/data=!3d38.7123!4d-9.1345"),
    { at: { lat: 38.7123, lng: -9.1345 }, name: "Café Sol" },
  );
  assert.deepEqual(readLink("https://www.google.com/maps?q=Tasca+Azul,+Rua+Exemplo+2"), {
    at: null,
    name: "Tasca Azul, Rua Exemplo 2",
  });
  assert.deepEqual(readLink("https://www.openstreetmap.org/?mlat=38.71&mlon=-9.14#map=17/1/2"), {
    at: { lat: 38.71, lng: -9.14 },
    name: "",
  });
  assert.deepEqual(readLink("https://www.openstreetmap.org/node/1#map=17/38.71/-9.14").at, { lat: 38.71, lng: -9.14 });
  assert.deepEqual(readLink("38.7123, -9.1345"), { at: { lat: 38.7123, lng: -9.1345 }, name: "" });
  assert.deepEqual(readLink("Tasca Azul"), { at: null, name: "" });
  assert.equal(shortLink("Look: https://maps.app.goo.gl/AbC1 there"), "https://maps.app.goo.gl/AbC1");
  assert.equal(shortLink("https://example.com/maps.app.goo.gl/x"), "");
});

test("categories: from OpenStreetMap's kinds and a file's folders, always one this trip has", () => {
  const cats = (...list) =>
    list.map((x) => {
      const g = guessCat(x);
      return g && [g.cat, g.sub].filter(Boolean).join("/");
    });
  setCategories(null);
  assert.deepEqual(
    cats(
      "amenity=cafe",
      "shop=bakery",
      "amenity=restaurant",
      "tourism=hotel",
      "tourism=museum",
      "shop=supermarket",
      "amenity=bar",
      "Sights",
      "food markets",
      "sush1",
      "",
    ),
    ["sweets", "sweets", "food", "stay", "museum", "shopping", "drinks", "sight", "market/food", null, null],
  );
  setCategories(presetConfig("nature"));
  assert.deepEqual(
    cats("tourism=alpine_hut", "natural=peak", "amenity=parking", "amenity=restaurant", "shop=clothes", "Hiking"),
    ["hut/hut", "peak/summit", "practical/parking", "hut/food", "practical/shop", "trail"],
  );
  setCategories(null);
});

const at = (lat, lng) => ({ lat, lng });
test("already on the map: by name and position together", () => {
  const look = finder(
    new Map([
      ["a", { name: "Café do Sol", cat: "sweets", ...at(38.71, -9.14), tr: { ru: { name: "Кафе Соль" } } }],
      ["b", { name: "Bar", cat: "drinks" }],
    ]),
  );
  const id = (c, but) => look.find(c, but)?.id;
  assert.equal(id({ name: "cafe do sol", ...at(38.7105, -9.14) }), "a");
  assert.equal(id({ name: "Кафе Соль" }), "a");
  assert.equal(id({ name: "Café do Sol", ...at(38.75, -9.14) }), undefined, "another branch");
  assert.equal(id({ name: "Sol (Café do Sol)", ...at(38.7101, -9.14) }), "a");
  assert.equal(id({ name: "Bookshop", ...at(38.7101, -9.14) }), undefined, "a neighbour");
  assert.equal(id({ name: "Bookshop", ...at(38.71, -9.14) }), undefined, "another shop in the same building");
  assert.equal(look.beside({ name: "Bookshop", ...at(38.71, -9.14) })?.id, "a");
  assert.equal(look.beside({ name: "Bookshop", ...at(38.7101, -9.14) }), null);
  assert.equal(id({ name: "", ...at(38.71, -9.14) }), "a", "only a point");
  assert.equal(id({ name: "38.71000, -9.14000", ...at(38.71, -9.14) }), "a", "its coordinates for a name");
  assert.equal(id({ name: "bar", ...at(1, 1) }), "b");
  assert.equal(id({ name: "", ...at(1, 1) }), undefined);
  assert.equal(id({ name: "Café do Sol", ...at(38.71, -9.14) }, "a"), undefined);
});

test("an import: different places at one point all come in", () => {
  const spot = at(38.72, -9.14);
  const here = new Map([["x", { name: "Tasca", cat: "food", ...spot }]]);
  const { rows } = plan(
    ["Shoe shop", "Book shop", "Book shop", "Tasca"].map((name) => ({ name, ...spot })),
    here,
    "sight",
  );
  assert.deepEqual(
    rows.map((r) => [r.on, r.again, r.twin?.id, r.beside]),
    [
      [true, false, undefined, "Tasca"],
      [true, false, undefined, "Tasca"],
      [false, true, undefined, "Tasca"],
      [false, false, "x", ""],
    ],
  );
});

test("the dates of a stay: what can't be saved is said", () => {
  const trip = { start: "2027-04-10", end: "2027-04-15" };
  const none = { from: "", to: "" };
  const slip = (from, to, was = none, of = trip) => {
    const s = dateSlip({ from, to }, was, of);
    return s && `${s.at} ${s.why}`;
  };
  assert.equal(slip("2027-04-10", "2027-04-15"), null);
  assert.equal(slip("2027-04-12", ""), null);
  assert.equal(slip("2027-04-12", "2027-04-11"), "to order");
  assert.equal(slip("2027-05-10", "2027-05-07"), "from outside");
  assert.equal(slip("", "2027-04-12"), "from alone");
  assert.equal(slip("2030-01-01", "2030-01-02", none, {}), null, "a trip without dates");
  const old = { from: "2027-04-08", to: "2027-04-12" };
  assert.equal(slip(old.from, old.to, old), null, "saved earlier: other changes still go");
  assert.equal(slip(old.from, "2027-04-11", old), null);
  assert.equal(slip("2027-04-14", old.to, old), "to order", "the check-in moved past the check-out");
});

test("drafts: two people on one phone keep their own", (c) => {
  let clock = Date.now();
  c.mock.method(Date, "now", () => ++clock); // no two in the same moment
  const store = new Map();
  const was = globalThis.localStorage;
  globalThis.localStorage = /** @type {any} */ ({
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  });
  const as = (meId) => useApp.setState({ meId });
  const keep = (id, x) => keepDraft(id, { start: /** @type {any} */ ({}), values: x });
  try {
    as("anna");
    keep(null, "Anna's");
    as("ben");
    assert.equal(draftOf(null), null);
    for (let i = 0; i < 12; i++) keep(`p${i}`, i);
    keep(null, "Ben's");
    assert.equal(draftOf(null)?.values, "Ben's");
    keepDraft(null, null);
    assert.equal(draftOf(null), null);
    assert.deepEqual([draftOf("p0"), draftOf("p11")?.values], [null, 11], "only the latest of one person");
    as("anna");
    assert.equal(draftOf(null)?.values, "Anna's");
  } finally {
    as(null);
    globalThis.localStorage = was;
  }
});

test("an import: what is ticked, groups, documents the server takes, and finding it again", () => {
  const here = new Map([["x", { name: "Tasca", cat: "food", ...at(38.71, -9.14) }]]);
  const { rows, cats, count } = plan(
    [
      { name: "Tasca", ...at(38.71, -9.14), group: "Eat" },
      { name: "Lua", ...at(38.72, -9.14), group: "Museums", url: "https://example.com" },
      { name: "Lua", ...at(38.72, -9.14) },
      { name: "Mar" },
    ],
    here,
    "sight",
  );
  assert.deepEqual(
    rows.map((r) => [r.twin?.id, r.again, r.on]),
    [
      ["x", false, false],
      [undefined, false, true],
      [undefined, true, false],
      [undefined, false, true],
    ],
  );
  assert.deepEqual(
    [cats, count.get("Eat")],
    [{ "": { cat: "sight", sub: "" }, Eat: { cat: "food", sub: "" }, Museums: { cat: "museum", sub: "museums" } }, 1],
  );
  const list = toSave(
    rows.filter((r) => r.on),
    cats,
    { batch: "abcde12345", note: "n", lang: "sk", config: {}, by: "ben", at: 1000 },
  );
  assert.deepEqual(list, [
    [
      "imp-abcde12345-2-2",
      {
        name: "Lua",
        cat: "museum",
        sub: "museums",
        ...at(38.72, -9.14),
        links: [{ url: "https://example.com" }],
        status: "check",
        note: "n",
        srcLang: "sk",
        order: 1001,
        by: "ben",
      },
    ],
    [
      "imp-abcde12345-4-2",
      { name: "Mar", cat: "sight", status: "check", note: "n", srcLang: "sk", order: 1003, by: "ben" },
    ],
  ]);
  for (const [id, body] of list) assert.equal(checkWrite("places", id, "create", body).error, undefined);
  assert.deepEqual(imports(new Map([...here, ...list])), [
    { batch: "abcde12345", of: 2, ids: list.map(([id]) => id), names: ["Lua", "Mar"], at: 1001 },
  ]);
});

test("the search service: the same question once, never two in a second, and a rest when it says it is busy", async () => {
  const asked = [];
  let busy = false;
  setGeocoder(async (q) => {
    asked.push([q, Date.now()]);
    if (busy) throw new GeocodeError("busy");
    return [{ name: q, address: "", lat: 1, lng: 2 }];
  });
  assert.deepEqual(await search("x"), []);
  await Promise.all([search("Sol "), search("Mar")]);
  assert.equal((await search("sol"))[0].name, "Sol");
  assert.deepEqual(
    asked.map(([q]) => q),
    ["Sol", "Mar"],
  );
  assert.ok(asked[1][1] - asked[0][1] >= 990, "a second apart");
  busy = true;
  await assert.rejects(search("Lua"), { code: "busy" });
  busy = false;
  await assert.rejects(search("Rio"), { code: "busy" });
  assert.equal(asked.length, 3, "nothing is asked while it rests");
  assert.equal((await search("Mar")).length, 1, "known answers still come");
});

test("a file made to keep the reader busy is read as fast as any other", () => {
  const n = 200_000;
  const files = {
    comments: `<kml>${"<!--".repeat(n)}`,
    cdata: `<kml>${"<![CDATA[".repeat(n)}`,
    questions: `<kml>${"<?x".repeat(n)}`,
    declarations: `<kml>${"<!a".repeat(n)}`,
    "a long name": `<kml><${"a".repeat(n)}`,
    "a long attribute": `<kml><a ${"b".repeat(n)}></a></kml>`,
    scripts: `name,address,about\nA,B,"${"<script>".repeat(n)}"`,
    brackets: `name,address,about\nA,B,"<b${"<".repeat(n)}"`,
  };
  for (const [name, text] of Object.entries(files)) {
    const start = performance.now();
    try {
      read(text);
    } catch (e) {
      assert.equal(e.constructor.name, "ImportError", name);
    }
    const ms = performance.now() - start;
    assert.ok(ms < 2000, `${name}: ${Math.round(ms)} ms`);
  }
});
test("of a KMZ only the map that is read is unpacked", () => {
  const other = file(`<kml>${" ".repeat(1000)}</kml>`);
  const want = readPlaces(file(KML));
  assert.deepEqual(readPlaces(zipSync({ "a.kml": other, "doc.kml": file(KML), "b.kml": other })), want);
  assert.deepEqual(readPlaces(zipSync({ "maps/first.kml": file(KML), "z.kml": other })), want);
});
