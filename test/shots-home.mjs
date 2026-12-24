// Pictures of the home screen, making a trip and the trip's settings, on a phone and a laptop, light and dark, for looking
// at.   test/local.sh shots-home   → test/shots/ (never committed), or the folder in SHOTS. Invented trips only.
import { mkdirSync } from "node:fs";
import {
  BASE,
  device,
  done,
  emptyTrip,
  freshHost,
  invite,
  must,
  ok,
  open,
  press,
  sampleTrip,
  signInAs,
  sleep,
} from "./helpers.mjs";

const dir = process.env.SHOTS || "test/shots";
const only = process.env.ONLY;
mkdirSync(dir, { recursive: true });
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const host = await freshHost();
const trips = [];
for (const [name, config] of [
  ["Lisbon with friends", { start: day(-2), end: day(3) }],
  ["Alps, hut to hut", { city: "Dolomites", start: day(40), end: day(47), preset: "nature", color: "#237433" }],
  [
    "A week by the sea with both families and the grandparents",
    { city: "Costa Exemplo", start: day(190), end: day(197), preset: "beach", color: "#c2461f" },
  ],
  ["Winter", { city: "Sankt Exemplo", start: day(-300), end: day(-294), preset: "ski", color: "#2f5fd0" }],
]) {
  const t = await sampleTrip(`shot ${trips.length}`);
  must(
    await t.api(t.owner, "PATCH", "doc/trip/config", {
      title: name,
      preset: "city",
      color: "#0b7a69",
      local: null,
      ...config,
    }),
  );
  must(await t.api(t.owner, "PATCH", "people/mia", { max_devices: 5 }));
  trips.push(t);
}
for (const [name, config, status] of [
  ["Road through the north", { preset: "road", color: "#8f6208" }],
  ["Old weekend", { preset: "city", start: "2024-05-01", end: "2024-05-03" }, "archived"],
  ["A mistake", {}, "deleted"],
]) {
  const r = must(await host.post("/api/trips", { name, owner: "Olga", config }));
  if (status === "deleted") must(await host.call("DELETE", `/api/trips/${r.id}`));
  else if (status) must(await host.call("PATCH", `/api/trips/${r.id}`, { status }));
}
const TOWNS = [
  ["Porto Exemplo", "city", "Norte", [-8.7, 41.19, -8.55, 41.13]],
  ["Porto Exemplo de Baixo", "city", "Alentejo", [-8.4, 38.2, -8.3, 38.1]],
  ["Porto Exemplo Café", "house", "Lisboa", null],
];
const towns = (ctx) =>
  ctx.route(
    (u) => u.hostname === "photon.komoot.io",
    (r) =>
      r.fulfill({
        headers: { "access-control-allow-origin": "*" },
        contentType: "application/json",
        body: JSON.stringify({
          type: "FeatureCollection",
          features: TOWNS.map(([name, type, city, extent]) => ({
            type: "Feature",
            geometry: {
              type: "Point",
              coordinates: extent ? [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2] : [-9.1, 38.7],
            },
            properties: { name, type, city, country: "Portugal", ...(extent ? { extent } : {}) },
          })),
        }),
      }),
  );

