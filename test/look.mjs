// A trip of real size: about 265 places, most of them in one city, day trips far from it, and languages that the trip has
// translated only in part. What the map shows first, one line under a name, no English left over, photos in the history.
//   test/local.sh look                       the checks
//   SHOTS=<folder> test/local.sh look        also pictures of the main screens (390 and 1280 px, light and dark, three languages)
import { readFileSync, mkdirSync } from "node:fs";
import {
  must,
  device,
  done,
  emptyTrip,
  invite,
  mapDrawn,
  ok,
  open,
  press,
  sampleTrip,
  sleep,
  until,
} from "./helpers.mjs";
import { photoId } from "./fixtures/sample.mjs";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
let seed = 9;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const bell = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
const CATS = [
  ["food", "local"],
  ["sweets", "coffee"],
  ["sight", "landmarks"],
  ["museum", "museums"],
  ["shopping", ""],
  ["hidden", "gardens"],
];
const place = (id, i, lat, lng) => [
  id,
  {
    name: `Exemplo ${id}`,
    cat: CATS[i % 6][0],
    ...(CATS[i % 6][1] ? { sub: CATS[i % 6][1] } : {}),
    lat: +lat.toFixed(5),
    lng: +lng.toFixed(5),
    about: "A made-up place for the tests.",
    rating: 3.5 + (i % 15) / 10,
    tr: { he: { name: `מקום לדוגמה ${i + 1}`, about: "מקום מומצא לבדיקות." } },
  },
];
const city = Array.from({ length: 118 }, (_, i) =>
  place(`city-${i}`, i, 38.7125 + bell() * 0.03, -9.137 + bell() * 0.04),
);
const trips = [
  [39.36, -9.16],
  [38.52, -8.89],
  [39.6, -8.41],
].flatMap(([lat, lng], k) =>
  Array.from({ length: 8 }, (_, i) => place(`far-${k}-${i}`, i, lat + bell() * 0.03, lng + bell() * 0.03)),
);
const t = await sampleTrip("Big trip", [...city, ...trips]);
must(
  await t.api(t.owner, "PATCH", "doc/trip/config", {
    bounds: [
      [38.35, -9.6],
      [39.8, -8.2],
    ],
  }),
);

/* languages: Russian as an older trip has it, half of today's texts; Hebrew with nothing but its name and two texts of its own */
const ru = json("../translations/ru.json").strings;
const gone = Object.keys(ru).filter((k, i) => i % 2 || ["Trip info", "Directions", "We’ve been here"].includes(k));
for (let i = 0; i < gone.length; i += 300)
  must(
    await t.api(t.owner, "POST", "admin/strings", {
      lang: "ru",
      strings: Object.fromEntries(gone.slice(i, i + 300).map((k) => [k, ""])),
    }),
  );
must(
  await t.api(t.owner, "POST", "admin/strings", { lang: "he", name: "עברית", strings: { "Trip info": "הטיול שלנו" } }),
);
const person = async (name, lang) =>
  must(await t.api(t.owner, "POST", "people", { name, role: "editor", lang })).person.id;
const noa = await person("Noa", "he");
const vera = await person("Vera", "ru");
must(await t.api(t.owner, "PATCH", "doc/places/our-flat", { guests: ["anna", "ben", noa] }));
const PHONE = { viewport: { width: 390, height: 844 } };
const WIDE = { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } };

/* ---------- the first look ---------- */
/** Which pins are on the free part of the map. */
const onScreen = (d, wide = false) =>
  d.p.evaluate(
    (w) =>
      /** @type {any} */ (window)
        .__pinPts()
        .filter((m) =>
          w
            ? m.x > 440 && m.x < innerWidth - 84 && m.y > 120 && m.y < innerHeight - 40
            : m.x > 20 && m.x < innerWidth - 66 && m.y > 106 && m.y < innerHeight / 2 - 80,
        )
        .map((m) => m.id),
    wide,
  );
