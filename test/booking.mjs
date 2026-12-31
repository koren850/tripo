// A booked place that moves to another day: the app asks whether the booking still holds, on every phone and in the list,
// until somebody says so.   test/local.sh booking   SHOTS=<folder> puts pictures there
import { addPerson, done, emptyTrip, get, must, ok, open, sleep, until } from "./helpers.mjs";

const shot = async (d, name) => {
  if (!process.env.SHOTS) return;
  await sleep(500);
  await d.p.screenshot({ path: `${process.env.SHOTS}/booking-${name}.png` });
};
const t = await emptyTrip({
  name: "Four days",
  owner: "Olga",
  config: { title: "Four days", start: "2027-06-07", end: "2027-06-10", tz: "Europe/Lisbon" },
});
const place = { name: "Tile dinner", cat: "food", lat: 38.71, lng: -9.14, book: true, bookUrl: "https://example.org" };
must(await t.api(t.owner, "PUT", "doc/places/dinner", { ...place, day: "2027-06-08", time: "19:30", bookRef: "AB12" }));
const guest = await addPerson(t, "Vic", "viewer");
const O = await open(t, "owner", { cards: 1 });
const V = await open(t, guest.person?.id ?? guest.id ?? guest, { cards: 1, model: "iPhone 15" });
const now = async () => (await get(t, "places", "dinner")).data;

await O.openPlace("dinner");
await O.click("#tBooked");
ok("a booking remembers when it is for", await until(async () => (await now()).bookedFor === "2027-06-08 19:30"));
ok("and nothing is asked", !(await O.count("#bookCheck")));
const moveTo = async (day) => {
  if (!(await O.count("#planDays"))) await O.click("#planDay");
  await O.click(`#planDays [data-day="${day}"]`);
};
await moveTo("2027-06-09");
ok("on another day it asks, and says both days", await O.says("#bookCheck", "Tuesday, 8 June · 19:30"));
ok("…and the new one", await O.says("#bookCheck", "Wednesday, 9 June"), await O.text("#bookCheck"));
ok("with the booking reference, to change it with", await O.says("#bookCheck", "AB12"));
ok(
  "right there, without scrolling",
  await O.until(() => document.querySelector("#bookCheck h3").getBoundingClientRect().bottom < innerHeight),
);
await shot(O, "1-asked");
ok("the card in everybody's list says it", await V.says('[data-id="dinner"]', "Check the booking"));
await V.p.locator('[data-id="dinner"]').scrollIntoViewIfNeeded();
await shot(V, "2-list");
await V.openPlace("dinner");
ok("who only looks sees it, without the answers", (await V.has("#bookCheck")) && !(await V.count("#bookKept")));
await O.click("#bookKept");
ok("“Yes” ends it on every phone", (await O.gone("#bookCheck")) && (await V.gone("#bookCheck")));
ok("the booking is now for the new day", (await now()).booked && /^2027-06-09/.test((await now()).bookedFor));
await O.ctx.setOffline(true);
await moveTo("2027-06-10");
ok("without a connection it asks as well", await O.has("#bookCheck"));
await O.click("#bookAgain");
ok("“No” takes the mark off", await O.gone("#bookCheck"));
await O.ctx.setOffline(false);
ok("also at the others, once there is a connection", await until(async () => !(await now()).booked));
await done();
