// Stays (each person's own home) and languages.   test/local.sh stays-lang
import { must, device, done, get, invite, ok, open, sampleTrip, until } from "./helpers.mjs";

const t = await sampleTrip();
const K = await open(t);
const walk = (d) => d.text('[data-id="pastelaria"] .meta span:last-child');
ok("stays are not in the list", !(await K.cards()).some((id) => ["our-flat", "family-stay"].includes(id)));
await K.click("#homeBtn");
ok(
  "the home button opens my stay, called “Our Airbnb”",
  await K.says(".dtitle", "Our Airbnb"),
  await K.text(".dtitle"),
);
ok("a stay has no wishlist and done buttons", !(await K.count("#tDone")) && !(await K.count("#tMust")));
ok("it shows who stays there", await K.says(".staybox", "Anna and Ben"), await K.text(".staybox"));
await K.toList();
const kWalk = await walk(K);

// Nina: may edit, and no stay has her name on it. Anna and Ben's must not look like her bed
const nina = must(await t.api(t.owner, "POST", "people", { name: "Nina", role: "editor" })).person;
const N = await open(t, nina.id);
await N.click("#menuBtn");
ok("someone without a stay is offered to add one", await N.says("#homeBtn", "Add where you stay"));
await N.p.keyboard.press("Escape");
await N.p.evaluate(() => {
  location.hash = "#place/our-flat";
});
ok("the others' stay says that they are not on its list", await N.says("#notMyStay", "You’re not on the list"));
ok("…and isn't called theirs", !/Where you stay/.test(await N.text(".meta.what")), await N.text(".meta.what"));
ok("a stay says who can see it", await N.says("#whoSeesStay", "Only people on this trip"));
await K.click("#homeBtn");
ok("Anna's own stay is called hers", await K.says(".meta.what", "Where you stay"), await K.text(".meta.what"));
ok("…and tells her nothing of a list", !(await K.count("#notMyStay")));
await K.toList();

// Vera: Russian, staying at the family flat
const { person } = must(await t.api(t.owner, "POST", "people", { name: "Vera", role: "editor", lang: "ru" }));
await t.api(t.owner, "PATCH", "doc/places/family-stay", { guests: [person.id] });
const V = await open(t, person.id, { model: "iPhone 15" });
ok("Vera's app opens in her language (Russian)", await V.until(() => document.documentElement.lang === "ru"));
await V.click("#homeBtn");
ok("her home button opens her own stay", await V.says(".staybox", "Vera"));
ok("her stay is the big house on her map", await V.until(() => document.querySelectorAll(".home.mine").length === 1));
await V.toList();
ok(
  "distances are from each person's own stay",
  kWalk && (await walk(V)) && kWalk !== (await walk(V)),
  `Anna: ${kWalk} · Vera: ${await walk(V)}`,
);
await V.openPlace("pastelaria");
const line = await V.text(".dtitle + .meta");
ok("the distance line names her own stay", line.includes("🏠") && /квартира/.test(line), line);
await K.openPlace("pastelaria");
ok("Anna's says from our Airbnb", await K.says(".dtitle + .meta", "from our Airbnb"), await K.text(".dtitle + .meta"));
await K.toList();
const labels = await V.p.evaluate(() =>
  [...document.querySelectorAll(".leaflet-marker-icon")].map((x) => x.getAttribute("title")).join(" / "),
);
ok("others see the Airbnb as Anna and Ben's", /Anna/.test(labels) && /Ben/.test(labels), labels);
await t.api(t.owner, "PATCH", "people/ben", { name: "Benny" });
// names come at the next start
await K.p.reload();
await K.loaded();
await K.click("#homeBtn");
ok(
  "a renamed guest still stays there, under the new name",
  await K.says(".staybox", "Benny"),
  await K.text(".staybox"),
);
await K.toList();

// Editing in Russian saves a translation; the English stays
const english = (await get(t, "places", "pastelaria")).data.about;
await V.click("#edit");
await V.has("#f-about");
await V.p.fill("#f-about", "Паштел-де-ната из печи.");
await V.click("#f button[type=submit]");
const saved = await until(async () => {
  const d = (await get(t, "places", "pastelaria")).data;
  return d.tr?.ru?.about && d;
});
ok(
  "an edit in Russian is saved as the Russian translation",
  saved && saved.tr.ru.about === "Паштел-де-ната из печи." && saved.about === english,
  JSON.stringify(saved?.tr),
);
ok("Anna still sees English", !(await K.text('[data-id="pastelaria"]')).includes("Паштел"));
await t.api(t.owner, "PATCH", "doc/places/pastelaria", { about: `${english} Try two.` });
ok(
  "changing the English drops the outdated translation",
  !(await get(t, "places", "pastelaria")).data.tr?.ru?.about &&
    (await V.until(() => document.body.innerText.includes("Try two."))),
);

// Anna switches language; it is saved to the person, so her other devices follow
const saves = (lang) => until(async () => (await K.api("GET", "docs?since=999999999")).body.lang === lang);
await K.click("#menuPeople");
await K.clickText(".langsel button", /^Slovenčina$/);
ok("a language switch applies at once", await K.until(() => document.documentElement.lang === "sk"));
ok("the language that was chosen is saved to the person", await saves("sk"));
await K.clickText(".langsel button", /^English$/);
ok("back to English", (await saves("en")) && (await K.until(() => document.documentElement.lang === "en")));

// The invitation page speaks the visitor's language, when the trip has it
const U = await device({ locale: "uk-UA" });
await U.p.goto(await invite(t, "mia"));
ok(
  "an invitation opens in the visitor's language",
  (await U.p.evaluate(() => document.documentElement.lang)) === "uk",
  (await U.p.evaluate(() => document.body.innerText)).slice(0, 80),
);
await done();