const A = await open(t, "anna", PHONE);
const W = await open(t, "anna", WIDE);
for (const [name, d, wide] of /** @type {[string, any, boolean][]} */ ([
  ["phone", A, false],
  ["laptop", W, true],
])) {
  await sleep(1200);
  const all = await d.p.evaluate(() => /** @type {any} */ (window).__pinPts().length);
  const on = await onScreen(d, wide);
  const zoom = await d.p.evaluate(() => /** @type {any} */ (window).__map.getZoom());
  ok(
    `${name}: the first look shows where most of the trip is`,
    on.length > all / 2 - 1 && zoom >= 12,
    `${on.length} of ${all}, zoom ${zoom}`,
  );
  ok(
    `${name}: day trips are off the screen, one's own stay is on it`,
    !on.some((id) => id.startsWith("far-")) && (await d.count(".home.mine")) === 1,
  );
  await d.p.evaluate(() => {
    const m = /** @type {any} */ (window).__map;
    m.setZoom(m.getMinZoom(), { animate: false });
  });
  ok(
    `${name}: zooming out shows them all`,
    await until(async () => (await onScreen(d, wide)).filter((id) => id.startsWith("far-")).length >= (wide ? 24 : 16)),
    String((await onScreen(d, wide)).length),
  );
}
// The first places of a trip don't move a map that its person has moved already.
const empty = await emptyTrip({ name: "Empty trip", owner: "Olga" });
must(
  await empty.api(empty.owner, "PATCH", "doc/trip/config", {
    city: "Lisbon",
    center: { lat: 38.71, lng: -9.139 },
    bounds: [
      [38.35, -9.6],
      [39.8, -8.2],
    ],
  }),
);
const views = async (moves) => {
  const d = await open(empty, "owner", { ...PHONE, cards: 0 });
  await d.live();
  await d.has("#map.leaflet-container");
  await sleep(800);
  const at = () =>
    d.p.evaluate(() => {
      const m = /** @type {any} */ (window).__map;
      const c = m.getCenter();
      return [c.lat, c.lng, m.getZoom()].map((x) => x.toFixed(3)).join(" ");
    });
  const rest = () =>
    until(async () => {
      const a = await at();
      await sleep(700);
      return a === (await at());
    }); // the map stands still
  await rest();
  if (moves) {
    const was = await at();
    await d.p.mouse.move(190, 250);
    await d.p.mouse.wheel(0, -240);
    await until(async () => (await at()) !== was);
    await rest();
  }
  return { d, at, rest };
};
const still = await views(false);
const moved = await views(true);
const before = [await still.at(), await moved.at()];
must(
  await empty.api(empty.owner, "PUT", "doc/places/first", { name: "First place", cat: "sight", lat: 39.6, lng: -8.41 }),
);
ok("the first place arrives", (await still.d.loaded(1)) && (await moved.d.loaded(1)));
await until(async () => (await still.at()) !== before[0]);
await still.rest();
await moved.rest();
ok(
  "the map goes to the first place that arrives",
  (await still.at()) !== before[0],
  `${before[0]} → ${await still.at()}`,
);
ok(
  "the map stays where its person has moved it, also when the first place arrives",
  (await moved.at()) === before[1],
  `${before[1]} → ${await moved.at()}`,
);
await still.d.ctx.close();
await moved.d.ctx.close();

// Two bases far apart, more places at the other one: a person still starts at their own.
const twoBases = await sampleTrip("Two bases", [
  ...Array.from({ length: 180 }, (_, i) => place(`north-${i}`, i, 41.15 + bell() * 0.03, -8.62 + bell() * 0.04)),
]);
must(
  await twoBases.api(twoBases.owner, "PATCH", "doc/trip/config", {
    bounds: [
      [38.35, -9.6],
      [41.4, -8.2],
    ],
  }),
);
const B = await open(twoBases, "anna", PHONE);
await sleep(1200);
const near = await onScreen(B);
const closeUp = await B.p.evaluate(() => /** @type {any} */ (window).__map.getZoom());
ok(
  "a trip with two bases starts at one's own",
  near.length > 30 &&
    !near.some((id) => id.startsWith("north-")) &&
    closeUp >= 12 &&
    (await B.count(".home.mine")) === 1,
  `${near.length}, zoom ${closeUp}`,
);
await B.ctx.close();

