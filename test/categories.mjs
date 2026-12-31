// Categories, sub-categories, quick filters and search help.   test/local.sh categories
import { done, get, more, must, ok, open, sampleTrip } from "./helpers.mjs";

const t = await sampleTrip();
for (const [id, d] of [
  [
    "t-ramen",
    {
      name: "Test Ramen",
      cat: "food",
      sub: "asian",
      lat: 38.784,
      lng: -9.12,
      tags: ["ramen", "indoor"],
      for: ["anna"],
      veg: "ok",
      vegDish: "Tofu ramen",
    },
  ],
  [
    "t-duck",
    {
      name: "Test Duck House",
      cat: "food",
      sub: "local",
      lat: 38.785,
      lng: -9.121,
      tags: ["duck"],
      for: ["mia"],
      veg: "no",
    },
  ],
  [
    "t-veg",
    {
      name: "Test Veggie",
      cat: "food",
      sub: "veggie",
      lat: 38.786,
      lng: -9.119,
      tags: ["vegetarian"],
      for: ["ben"],
      veg: "great",
    },
  ],
  [
    "t-market",
    {
      name: "Test Xmas Market",
      cat: "market",
      sub: "xmas",
      lat: 38.787,
      lng: -9.12,
      tags: ["christmas", "free", "outdoor"],
      for: ["ben", "anna"],
    },
  ],
  [
    "t-surf",
    { name: "Test Surf School", cat: "surf", sub: "lessons", lat: 38.789, lng: -9.117, tags: ["surf"], for: ["ben"] },
  ],
  [
    "t-museum",
    { name: "Test Museum", cat: "museum", sub: "galleries", lat: 38.788, lng: -9.118, tags: ["art"], for: ["ben"] },
  ],
])
  await t.api(t.owner, "PUT", `doc/places/${id}`, { ...d, by: "assistant" });
await t.api(t.owner, "PUT", "doc/places/t-gone", {
  name: "Test Gone",
  cat: "sight",
  sub: "gone",
  lat: 38.71,
  lng: -9.13,
});
const K = await open(t, "anna", { model: "iPhone 15" });
/** The parts of a line with dots between them ("Sights · Landmarks · 5 min walk"). */
const parts = (sel) => K.texts(`${sel} .what .dotted`);
const onCard = await parts('[data-id="t-gone"]');
await K.openPlace("t-gone");
const onPage = await parts("#app .sheet");
ok(
  "a sub-category that the trip no longer has leaves no empty part, on the card or the page",
  onPage.length > 0 && [...onCard, ...onPage].every(Boolean),
  JSON.stringify([onCard, onPage]),
);
await K.toList();
const cat = (re) => K.clickText("#chips .chip", re);
const filter = (re) => K.clickText("#fpanel .chip", re);
const title = () => K.text(".sheet h2");
/** Whether the list soon has all of these and none of those. */
const lists = (yes, no) =>
  K.until(
    ([yes, no]) => {
      const ids = [...document.querySelectorAll("#scroll .card")].map((x) => /** @type {any} */ (x).dataset.id);
      return yes.every((i) => ids.includes(i)) && !no.some((i) => ids.includes(i));
    },
    [yes, no],
  );

