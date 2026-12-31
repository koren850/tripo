// The drawn map (web/src/map/): its styles, and saving an area for offline use, with the network and the browser's cache
// replaced by stand-ins. Nothing is fetched.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { OFFLINE, TILE_HOST } from "../../lib/geo.ts";

// The app's files leave out ".ts" (Vite adds it). A new copy of offline.ts ("offline.ts?fresh") gets new copies of the files
// beside it too, which are the ones that remember something.
registerHooks({
  resolve: (name, from, next) => {
    const query = from.parentURL?.includes("/web/src/map/") ? new URL(from.parentURL).search : "";
    return next(/^\.\/\w+$/.test(name) ? `${name}.ts${query}` : name, from);
  },
});

/* ---------- stand-ins ---------- */
const stores = new Map();
const ORIGIN = "https://trip.example";
const abs = (k) => new URL(typeof k === "string" ? k : k.url, ORIGIN).href;
const cache = (m) => ({
  match: async (k) => m.get(abs(k))?.clone(),
  put: async (k, r) => {
    m.set(abs(k), r);
  },
  keys: async () => [...m.keys()].map((url) => ({ url })),
  delete: async (k) => m.delete(abs(k)),
});
globalThis.caches = {
  open: async (n) => {
    if (!stores.has(n)) stores.set(n, new Map());
    return cache(stores.get(n));
  },
  has: async (n) => stores.has(n),
  delete: async (n) => stores.delete(n),
  match: async (k, { cacheName }) => stores.get(cacheName)?.get(abs(k))?.clone(),
};
// The waits between two tries (1 and 5 seconds) take no time here.
const later = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...rest) => later(f, ms === 1000 || ms === 5000 ? 1 : ms, ...rest);
let now = 0;
let most = 0;
let asked = [];
let answer;
const TILES = `${TILE_HOST}/planet/v1/{z}/{x}/{y}.pbf`;
globalThis.fetch = async (url, { signal } = {}) => {
  asked.push(url);
  most = Math.max(most, ++now);
  try {
    await new Promise((ok, no) => {
      const t = setTimeout(ok, 1);
      signal?.addEventListener("abort", () => {
        clearTimeout(t);
        no(signal.reason);
      });
      if (signal?.aborted) no(signal.reason);
    });
    return (
      (await answer?.(url)) ??
      (url === `${TILE_HOST}/planet` ? Response.json({ tiles: [TILES] }) : new Response(new Uint8Array(1000)))
    );
  } finally {
    now--;
  }
};
const reset = (f) => {
  stores.clear();
  asked = [];
  most = 0;
  answer = f;
};

const { SOURCE, GROUND } = await import("../../web/src/map/source.ts");
const { FONTS } = await import("../../web/src/map/provider.ts");
const {
  SaveError,
  areaTiles,
  covers,
  letterBlocks,
  mapFile,
  planAreas,
  removeMap,
  saveArea,
  savedMap,
  scanTile,
  setMapTrip,
} = await import("../../web/src/map/offline.ts");
const CITY = [
  [48.185, 16.335],
  [48.235, 16.41],
];
const area = (bounds = CITY) => planAreas([], { offline: { bounds } })[0];