// A trip made on /setup has no area yet: with its first place it starts there, and not with the whole world.
const bare = await emptyTrip({ name: "No area", owner: "Olga" });
must(
  await bare.api(bare.owner, "PUT", "doc/places/first", { name: "First place", cat: "sight", lat: 39.6, lng: -8.41 }),
);
const Z = await open(bare, "owner", { ...PHONE, cards: 1 });
ok(
  "a trip without an area starts at its places",
  await until(() =>
    Z.p.evaluate(() => {
      const m = /** @type {any} */ (window).__map;
      const c = m.getCenter();
      return m.getZoom() >= 13 && Math.abs(c.lat - 39.6) < 0.1 && Math.abs(c.lng + 8.41) < 0.1;
    }),
  ),
  await Z.p.evaluate(() => {
    const m = /** @type {any} */ (window).__map;
    return `${m.getCenter()} ${m.getZoom()}`;
  }),
);
await Z.click("#menuPeople");
await Z.has("#showCode");
ok(
  "a trip in one language: the app's others are under “Language”",
  (await Z.texts("#scroll h3")).includes("Language"),
  (await Z.texts("#scroll h3")).join(),
);
await Z.ctx.close();

/* ---------- one line under the name ---------- */
const lines = (d) =>
  d.p.evaluate(() =>
    [...document.querySelectorAll(".dtitle ~ .meta.what > *")].map((x) => {
      const r = x.getBoundingClientRect();
      return { mid: Math.round(r.top + r.height / 2), w: Math.round(r.width) };
    }),
  );
await A.openPlace("tasca");
await A.has(".meta.what .dotted");
let row = await lines(A);
ok(
  "category, sub-category and distance stand on one line",
  row.length === 3 && Math.max(...row.map((x) => x.mid)) - Math.min(...row.map((x) => x.mid)) <= 2,
  JSON.stringify(row),
);
await A.toList();
await A.click("#homeBtn");
await A.has(".staybox");
row = await lines(A);
ok(
  "“Where you stay” is as wide as its words",
  row.length >= 2 && row[1].w < 160 && Math.abs(row[0].mid - row[1].mid) <= 2,
  JSON.stringify(row),
);
await A.toList();

await A.openPlace("tasca");
await A.click("#edit");
await A.has("#f .formbar");
await sleep(500);
const tall = await A.p.evaluate(() => {
  const x = document.createElement("div");
  x.className = "toast";
  x.textContent = "A message";
  document.querySelector("#app")?.append(x);
  const h = x.getBoundingClientRect().height;
  x.remove();
  return h;
});
ok("a message over the form is as high as its words", tall < 60, `${tall} px`);
const B2 = await open(t, "ben", PHONE);
await A.live();
await B2.api("PATCH", "doc/places/city-1", { hours: "9-17" });
const news = await A.until(() => {
  const x = document.querySelector("#toast");
  return x && { h: x.getBoundingClientRect().height, text: x.textContent };
});
ok(
  "the news of someone else's change over the form is as high as its words",
  news && /Ben/.test(news.text) && news.h < 80,
  JSON.stringify(news),
);
await B2.ctx.close();
await A.toList();

/* ---------- photos in the history ---------- */
must(await t.api(t.owner, "PATCH", "doc/places/tasca", { imgs: [5, 6, 7].map((i) => `asset:${photoId(i)}`) }));
must(
  await t.api(t.owner, "PATCH", "doc/places/tasca", {
    imgs: [5, 8].map((i) => `asset:${photoId(i)}`),
    img: `asset:${photoId(9)}`,
  }),
);
await A.p.evaluate(() => /** @type {any} */ (document.querySelector("#adminBtn")).click());
await A.click("#at-history");
await A.has(".arow li");
const said = await A.texts(".arow li");
ok(
  "the history says what happened to the photos",
  said.some((x) => x.includes("3 photos added")) && said.some((x) => x.includes("1 photo added, 2 photos removed")),
  said.slice(0, 4).join(" | "),
);
ok("the history of the photos shows no ids", !said.join().includes("asset:"));

