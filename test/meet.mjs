// "Meet here": a person shares a pin (from GPS or the map) with a note; the others see it live (toast, banner, map pin)
// and can open it for directions; only its owner or an owner of the trip removes it.   test/local.sh meet
import { done, get, ok, open, sampleTrip } from "./helpers.mjs";

const t = await sampleTrip();
const here = { geolocation: { latitude: 38.7105, longitude: -9.1366 }, permissions: ["geolocation"] };
const A = await open(t, "anna", here);
const B = await open(t, "ben", { model: "iPhone 15", ...here });
await A.live();
await B.live();
await A.click("#meetBtn");
await A.click("#meetGps");
ok(
  "“where I am now” sets the point from GPS",
  await A.until(() => !(/** @type {any} */ (document.querySelector("#meetShare")).disabled)),
);
await A.click("#meetPick");
await A.has(".crosshair");
await A.p.locator("#pinCancel").click();
await A.gone(".crosshair");
ok(
  "looking at the map without choosing there keeps the point, and says still where it came from",
  await A.until(
    () =>
      !(/** @type {any} */ (document.querySelector("#meetShare")).disabled) &&
      document.querySelector("#meetGps.primary") &&
      !document.querySelector("#meetPick.primary"),
  ),
);
await A.p.fill("#meetNote", "by the tram stop");
await A.click("#meetShare");
ok("shared: back on the list, with the banner", await A.says(".meetbar", "tram stop"));
ok("the other phone gets a toast", await B.toasted("shared where to meet"));
ok("the other phone gets a banner on the list", await B.says(".meetbar", "Anna"));
ok(
  "the other phone gets a pin on the map that says who, and how long ago",
  await B.until(() => document.querySelector(".meetpin span")?.textContent === "Anna · just now"),
  await B.text(".meetpin span"),
);
ok(
  "the banner says when it was shared and until when, never a time alone",
  /Anna · Meet here.*shared just now · until \d/.test(await B.text(".meetbar .meetrow")),
  await B.text(".meetbar .meetrow"),
);
await B.click("#handle"); // (from a full list)
await B.until(() => document.querySelector("#app")?.classList.contains("sheet-high"));
await B.click(".meetbar .meetrow");
ok(
  "it opens half high, with its pin in the middle of the free part of the map",
  await B.until(() => {
    const list = document.querySelector("#sheet").getBoundingClientRect().top;
    const pin = document.querySelector(".meetpin").getBoundingClientRect();
    return (
      list > innerHeight * 0.4 &&
      pin.top > 60 &&
      pin.bottom < list &&
      Math.abs(pin.x + pin.width / 2 - innerWidth / 2) < 12
    );
  }),
);
ok(
  "opening it shows the note and directions",
  (await B.says(".meetnote", "tram stop")) &&
    (await B.until(() =>
      /destination=38\.71/.test(document.querySelector(".meet-open a.btn")?.getAttribute("href") || ""),
    )),
);
ok("someone else can't remove it", (await B.api("DELETE", "meet?id=anna")).status === 403);
ok(
  "bad points are refused",
  (await B.api("POST", "meet", { lat: "x", lng: 1 })).status === 400 &&
    (await B.api("POST", "meet", { lat: 95, lng: 1 })).status === 400,
);
// Ben picks a point on the map instead
await B.toList();
await B.click("#meetBtn");
await B.click("#meetPick");
await B.has(".crosshair");
ok(
  "choosing on the map: only the crosshair, its two buttons and the location button are left",
  await B.until(() => {
    const seen = (s) => !!(/** @type {any} */ (document.querySelector(s))?.checkVisibility());
    return seen("#pinHere") && seen("#pinCancel") && seen("#locBtn") && !seen("#offBtn") && !seen("#addBtn");
  }),
);
await B.p.locator("#pinCancel").click();
ok(
  "Cancel leaves no point, and the form is back",
  (await B.gone(".crosshair")) &&
    (await B.until(() => /** @type {any} */ (document.querySelector("#meetShare"))?.disabled)) &&
    (await B.until(() => document.querySelector("#app")?.classList.contains("sheet-high"))),
);
await B.click("#meetPick");
await B.has(".crosshair");
const box = await B.p.locator(".leaflet-container").boundingBox();
const spot = [box.x + box.width / 2, box.y + box.height / 3];
await B.until(([x, y]) => document.elementFromPoint(x, y)?.closest("#map"), spot); // the drawer is on its way down
await B.p.mouse.click(spot[0], spot[1]);
ok(
  "“pick on the map” sets the point",
  await B.until(
    () => document.querySelector("#meetShare") && !(/** @type {any} */ (document.querySelector("#meetShare")).disabled),
  ),
);
ok(
  "the chosen point says how far it is, and is a pin on the map",
  (await B.until(() => /Point set · .*(walk|km|m)/.test(document.querySelector(".meetpoint")?.textContent || ""))) &&
    (await B.count(".meetpin")) === 2,
  await B.text(".meetpoint"),
);
await B.click("#meetShare");
ok(
  "a pin is drawn, and moves only a few times",
  await B.p.evaluate(() => {
    const drawn = document.querySelector(".meetpin svg");
    return !!drawn && Number(getComputedStyle(drawn).animationIterationCount) <= 3;
  }),
);
const pins = (d, n) => d.until((n) => document.querySelectorAll(".meetpin").length === n, n);
ok("both pins show on the map", await pins(A, 2));
await A.api("POST", "meet", { lat: 38.712, lng: -9.14, hours: 1 });
ok(
  "a person's new pin replaces the old one",
  (await get(t, "meet", "anna")).data.lat === 38.712 && (await pins(A, 2)) && (await pins(B, 2)),
);
/* ---------- several at once ---------- */
await A.api("POST", "meet", { lat: 38.712, lng: -9.137, note: "by the fountain" });
ok("two pins take one line in the list, with who shared them", await B.says("#meetFold", "(2)"));
ok("…which names both", /Anna/.test(await B.text("#meetFold")) && /You|Ben/.test(await B.text("#meetFold")));
await B.toList();
if (process.env.SHOTS) await B.p.screenshot({ path: `${process.env.SHOTS}/meet-folded.png` });
ok("the notes are not shown yet", (await B.count(".meetbar .meetrow")) === 1);
await B.click("#meetFold");
ok("a press shows them all", await B.says(".meetbar", "by the fountain"));
if (process.env.SHOTS) await B.p.screenshot({ path: `${process.env.SHOTS}/meet-open.png` });
await B.click("#meetFold");
ok("and another folds them again", await B.until(() => document.querySelectorAll(".meetbar .meetrow").length === 1));
const row = (await A.api("GET", "activity?limit=10")).body.find((e) => e.col === "meet");
ok(
  "the history says that a pin was shared, never where",
  row && !/38\.7|9\.1/.test(JSON.stringify(row)),
  JSON.stringify(row),
);
ok(
  "people remove their own, an owner anyone's",
  (await B.api("DELETE", "meet")).status === 200 &&
    (await B.api("POST", "meet", { lat: 38.7, lng: -9.1 })).status === 200 &&
    (await A.api("DELETE", "meet?id=ben")).status === 200 &&
    (await A.api("DELETE", "meet")).status === 200,
);
ok(
  "removed pins go from every phone",
  await B.until(() => !document.querySelector(".meetpin") && !document.querySelector(".meetbar")),
);
// Without a connection it is said before anything is filled in
await B.toList();
await B.click("#meetBtn");
await B.has("#meetGps");
ok("with a connection nothing is said about one", !(await B.count("#meetOffline")));
await B.ctx.setOffline(true);
ok("offline: the form says that sharing needs a connection", await B.says("#meetOffline", "needs a connection"));
await B.ctx.setOffline(false);
ok("…until it is back", await B.gone("#meetOffline", 20_000));
// So do the lists that need one: opened without it, they come by themselves when it is back
for (const [button, line] of [
  ["#menuPeople", ".people .prow .small"],
  ["#actBtn", ".activity .arow"],
]) {
  await B.toList();
  await B.ctx.setOffline(true);
  await B.click(button);
  const said = await B.says("#app .sheet", "connection");
  await B.ctx.setOffline(false);
  ok(
    `${button} opened offline: the list comes once there is a connection`,
    said &&
      (await B.has(line)) &&
      (await B.until(() => !/connection/.test(document.querySelector("#app .sheet")?.textContent || ""))),
    (await B.text("#app .sheet")).slice(0, 300),
  );
}
await done();
