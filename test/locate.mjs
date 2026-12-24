// "Where am I", with a faked phone GPS, on the sample trip (Lisbon).   test/local.sh locate
import { done, ok, open, sampleTrip, until } from "./helpers.mjs";

const SQUARE = { latitude: 38.7139, longitude: -9.1394, accuracy: 15 };
const RIVERSIDE = { latitude: 38.7076, longitude: -9.1365, accuracy: 25 }; // both in the trip's area
const FAR_AWAY = { latitude: 51.5074, longitude: -0.1278, accuracy: 20 }; // London
const t = await sampleTrip();
const phone = async (geolocation, permissions = ["geolocation"]) => {
  const d = await open(t, "anna", { model: "iPhone 15", geolocation, permissions });
  await still(d);
  return d;
};
const centre = (d) => d.p.evaluate(() => /** @type {any} */ (window).__mapCenter);
/** Until the map has stopped moving. */
async function still(d) {
  let last = "";
  await until(async () => {
    const now = JSON.stringify(await centre(d));
    const same = now === last && now !== undefined;
    last = now;
    if (!same) await d.p.waitForTimeout(400);
    return same;
  });
  return centre(d);
}
const near = (a, b, m = 400) => Math.hypot((a.lat - b.latitude) * 111000, (a.lng - b.longitude) * 87000) < m;
/** The dot is centred above the drawer, so the map's own centre is a little south of it. */
const follows = (d, at) =>
  until(
    async () =>
      near(await centre(d), at) &&
      (await d.p.evaluate(() => {
        const r = document.querySelector("#meDot").getBoundingClientRect();
        return Math.abs(r.x + r.width / 2 - innerWidth / 2) < 30;
      })),
  );
const on = (d) => d.has("#locBtn.on");
const off = async (d) => (await d.has("#locBtn.off")) && (await d.gone("#meDot"));

// 1. In the trip area
const A = await phone(SQUARE);
const sent = [];
A.ctx.on("request", (r) => {
  if (/38\.71[34]|9\.139|38\.707|9\.136/.test((r.postData() || "") + r.url())) sent.push(r.url());
});
ok(
  "the button is there, off, and there is no dot",
  await A.p.evaluate(
    () =>
      document.querySelector("#locBtn")?.getAttribute("aria-pressed") === "false" && !document.querySelector("#meDot"),
  ),
);
await A.click("#locBtn");
ok("a tap shows the dot and turns the button on", (await A.has("#meDot")) && (await on(A)));
ok("the map moves to where I am, the dot in the middle", await follows(A, SQUARE), JSON.stringify(await centre(A)));
ok("the accuracy ring is drawn", await A.has("path.mering"));
await A.ctx.setGeolocation(RIVERSIDE);
ok("as I walk, the map follows me", await follows(A, RIVERSIDE), JSON.stringify(await centre(A)));
await still(A);
// a finger drag (real touch events)
const cdp = await A.ctx.newCDPSession(A.p);
const touch = (type, x, y) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
await touch("touchStart", 200, 150);
for (let i = 1; i <= 8; i++) {
  await touch("touchMove", 200 + i * 15, 150 + i * 12);
  await A.p.waitForTimeout(16);
}
await touch("touchEnd", 0, 0);
const dragged = await still(A);
const step = { ...RIVERSIDE, latitude: RIVERSIDE.latitude + 0.0003 };
const dot = () =>
  A.p.evaluate(() => {
    const r = document.querySelector("#meDot").getBoundingClientRect();
    return [Math.round(r.x), Math.round(r.y)].join();
  });
const was = await dot();
await A.ctx.setGeolocation(step);
ok(
  "after I move the map myself, the dot still moves but the map stays",
  (await until(async () => (await dot()) !== was)) && Math.abs((await still(A)).lat - dragged.lat) < 1e-6,
);
await A.click("#locBtn");
ok("a tap then centres on me again, and it stays on", (await follows(A, step)) && (await on(A)));
await still(A);
await A.click("#locBtn");
ok(
  "a tap while centred turns it off, and says so",
  (await off(A)) && (await A.toasted("Location off")),
  (await A.toasts()).join(" | "),
);
ok("my position was never sent anywhere", sent.length === 0, sent.join(" "));
await A.click("#locBtn");
await A.has("#meDot");
await A.p.reload();
await A.loaded();
ok("after reopening the app it is still on", await A.has("#meDot"));
await A.ctx.close();

// 2. Not there yet
const B = await phone(FAR_AWAY);
await B.click("#locBtn");
ok(
  "far away: explains that it works once you are there; no dot",
  (await B.toasted("once you’re in Lisbon.")) && (await off(B)),
  (await B.toasts()).join(" | "),
);
await B.ctx.close();
// 3. Permission refused
const C = await phone(SQUARE, []);
await C.click("#locBtn");
ok(
  "blocked: tells how to allow it; no dot",
  (await C.toasted("blocked")) && !(await C.count("#meDot")),
  (await C.toasts()).join(" | "),
);
// 4. In Russian
await C.ctx.close();
const D = await phone(FAR_AWAY);
await D.api("POST", "me", { lang: "ru" });
await D.p.reload();
await D.until(() => document.documentElement.lang === "ru");
await D.loaded();
await still(D);
ok(
  "the button's label is translated",
  await D.until(() => /сейчас|меня/.test(document.querySelector("#locBtn")?.getAttribute("aria-label") || "")),
);
await D.click("#locBtn");
ok(
  "the message about the position is translated",
  await D.toasted("на месте (Лиссабон)"),
  (await D.toasts()).join(" | "),
);
await done();