/* ---------- languages ---------- */
/** A phone of its own, whose requests for ready-made translations are counted. */
async function phoneOf(id, options) {
  const d = await device({ who: id, ...options });
  const packs = /** @type {string[]} */ ([]);
  d.trip = t;
  d.ctx.on("request", (r) => {
    const m = /\/assets\/(lang-\w+)\.json/.exec(r.url());
    if (m) packs.push(m[1]);
  });
  await press(d, await invite(t, id));
  await d.loaded();
  return { ...d, packs };
}
const V = await phoneOf(vera, { ...PHONE, worker: true });
await V.openPlace("tasca");
ok(
  "what the trip lacks in Russian comes from the app's own translation",
  await V.says(".actbar", ru.Directions),
  await V.text(".actbar"),
);
ok("only this language is fetched, once", V.packs.join() === "lang-ru", V.packs.join());
await until(() =>
  V.p.evaluate(
    async () => (await caches.keys()).some((k) => k.startsWith("tm-shell-")) && !!navigator.serviceWorker.controller,
  ),
);
const shell = await V.p.evaluate(async () =>
  (
    await (
      await caches.open(/** @type {string} */ ((await caches.keys()).find((k) => k.startsWith("tm-shell-"))))
    ).keys()
  ).map((r) => r.url),
);
ok("no translation is part of what every phone saves", shell.length > 20 && !shell.some((u) => u.includes("/lang")));
// What an update of the app leaves behind: the texts of the version before, one of them since corrected and one not there yet.
await V.p.evaluate(async () => {
  const c = await caches.open("tm-lang");
  const url = "/assets/lang-ru.json";
  const old = await (await c.match(url, { ignoreSearch: true }))?.json();
  old.Directions = "OLD TEXT";
  delete old["We’ve been here"];
  await c.delete(url, { ignoreSearch: true });
  await c.put(
    `${url}?v=before`,
    new Response(JSON.stringify(old), { headers: { "content-type": "application/json" } }),
  );
});
await V.toList();
await V.p.reload();
await V.loaded();
await V.openPlace("tasca");
ok(
  "after an update of the app its new texts arrive, through the service worker",
  (await V.says(".actbar", ru.Directions)) && (await V.says(".actbar", ru["We’ve been here"])),
  await V.text(".actbar"),
);
ok(
  "the new texts take the place of the old ones",
  (await V.p.evaluate(async () => (await (await caches.open("tm-lang")).keys()).map((r) => r.url))).filter(
    (u) => !u.endsWith("before"),
  ).length === 1,
);
await V.toList();
await V.ctx.setOffline(true);
await V.p.reload();
await V.loaded();
await V.openPlace("tasca");
ok("without a connection it is there too", await V.says(".actbar", ru.Directions), await V.text(".actbar"));
await V.ctx.close();

const N = await phoneOf(noa, PHONE);
ok(
  "Hebrew: right to left",
  await N.until(() => document.documentElement.dir === "rtl" && document.documentElement.lang === "he"),
);
await N.click("#tripBtn2");
ok("the trip's own words go before the app's", await N.says("h2", "הטיול שלנו"), await N.text("h2"));
ok("Hebrew: only its own texts are fetched", N.packs.join() === "lang-he", N.packs.join());
const L = await open(t, "anna", PHONE);
await W.click("#adminBtn");
await W.has("#at-area");
const size = (/** @type {string} */ x) => /\d+ MB/.exec(x)?.[0];
const sizes = async () => [size(await W.text("#at-area")), size(await W.text("#offBtn"))];
ok(
  "the settings and the button on the map name the same size",
  await until(async () => {
    const [a, b] = await sizes();
    return !!a && a === b;
  }),
  (await sizes()).join(" and "),
);
await W.click("#at-area");
const part = W.p.locator("#offsize");
const values = await part.locator("option").evaluateAll((all) => all.map((x) => /** @type {any} */ (x).value));
await part.selectOption(values.find((x) => /^\d+$/.test(x)));
const promised = size(await part.locator("option:checked").innerText());
await W.click("#areaSave");
ok(
  "the part that is chosen is as big as the panel then says",
  !!promised && (await W.says("#areaForm", `About ${promised}`)),
  `${promised}: ${await W.text("#areaForm")}`,
);
await W.toList();
await L.click("#adminBtn");
await L.click("#at-langs");
await L.click("#lang-ru");
ok(
  "the owner sees that nothing is missing",
  await L.says(".langs", "Everything is translated."),
  (await L.text(".langs")).slice(0, 200),
);