const cats = await K.texts("#chips .chip");
ok(
  "“Museums & art”, “Experiences” and the trip's own category have chips",
  [/Museums & art/, /Experiences/, /Surfing/].every((re) => cats.some((x) => re.test(x))),
  cats.join(" | "),
);
await cat(/^Surfing/);
ok(
  "the trip's own category has its sub-categories and colour",
  await K.until(
    () =>
      [...document.querySelectorAll("#subchips .chip")].some((x) => /Lessons/.test(x.textContent)) &&
      getComputedStyle(document.querySelector('[data-id="t-surf"] .cat i')).backgroundColor === "rgb(28, 126, 214)",
  ),
);
await cat(/^All/);
ok(
  "a bad category setting is refused",
  (await K.api("PATCH", "doc/trip/config", { categories: { surf: { icon: "rocket" } } })).body.error ===
    "invalid_config",
);
await cat(/^Food/);
ok(
  "opening Food shows its sub-categories",
  await K.until(() => {
    const s = [...document.querySelectorAll("#subchips .chip")].map((x) => x.textContent);
    return s.some((x) => /Asian/.test(x)) && s.some((x) => /Local food/.test(x));
  }),
);
await K.click('#subchips [data-sub="asian"]');
ok("Asian shows only Asian places", await lists(["t-ramen"], ["t-duck"]));
ok(
  "the list title says Food · Asian; the cards don't repeat it",
  /Food · Asian/.test(await title()) && !/Asian/.test(await K.text('[data-id="t-ramen"] .meta.what')),
  await title(),
);
// quick filters
await K.click("#fOpen");
ok("the filter button opens the panel", await K.has("#fpanel"));
await filter(/Vegetarian/);
await K.click("#subchips .chip"); // back to all Food
ok("Vegetarian hides meat-only places", await lists(["t-veg", "t-ramen"], ["t-duck"]));
ok(
  "an active filter shows as a removable pill, and in the button's count",
  (await K.texts("#subchips .pill")).some((x) => /Vegetarian/.test(x)) && (await K.text("#fOpen .fn")) === "1",
);
await K.click("#subchips .pill");
ok("tapping the pill removes the filter", await lists(["t-duck"], []));
await filter(/^Ben$/);
ok("“Good for Ben” shows Ben's places", await lists(["t-veg"], ["t-duck"]));
await filter(/^Ben$/);
await cat(/^All/);
await filter(/Christmas/);
ok("🎄 Christmas finds places across categories", await lists(["t-market"], ["t-ramen"]));
await filter(/Christmas/);
await lists(["t-duck"], []);
// the place page
await K.openPlace("t-duck");
ok("a meat-only place warns vegetarians", await K.says(".vegline", "Not for vegetarians"));
ok("it says who it's good for, by the name they have now", await K.says(".b-for", "Good for Mia"));
await t.api(t.owner, "PATCH", "people/mia", { name: "Mia B" });
// names come at the next start
await K.toList();
await K.p.reload();
await K.loaded();
await K.openPlace("t-duck");
ok(
  "who a place is good for is shown by the new name after that person is renamed",
  await K.says(".b-for", "Good for Mia B"),
  await K.text(".b-for"),
);
await K.toList();
// search help
await K.click("#sOpen");
await K.has("#ideas");
ok("empty search shows ideas", (await K.texts("#ideas .chip")).length >= 8);
await K.p.fill("#tq", "asia");
await K.has("#jump");
ok(
  "typing a category name offers to open it",
  (await K.texts("#jump .chip")).some((x) => /Asian · Food/.test(x)),
);
await K.click("#jump .chip");
ok("the offer for a typed category name opens Food › Asian", await K.says(".sheet h2", "Food · Asian"));
await K.click("#sOpen");
await K.p.fill("#tq", "tofu");
ok(
  "search finds the vegetarian dish",
  await K.until(() => /** @type {any} */ (document.querySelector("#scroll .card"))?.dataset.id === "t-ramen"),
);
await K.click("#tqx");
// form
await K.openPlace("t-ramen");
await K.click("#edit");
await K.has("#f-sub");
await more(K);
ok(
  "the form has sub-category, good-for and vegetarian fields",
  await K.p.evaluate(
    () =>
      /** @type {any} */ (document.querySelector("#f-sub")).value === "asian" &&
      !!document.querySelector("#f-for") &&
      /** @type {any} */ (document.querySelector("#f-veg")).value === "ok",
  ),
);
await K.p.selectOption("#f-sub", "quick");
await K.click("#f button[type=submit]");
await K.gone("#f");
let d;
for (let i = 0; i < 100 && d?.sub !== "quick"; i++) {
  d = (await get(t, "places", "t-ramen")).data;
  if (d.sub !== "quick") await K.p.waitForTimeout(100);
}
ok(
  "saving keeps the other fields",
  d.sub === "quick" && d.veg === "ok" && d.for?.includes("anna"),
  JSON.stringify({ sub: d.sub, veg: d.veg, for: d.for }),
);
// Russian
await K.api("POST", "me", { lang: "ru" });
await K.p.reload();
await K.until(() => document.documentElement.lang === "ru" && document.querySelectorAll("#scroll .card").length > 0);
await cat(/Еда/);
ok(
  "sub-categories are translated (Russian)",
  await K.until(() =>
    [...document.querySelectorAll("#subchips .chip")].some((x) => /Местная кухня/.test(x.textContent)),
  ),
  (await K.texts("#subchips .chip")).join(" | "),
);
// the trip's own names of categories and sub-categories, also those with accents
must(
  await K.api("PATCH", "doc/trip/config", {
    categories: {
      lookouts: {
        name: "Miradouros",
        icon: "sun",
        subs: [["cafe", "Cafés", "in"]],
        tr: { ru: { name: "Чай с видом", subs: { cafe: "Свои кофейни" } } },
      },
      plain: { name: "Zebra spots", icon: "sun" },
    },
  }),
);
await K.api("PUT", "doc/places/t-tea", { name: "Test Tea", cat: "lookouts", sub: "cafe", lat: 38.79, lng: -9.118 });
await K.click("#sOpen");
for (const [typed, offered] of [
  ["чай", "Чай с видом"],
  ["свои", "Свои кофейни · Чай с видом"],
  ["cafés", "Свои кофейни · Чай с видом"],
  ["zebra", "Zebra spots"],
]) {
  await K.p.fill("#tq", typed);
  ok(`“${typed}” offers to open “${offered}”`, await K.says("#jump", offered, 3000), await K.text("#jump"));
}
await K.click("#tqx");
await cat(/Чай с видом/);
ok(
  "a sub-category has the trip's own name for it on its chip",
  await K.says("#subchips", "Свои кофейни", 3000),
  await K.text("#subchips"),
);
await K.openPlace("t-tea");
await K.click("#edit");
await more(K);
ok("… and in the form", (await K.text("#f-sub")).includes("Свои кофейни"), await K.text("#f-sub"));
await K.click("#back");
// every category has a colour, and selected chips stay readable in light and dark mode
const missing = await K.p.evaluate(() =>
  [...document.querySelectorAll("#chips .chip")]
    .map((x) => /** @type {any} */ (x).style.getPropertyValue("--cc"))
    .filter((v) => v.startsWith("var(--c-"))
    .map((v) => v.slice(4, -1))
    .filter((v) => !getComputedStyle(document.documentElement).getPropertyValue(v).trim()),
);
ok("every category has a colour", !missing.length, missing.join());
await K.p.addStyleTag({ content: "*,*::before{transition:none!important}" }); // measure the colours a chip ends at
await cat(/Музеи/);
if (!(await K.count("#fpanel"))) await K.click("#fOpen");
await filter(/Вегетариан/);
for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
  await K.p.emulateMedia({ colorScheme });
  const read = () =>
    K.p.evaluate(() => {
      const lum = (c) => {
        const m = c
          .match(/[\d.]+/g)
          .slice(0, 3)
          .map(Number)
          .map((v) => {
            v /= 255;
            return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
          });
        return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2];
      };
      const ratio = (a, b) => {
        const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
        return (x + 0.05) / (y + 0.05);
      };
      return [...document.querySelectorAll('.chip[aria-pressed="true"]')].map((el) => {
        const s = getComputedStyle(el);
        const mark = getComputedStyle(el, "::before"); // the ground of a chip in the bar and of a day
        const ground = mark.content === "none" ? s.backgroundColor : mark.backgroundColor;
        // (without any ground, its text would be measured against black)
        const solid = !/^rgba\(.*, 0\)$/.test(ground);
        return { text: el.textContent.trim().slice(0, 20), ratio: solid ? +ratio(ground, s.color).toFixed(1) : 0 };
      });
    });
  const chips = await read();
  ok(
    `selected chips are readable in ${colorScheme} mode`,
    chips.length >= 3 && chips.every((c) => c.ratio >= 3),
    chips.map((c) => `${c.text}:${c.ratio}`).join(" | "),
  );
}
await done();
