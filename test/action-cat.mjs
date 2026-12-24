// The "Action & fun" category: filter chip, pin colour, name in every language.   test/local.sh action-cat
import { docs, done, ok, open, sampleTrip } from "./helpers.mjs";

const t = await sampleTrip();
const K = await open(t, "anna", { model: "iPhone 15" });
await K.live();
await t.api(t.owner, "PUT", "doc/places/test-karting", {
  name: "Test karting",
  cat: "action",
  lat: 38.78,
  lng: -9.13,
  tags: ["karting"],
  by: "assistant",
});
ok("an action place appears live", await K.has('[data-id="test-karting"]'));
ok(
  "there is an “Action & fun” filter",
  (await K.texts(".chip")).some((x) => /Action & fun/.test(x)),
);
ok("the card says Action & fun", /Action & fun/.test(await K.text('[data-id="test-karting"]')));
const dot = await K.p.evaluate(
  () => getComputedStyle(document.querySelector('[data-id="test-karting"] .cat i')).backgroundColor,
);
ok("it has its own colour, not the page's", /^rgb\(/.test(dot) && dot !== "rgb(107, 114, 128)", dot);
await K.clickText(".chip", /Action/);
const all = (await docs(t))
  .filter((d) => d.col === "places" && d.data.cat === "action")
  .map((d) => d.id)
  .sort()
  .join();
ok(
  "the filter shows the action places and no others",
  await K.until(
    (want) =>
      [...document.querySelectorAll("#scroll .card")]
        .map((x) => /** @type {any} */ (x).dataset.id)
        .sort()
        .join() === want,
    all,
  ),
);
await K.api("POST", "me", { lang: "ru" });
await K.p.reload();
ok(
  "in Russian it’s “Экстрим и веселье”",
  await K.until(
    () =>
      document.documentElement.lang === "ru" &&
      [...document.querySelectorAll(".chip")].some((x) => /Экстрим/.test(x.textContent)),
  ),
);
await done();