/** The screens, one after another: name, how to get there. */
const screens = /** @type {[string, (d: any) => Promise<any>][]} */ ([
  ["list", async () => {}],
  ["place", (d) => d.openPlace("tasca")],
  [
    "stay",
    async (d) => {
      await d.toList();
      await d.click("#homeBtn");
      await d.has(".staybox");
    },
  ],
  [
    "form",
    async (d) => {
      await d.toList();
      await d.openPlace("tasca");
      await d.click("#edit");
      await d.has("#f-name");
    },
  ],
  [
    "trip",
    async (d) => {
      await d.toList();
      await d.click("#tripBtn2");
      await d.has("#briefView");
    },
  ],
  [
    "people",
    async (d) => {
      await d.toList();
      await d.click("#menuPeople");
      await d.has(".people");
    },
  ],
  [
    "filters",
    async (d) => {
      await d.toList();
      await d.click("#fOpen");
    },
  ],
]);
const wide = (d) =>
  d.p.evaluate(() =>
    [...document.querySelectorAll("#scroll, #scroll *")]
      .filter((x) => {
        const r = x.getBoundingClientRect();
        const s = document.querySelector("#scroll")?.getBoundingClientRect();
        return (
          s &&
          r.width &&
          !x.closest(".chips, .gallery, .reels, .seg, .card .meta, svg, .vh") &&
          (r.left < s.left - 2 || r.right > s.right + 2)
        );
      })
      .map((x) => `${x.tagName}.${x.className}`)
      .slice(0, 3),
  );
await N.toList();
for (const [name, get] of screens.slice(0, 6)) {
  await get(N);
  await sleep(300);
  const out = await wide(N);
  ok(`Hebrew: nothing sticks out of the ${name} screen`, !out.length, out.join(" "));
}

await N.toList();
await N.click("#homeBtn");
await N.has(".staybox");
const order = await N.p.evaluate(() => {
  const text = document.querySelector(".dtitle")?.firstChild;
  const all = text?.textContent || "";
  const at = (/** @type {string} */ w) => {
    const r = document.createRange();
    const i = all.indexOf(w);
    r.setStart(/** @type {Node} */ (text), i);
    r.setEnd(/** @type {Node} */ (text), i + w.length);
    return r.getBoundingClientRect().left;
  };
  return all.includes("Airbnb") && all.includes("שלנו") ? at("Airbnb") - at("שלנו") : null;
});
ok(
  "Hebrew: a stay's title reads from the right, also when it starts with a Latin word",
  order !== null && order > 0,
  String(order),
);

if (process.env.SHOTS) {
  const dir = process.env.SHOTS;
  mkdirSync(dir, { recursive: true });
  const phones = [
    ["390", "en", A],
    ["390", "he", N],
    ["390", "ru", await open(t, vera, PHONE)],
    ["1280", "en", W],
    ["1280", "he", await open(t, noa, WIDE)],
    ["1280", "ru", await open(t, vera, WIDE)],
  ];
  const history = [
    "history",
    async (d) => {
      await d.toList();
      await d.click("#adminBtn");
      await d.click("#at-history");
      await d.click("#actFilter");
      await d.clickText(".seg button", /^Places$/);
      await d.until(
        () =>
          /photo added/.test(document.querySelector(".arow li")?.textContent || "") ||
          !!document.querySelectorAll(".arow li").length,
      );
    },
  ];
  for (const [size, lang, d] of /** @type {[string, string, any][]} */ (phones)) {
    await d.toList();
    await d.p.reload();
    await d.loaded();
    await mapDrawn(d, 30_000);
    await d.gone("#toast:not(:empty)", 8000);
    for (const colorScheme of lang === "ru" ? ["light"] : ["light", "dark"]) {
      await d.p.emulateMedia({ colorScheme });
      for (const [name, get] of /** @type {any[]} */ (lang === "en" ? [...screens, history] : screens)) {
        try {
          await d.toList();
          await get(d);
        } catch (e) {
          console.log(`${size} ${lang} ${name}: ${e}`);
        }
        await sleep(700);
        await d.p.screenshot({ path: `${dir}/${size}-${colorScheme}-${lang}-${name}.png` });
      }
      if (await d.count('#fOpen[aria-expanded="true"]')) await d.click("#fOpen");
      await d.toList();
    }
  }
}
await done();