async function shots(tag, options) {
  if (only && !tag.includes(only)) return;
  const shot = async (d, name, full = true) => {
    await sleep(500);
    if (full) {
      const h = await d.p.evaluate(() => document.querySelector(".homepage, #scroll")?.scrollHeight || 0);
      const v = d.p.viewportSize();
      if (h > v.height && (await d.count(".homepage"))) {
        await d.p.setViewportSize({ width: v.width, height: h });
        await sleep(200);
        await d.p.screenshot({ path: `${dir}/${tag}-${name}.png` });
        await d.p.setViewportSize(v);
        return;
      }
    }
    await d.p.screenshot({ path: `${dir}/${tag}-${name}.png` });
  };
  const S = await device(options);
  await S.p.goto(`${BASE}/`);
  await S.has(".getin");
  await shot(S, "01-stranger");
  await S.p.goto(`${BASE}/#host`);
  await S.has("#hostsecret, .getin");
  await shot(S, "02-for-the-host");
  await S.ctx.close();
  const M = await open(trips[0], "mia", options); // a friend in several trips
  for (const t of trips.slice(1)) await press(M, await invite(t, "mia"));
  await M.p.goto(`${BASE}/`);
  await M.has(".tcard");
  await shot(M, "03-friend");
  await M.ctx.route("**/api/me/trips", (r) => r.abort());
  await M.p.reload();
  await M.has(".offnote");
  await shot(M, "04-offline");
  await M.ctx.close();

  const H = await open(trips[0], "anna", options);
  await H.ctx.addCookies(
    [...host.jar].map(([name, value]) => ({
      name,
      value,
      url: BASE.replace("http:", "https:"),
      secure: true,
      httpOnly: true,
      sameSite: /** @type {const} */ ("Lax"),
    })),
  );
  H.trip = trips[1];
  await signInAs(H, "anna");
  await towns(H.ctx);
  await H.p.goto(`${BASE}/`);
  await H.has(".tline");
  await H.p.evaluate(() => {
    for (const x of document.querySelectorAll(".tfold")) /** @type {any} */ (x).open = true;
  });
  await shot(H, "05-host");
  await H.click(".tcard .tmore");
  await H.has(".tmenu");
  await shot(H, "06-menu", false);
  await H.clickText(".tmenu button", /^Delete/);
  await H.has("#delname");
  await shot(H, "07-delete", false);
  await H.p.goto(`${BASE}/#new`);
  await H.p.reload();
  await H.has(".destq");
  await H.p.fill(".destq", "Porto Exemplo");
  await H.p.keyboard.press("Enter");
  await H.has(".destlist");
  await shot(H, "10-where");
  await H.click(".destlist button");
  await H.has("input[type=date]");
  await H.p.locator("input[type=date]").first().fill(day(100));
  await H.p.locator("input[type=date]").last().fill(day(106));
  await shot(H, "11-when");
  await H.click(".btn.big");
  await H.has(".style");
  await shot(H, "12-style");
  await shot(H, "12-style-screen", false);
  await H.click(".btn.big");
  await H.has("#newname");
  await H.p.fill("#newowner", "Nora");
  await shot(H, "13-name");
  await H.click(".btn.big");
  await H.has(".pkcard");
  await shot(H, "14-passkey");
  await H.p.goto(`${BASE}/#copy/${trips[0].id}`);
  await H.p.reload();
  await H.has(".choices");
  await shot(H, "15-copy");
  await H.p.goto(`${BASE}/#import`);
  await H.p.reload();
  await H.has("#tripfile");
  await shot(H, "16-import");
  await H.p.goto(`${BASE}/#about`);
  await H.p.reload();
  await H.has(".about");
  await shot(H, "17-about");
  await H.p.evaluate((id) => localStorage.setItem(`tm.${id}.start`, "1"), trips[0].id);
  await H.p.goto(`${BASE}/${trips[0].slug}/`);
  await H.has("#starter");
  await H.live();
  await shot(H, "20-first-steps");
  await H.p.goto("about:blank");
  await H.p.goto(`${BASE}/${trips[0].slug}/#settings`);
  await H.has("#at-trip");
  await H.live();
  await shot(H, "21-settings");
  await H.p.evaluate(() => {
    const s = document.querySelector("#scroll");
    s.scrollTop = s.scrollHeight;
  });
  await shot(H, "22-settings-end");
  for (const [k, sel, n] of [
    ["trip", "#tripSettings", 23],
    ["cover", ".swatches", 24],
    ["area", "#areaForm", 25],
    ["look", "#lookForm", 26],
    ["cats", ".cated", 27],
    ["export", "#exportAll", 28],
    ["import", "#tripfile", 29],
    ["danger", "#archiveBtn", 30],
    ["people", "#assistants", 31],
  ]) {
    await H.click(`#at-${k}`);
    if (!(await H.has(sel))) ok(`${tag}: ${k} opens`, false);
    await shot(H, `${n}-${k}`);
    await H.click("#back");
    await H.has("#at-trip");
  }
  // two people change the name at once
  await H.click("#at-trip");
  await H.has("#tripSettings");
  await H.p.locator("#tripSettings input").first().fill("Lisbon, all of us");
  must(await trips[0].api(trips[0].owner, "PATCH", "doc/trip/config", { title: `Lisbon ${tag}` }));
  await H.click("#tripSettings button.primary");
  await H.has(".clash");
  await H.p.evaluate(() => document.querySelector(".clash")?.scrollIntoView({ block: "center" }));
  await shot(H, "32-conflict");
  await H.clickText(".clash button", /Take theirs/);
  await H.gone(".clash");
  await H.p.locator("#tripSettings input").first().fill("Not saved yet");
  await H.click("#back");
  await H.has(".pdialog");
  await shot(H, "33-leave", false);
  await H.click("#leaveUnsaved");
  await H.has("#at-trip");
  // making a trip when the connection goes: before it is made, and before this phone is in it
  await H.ctx.route("**/join/**", (r) => r.abort());
  await H.p.goto(`${BASE}/#new`);
  await H.p.reload();
  await H.clickText(".step .linkish", /Decide this later/);
  await H.p.goto(`${BASE}/#new/name`);
  await H.has("#newname");
  await H.p.fill("#newname", `Broken off ${tag}`);
  await H.p.fill("#newowner", "Nora");
  await H.click(".btn.big");
  await H.has(".pwrong");
  await shot(H, "34-not-joined");
  await H.ctx.unroute("**/join/**");
  // a copy that stopped, as its owner and as someone else would see it
  const E = await emptyTrip({ name: "Half a copy", owner: "Olga" });
  must(await E.api(E.owner, "POST", "import", { key: "b".repeat(64), step: "begin", last: 0, bytes: 0 }));
  const O = await open(E, "owner", { cards: 0, ...options });
  await O.has("#unfinished");
  await O.live();
  await shot(O, "35-unfinished-file");
  await O.p.evaluate(
    ([id, from]) => localStorage.setItem(`tm.${id}.copy`, JSON.stringify({ id: from, places: true, title: "x" })),
    [E.id, trips[0].id],
  );
  await O.p.reload();
  await O.has("#unfinished");
  await O.live();
  await shot(O, "36-unfinished-copy");
  await O.ctx.close();
  await H.ctx.close();
}
const phone = { model: "iPhone 15", viewport: { width: 390, height: 844 } };
const wide = { model: "Desktop Chrome", viewport: { width: 1280, height: 860 } };
await shots("390-light", phone);
await shots("390-dark", { ...phone, colorScheme: "dark" });
await shots("1280-light", wide);
await shots("1280-dark", { ...wide, colorScheme: "dark" });
await done();