/* ---------- styles ---------- */
const lum = (hex) => {
  const c = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test("every style is valid, and asks nobody but tm://", () => {
  for (const dark of [false, true])
    for (const topo of [false, true]) {
      const s = SOURCE.style(dark, topo, "he");
      const name = `dark ${dark}, topo ${topo}`;
      assert.deepEqual(
        validateStyleMin(s).map((e) => e.message),
        [],
        name,
      );
      const { attribution, ...source } = s.sources.openmaptiles;
      assert.ok(!/https?:/.test(JSON.stringify({ ...s, metadata: null, sources: source })), name);
      assert.deepEqual(Object.keys(s.sources), ["openmaptiles"]);
      assert.ok(s.layers.every((l) => l.type !== "fill-extrusion" && l.type !== "raster"));
      for (const l of s.layers)
        for (const f of l.layout?.["text-font"] || []) assert.ok(FONTS.includes(f), `${l.id}: ${f}`);
      assert.equal(
        s.layers.some((l) => l.id === "tm-peaks"),
        topo,
      );
    }
});
test("names: the reader's language, then Latin, then the local one", () => {
  const f = SOURCE.style(false, false, "he").layers.find((l) => l.id === "label_city").layout["text-field"];
  assert.deepEqual(f, ["coalesce", ["get", "name:he"], ["get", "name:latin"], ["get", "name"]]);
  // the tiles know no regions: a trip in Brazil's Portuguese gets the Portuguese names
  const br = SOURCE.style(false, false, "pt-BR").layers.find((l) => l.id === "label_city").layout["text-field"];
  assert.deepEqual(br[1], ["get", "name:pt"]);
});
test("dark: every label can be read on the ground", () => {
  const s = SOURCE.style(true, true, "en");
  assert.equal(s.layers.find((l) => l.id === "background").paint["background-color"], GROUND.dark);
  for (const l of s.layers.filter((l) => l.type === "symbol" && l.id !== "place_continent")) {
    assert.ok(contrast(l.paint["text-color"], GROUND.dark) >= 4.5, `${l.id} on the ground`);
    assert.ok(contrast(l.paint["text-color"], l.paint["text-halo-color"]) >= 4.5, `${l.id} on its halo`);
  }
});
test("dark: water is blue, parks are green, the ground is grey, and streets stand out", () => {
  const { layers } = SOURCE.style(true, false, "en");
  const at = (id) => layers.findIndex((l) => l.id === id);
  const color = (id) => layers[at(id)].paint["fill-color"] ?? layers[at(id)].paint["line-color"];
  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [r, g, b] = rgb(GROUND.dark);
  assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 8, "the ground has no colour");
  const greens = ["landcover_wood", "tm-green-landcover", "tm-green-landuse"];
  for (const id of ["water", "waterway"]) {
    const c = rgb(color(id));
    assert.ok(c[2] >= c[1] + 30 && c[1] > c[0], `${id}: ${c}`);
  }
  for (const id of greens) {
    const c = rgb(color(id));
    assert.ok(c[1] >= c[0] + 30 && c[1] >= c[2] + 15, `${id}: ${c}`);
  }
  // a river through a reserve stays blue
  for (const id of ["park", ...greens]) assert.ok(at(id) >= 0 && at(id) < at("water"), id);
  // the larger a street, the lighter
  const streets = ["highway_minor", "highway_major_inner", "highway_motorway_inner"].map((id) =>
    contrast(color(id), GROUND.dark),
  );
  assert.ok(streets[0] >= 1.9 && streets[1] > streets[0] + 1 && streets[2] > streets[1] + 1, String(streets));
  for (const l of layers.filter((l) => l.type === "symbol" && l.id !== "place_continent"))
    for (const id of ["water", ...greens])
      assert.ok(contrast(l.paint["text-color"], color(id)) >= 4.5, `${l.id} on ${id}`);
});
test("light: the map is quiet, and every label can be read on the ground", () => {
  const { layers } = SOURCE.style(false, true, "en");
  assert.equal(layers.find((l) => l.id === "background").paint["background-color"], GROUND.light);
  for (const l of layers.filter((l) => l.type === "symbol" && l.paint?.["text-color"]))
    for (const under of [GROUND.light, l.paint["text-halo-color"]])
      assert.ok(under === "#fff" || contrast(l.paint["text-color"], under) >= 4.5, `${l.id} on ${under}`);
  // no colour of an area or a road is as strong as that of a pin
  for (const l of layers.filter((l) => /^(fill|line)$/.test(l.type) && l.id !== "tm-paths")) {
    const color = l.paint["fill-color"] ?? l.paint["line-color"];
    assert.match(color, /^#[0-9a-f]{6}$/, l.id);
    const c = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    assert.ok(Math.max(...c) - Math.min(...c) <= 32, `${l.id}: ${color}`);
  }
  // shops and stops only from close up
  for (const l of layers.filter((l) => l.id.startsWith("poi"))) assert.ok(l.minzoom >= 15, l.id);
});
test("the credits link to all three", () => {
  for (const u of ["openfreemap.org", "openmaptiles.org", "openstreetmap.org/copyright"])
    assert.ok(SOURCE.attribution.includes(u));
});

/* ---------- letters ---------- */
const blocks = (text) => {
  const s = new Set();
  letterBlocks(text, s);
  return [...s].sort((a, b) => a - b);
};
test("letters: Arabic brings its joined shapes; scripts the phone draws itself bring nothing", () => {
  assert.deepEqual(blocks("Wien"), [0]);
  assert.deepEqual(blocks("שלום"), [5]);
  assert.deepEqual(blocks("شارع"), [6, 0xfb, 0xfe]);
  assert.deepEqual(blocks("東京 서울 दिल्ली"), [0]); // the space
});
const varint = (n) => {
  const o = [];
  do {
    o.push((n & 127) | (n > 127 ? 128 : 0));
    n = Math.floor(n / 128);
  } while (n);
  return o;
};
const part = (no, bytes) => [...varint(no * 8 + 2), ...varint(bytes.length), ...bytes];
const str = (s) => [...new TextEncoder().encode(s)];
/** A vector tile with one layer and one feature that has these tags. */
const tile = (tags) => {
  const k = Object.keys(tags);
  return new Uint8Array(
    part(3, [
      ...part(1, str("place")),
      ...part(
        2,
        part(
          2,
          k.flatMap((_, i) => [i, i]),
        ),
      ),
      ...k.flatMap((x) => part(3, str(x))),
      ...k.flatMap((x) => part(4, part(1, str(tags[x])))),
    ]),
  ).buffer;
};
test("letters: only of the names that are shown", () => {
  const s = new Set();
  const t = tile({ name: "Wien", "name:ru": "Вена", "name:he": "וינה", "name:ar": "فيينا" });
  scanTile(t, s, "he");
  assert.deepEqual([...s].sort(), [0, 5]);
  scanTile(t, s, "ru-RU");
  assert.deepEqual([...s].sort(), [0, 4, 5]);
});

/* ---------- areas ---------- */
test("areas: zooms 8 to 14, inside the limits, one tile more all round below 14", () => {
  const tiles = areaTiles(CITY);
  const a = area();
  assert.equal(a.tiles, tiles.length);
  assert.equal(new Set(tiles.map(String)).size, tiles.length);
  assert.deepEqual([...new Set(tiles.map((t) => t[0]))], [8, 9, 10, 11, 12, 13, 14]);
  assert.ok(a.estBytes > 5e6 && a.estBytes < OFFLINE.maxBytes);
  assert.ok(
    area([
      [44, 8],
      [48, 16],
    ]).tiles > OFFLINE.maxTiles,
  );
});
test("areas: without a setting, a box around the places; none without places", () => {
  assert.deepEqual(planAreas([], {}), []);
  const [a] = planAreas(
    [
      { lat: 48.2, lng: 16.3 },
      { lat: null, lng: null },
      { lat: 48.22, lng: 16.4 },
    ],
    {},
  );
  assert.ok(
    covers(
      { bounds: a.bounds },
      {
        bounds: [
          [48.2, 16.3],
          [48.22, 16.4],
        ],
      },
    ) && a.tiles < 200,
  );
});

/* ---------- saving ---------- */
test("save: everything, at most 4 at once, into this trip's cache only; reading then needs no network", async () => {
  reset();
  setMapTrip("aaa");
  await mapFile("t/8/1/1");
  assert.equal(stores.size, 0, "looking saves nothing");
  asked = [];
  most = 0;
  const seen = [];
  await saveArea(area(), (p) => seen.push(p));
  assert.ok(most <= 4, `${most} at once`);
  assert.deepEqual([...stores.keys()], ["tm-map-aaa"]);
  assert.ok(![...stores.get("tm-map-aaa").keys()].some((k) => k.includes("v1")), "no version in the cache's addresses");
  const s = await savedMap();
  assert.equal(s.state, "saved");
  assert.equal(s.full, true);
  assert.equal(seen.at(-1).done, seen.at(-1).total);
  answer = () => {
    throw new TypeError("offline");
  };
  await mapFile(`t/${areaTiles(CITY).at(-1).join("/")}`);
  await mapFile("font/Noto Sans Regular/0-255");
  await mapFile("sprite/ofm@2x.png");
  await assert.rejects(mapFile("t/14/0/0"));
  setMapTrip("bbb");
  assert.equal(await savedMap(), null);
  await removeMap("aaa");
  assert.equal(stores.size, 0);
});
test("save: works in a browser that has no Response.json (Safari before 17)", async () => {
  const { json } = Response;
  reset((u) => (u === `${TILE_HOST}/planet` ? new Response(JSON.stringify({ tiles: [TILES] })) : null));
  delete Response.json;
  try {
    setMapTrip("aaa");
    await saveArea(area());
  } finally {
    Response.json = json;
  }
  assert.equal((await savedMap()).state, "saved");
});
test("a map that an older version of the app saved is still found and read", async () => {
  reset(() => {
    throw new TypeError("offline");
  });
  setMapTrip("aaa");
  const old = { state: "saved", bounds: CITY, tiles: 60, bytes: 9_000_000, full: true, at: 1_800_000_000_000 };
  const kept = await caches.open("tm-map-aaa");
  await kept.put("/__map/saved", new Response(JSON.stringify(old)));
  await kept.put("/__map/ofm/t/14/1/2", new Response(new Uint8Array(7)));
  assert.deepEqual(await savedMap(), old);
  assert.equal((await mapFile("t/14/1/2")).byteLength, 7);
  assert.ok(covers(await savedMap(), area()));
});
test("save: stopped half-way, it goes on where it was", async () => {
  reset();
  setMapTrip("aaa");
  const stop = new AbortController();
  await assert.rejects(
    saveArea(
      area(),
      (p) => {
        if (p.done === 50) stop.abort();
      },
      stop.signal,
    ),
    { name: "AbortError" },
  );
  assert.equal((await savedMap()).state, "partial");
  const had = new Set(asked);
  asked = [];
  const kept = stores.get("tm-map-aaa").size - 1;
  assert.ok(kept >= 46);
  await saveArea(area());
  assert.ok(asked.filter((u) => had.has(u)).length <= 5, "only what was under way is asked for again"); // 4, and the tile address
  assert.equal((await savedMap()).state, "saved");
});
test("save: a lost connection keeps the part; letters the host has no file for are no reason to stop", async () => {
  reset((u) => {
    if (u.includes("/v1/14/")) throw new TypeError("offline");
  });
  setMapTrip("aaa");
  await assert.rejects(saveArea(area()), (e) => e instanceof SaveError && e.code === "offline");
  assert.equal((await savedMap()).state, "partial");
  answer = (u) => (u.includes("/fonts/") && u.includes("Italic") ? new Response("", { status: 404 }) : null);
  await saveArea(area());
  assert.equal((await savedMap()).state, "saved");
});
for (const [name, no] of [
  ["every tile is refused (403)", (u) => (u.includes("/v1/") ? 403 : 0)],
  ["every tile is missing (404)", (u) => (u.includes("/v1/") ? 404 : 0)],
  ["one tile is missing (404)", (u) => (u.endsWith(`/v1/${areaTiles(CITY).at(-1).join("/")}.pbf`) ? 404 : 0)],
  ["the tile address is refused (403)", (u) => (u === `${TILE_HOST}/planet` ? 403 : 0)],
  ["an icon file is missing (404)", (u) => (u.includes("/sprites/") && u.endsWith("@2x.png") ? 404 : 0)],
  ["the letters are refused (403)", (u) => (u.includes("/fonts/") ? 403 : 0)],
])
  test(`save: never "saved" when ${name}`, async () => {
    // A new copy of the module, which doesn't know the tile address yet.
    const m = await import(`../../web/src/map/offline.ts?${encodeURIComponent(name)}`);
    let hits = 0;
    reset((u) => {
      const status = no(u);
      if (!status) return null;
      hits++;
      return new Response("", { status });
    });
    m.setMapTrip("aaa");
    await assert.rejects(
      m.saveArea(area()),
      (e) => e instanceof m.SaveError && ["refused", "offline"].includes(e.code),
    );
    assert.ok(hits > 0, "the stand-in refused something");
    assert.equal((await m.savedMap()).state, "partial");
    answer = undefined;
    await m.saveArea(area());
    assert.equal((await m.savedMap()).state, "saved");
  });
test("without setMapTrip nothing is saved or read back; two trips never share a map", async () => {
  const m = await import("../../web/src/map/offline.ts?notrip");
  reset();
  await assert.rejects(m.saveArea(area()), { code: "unsupported" });
  assert.deepEqual(asked, []);
  assert.equal(await m.savedMap(), null);
  await m.removeMap();
  assert.equal((await m.mapFile("t/8/1/1")).byteLength, 1000);
  assert.equal(stores.size, 0);
  const far = [
    [41.88, 12.44],
    [41.92, 12.5],
  ];
  const at = (b) => `t/${areaTiles(b).at(-1).join("/")}`;
  m.setMapTrip("aaa");
  await m.saveArea(area());
  m.setMapTrip("bbb");
  await m.saveArea(area(far));
  answer = () => {
    throw new TypeError("offline");
  };
  await m.mapFile(at(far));
  await assert.rejects(m.mapFile(at(CITY)));
  m.setMapTrip("aaa");
  await m.mapFile(at(CITY));
  assert.equal((await m.savedMap()).state, "saved");
  await m.removeMap();
  assert.deepEqual([...stores.keys()], ["tm-map-bbb"]);
});
test("save: never over 50 MB; the middle first, and it says that the edges are missing", async () => {
  reset((u) => (/\/v1\/14\//.test(u) ? new Response(new Uint8Array(600_000)) : null));
  setMapTrip("aaa");
  await saveArea(
    area([
      [48.1, 16.2],
      [48.3, 16.5],
    ]),
  );
  const s = await savedMap();
  assert.equal(s.full, false);
  assert.ok(s.bytes < OFFLINE.maxBytes && s.bytes > 35e6, `${s.bytes}`);
});
test("save: too big an area is refused before any request", async () => {
  reset();
  await assert.rejects(
    saveArea(
      area([
        [44, 8],
        [48, 16],
      ]),
    ),
    { code: "too_big" },
  );
  assert.deepEqual(asked, []);
});
test("save: a network that answers with a page of its own (200): no map file, so nothing of it is kept", async () => {
  reset((u) =>
    u.includes("/v1/14/") ? new Response("<h1>Welcome</h1>", { headers: { "content-type": "text/html" } }) : null,
  );
  setMapTrip("aaa");
  await assert.rejects(saveArea(area()), { code: "refused" });
  assert.ok(![...stores.get("tm-map-aaa").keys()].some((k) => k.includes("/t/14/")));
  await assert.rejects(mapFile(`t/${areaTiles(CITY).at(-1).join("/")}`));
});
test("save: the map is removed meanwhile, by another tab or by signing out: it ends, and brings nothing back", async () => {
  reset();
  setMapTrip("aaa");
  const all = areaTiles(CITY).length;
  await assert.rejects(
    saveArea(area(), (p) => {
      if (p.done === 50) stores.delete("tm-map-aaa");
    }),
    { code: "removed" },
  );
  assert.equal(stores.size, 0);
  assert.ok(asked.length < 100 && all > 100, `${asked.length} of ${all}`);
});
test("save: another area, broken off at its start: the size is that of all that is still on the phone", async () => {
  reset();
  setMapTrip("aaa");
  await saveArea(area());
  const { bytes } = await savedMap();
  answer = () => {
    throw new TypeError("offline");
  };
  await assert.rejects(
    saveArea(
      area([
        [41.88, 12.44],
        [41.92, 12.5],
      ]),
    ),
    { code: "offline" },
  );
  const s = await savedMap();
  assert.equal(s.state, "partial");
  assert.ok(s.bytes >= bytes, `${s.bytes} of ${bytes}`);
  await mapFile(`t/${areaTiles(CITY).at(-1).join("/")}`);
});
test("save: another area replaces the old one", async () => {
  reset();
  setMapTrip("aaa");
  await saveArea(area());
  const far = [
    [41.88, 12.44],
    [41.92, 12.5],
  ];
  await saveArea(area(far));
  const left = [...stores.get("tm-map-aaa").keys()].filter((k) => k.includes("/t/"));
  assert.equal(left.length, areaTiles(far).length);
  assert.ok(!covers(await savedMap(), area()));
});

test("the tile address is asked for once, and a tile that is no longer needed doesn't cancel it for the others", async () => {
  // a new copy of the module, which doesn't know the address yet
  const fresh = await import("../../web/src/map/offline.ts?fresh");
  reset();
  const gone = new AbortController();
  const first = fresh.mapFile("t/14/1/1", gone.signal);
  const second = fresh.mapFile("t/14/1/2");
  gone.abort();
  await assert.rejects(first);
  assert.equal((await second).byteLength, 1000);
  assert.equal(asked.filter((u) => u === `${TILE_HOST}/planet`).length, 1);
});
