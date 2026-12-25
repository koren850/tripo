// Star ratings, crowd levels, top-rated sort and the "Not crowded" filter.   test/local.sh ratings
import { done, ok, open, sampleTrip } from "./helpers.mjs";

const t = await sampleTrip();
for (const [id, d] of [
  [
    "r-top",
    {
      name: "R Top Café",
      cat: "sweets",
      sub: "cakes",
      lat: 38.79,
      lng: -9.13,
      rating: 4.9,
      ratingCount: 2300,
      ratingSrc: "Google",
      crowd: "packed",
      crowdTimes: "Busiest 14–17; go at 9:00.",
      tr: { ru: { crowdTimes: "Больше всего людей 14–17; приходите в 9:00." } },
    },
  ],
  [
    "r-mid",
    {
      name: "R Mid Café",
      cat: "sweets",
      sub: "cakes",
      lat: 38.7851,
      lng: -9.1191,
      rating: 4.2,
      ratingCount: 120,
      ratingSrc: "Tripadvisor",
      crowd: "quiet",
      crowdTimes: "Rarely busy.",
    },
  ],
])
  await t.api(t.owner, "PUT", `doc/places/${id}`, { ...d, by: "assistant" });
const K = await open(t, "anna", { model: "iPhone 15" });
/** Whether, soon, both are listed and a comes before b. */
const before = (a, b) =>
  K.until(
    ([a, b]) => {
      const ids = [...document.querySelectorAll("#scroll .card")].map((x) => /** @type {any} */ (x).dataset.id);
      return ids.includes(a) && ids.includes(b) && ids.indexOf(a) < ids.indexOf(b);
    },
    [a, b],
  );
const card = await K.text('[data-id="r-top"]');
ok(
  "cards show the stars, and leave the crowds to the page",
  /\b4\.9\b/.test(card) && (await K.count('[data-id="r-top"] .stars svg')) === 1 && !/Packed/.test(card),
  card.slice(0, 80),
);
await K.clickText("#chips .chip", /^Cafés/);
ok("by default the nearer place comes first", await before("r-mid", "r-top"));
await K.click("#sortBtn");
ok("“top rated first” puts 4.9 before 4.2", await before("r-top", "r-mid"));
await K.p.reload();
await K.loaded(1);
await K.clickText("#chips .chip", /^Cafés/);
ok("the order is remembered", await before("r-top", "r-mid"));
await K.click("#fOpen");
await K.has("#fpanel");
await K.clickText("#fpanel .chip", /Not crowded/);
ok(
  "Not crowded hides packed places",
  (await K.gone('#scroll [data-id="r-top"]')) && (await K.count('#scroll [data-id="r-mid"]')) === 1,
);
await K.clickText("#fpanel .chip", /Not crowded/);
await K.openPlace("r-top");
await K.has("#rc");
const rc = await K.text("#rc");
ok(
  "the page shows rating, reviews and source",
  /4\.9/.test(rc) && /2\.3k reviews/.test(rc) && /Google/.test(rc),
  rc.slice(0, 90),
);
ok(
  "the page shows how crowded the place is, with the best time",
  /Packed/.test(rc) && /go at 9:00/.test(rc) && (await K.count("#rc .crowdlvl i.on")) === 4,
);
await K.api("POST", "me", { lang: "ru" });
await K.toList();
await K.p.reload();
await K.until(() => document.documentElement.lang === "ru");
await K.openPlace("r-top");
ok("crowd times are translated (Russian)", await K.says("#rc", "приходите в 9:00"), (await K.text("#rc")).slice(-60));
await done();
