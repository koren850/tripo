// The single pictures of the app, by their names. Each one opens what it shows, on a device of its own.
import { join } from "node:path";
import sharp from "sharp";
import { frame, writeStill } from "./frames.mjs";
import { LAPTOP, LOW_PHONE, PHONE, openPlace, press, scrollTo, still } from "./stage.mjs";

/** A list of places as people keep one, for the picture of an import. */
const FILE = {
  name: "ideas-for-lisbon.csv",
  mimeType: "text/csv",
  buffer: Buffer.from(`name,type,latitude,longitude,notes
Padaria da Esquina Torta,Eating,38.7135,-9.1405,Bread at seven
Cantina da Chuva,Eating,38.7098,-9.1352,Good when it rains
Sardinha Contente,Eating,38.7144,-9.1291,Tiny tables outside
Miradouro do Guarda-Sol,Views,38.7189,-9.1339,Bring a drink
Terraço das Andorinhas,Views,38.7121,-9.1462,Swallows in the evening
Nuvem de Canela,Eating,38.7109,-9.1396,The tarts
`),
};

/** @typedef {Awaited<ReturnType<typeof import("./stage.mjs").openStage>>} Stage */

/** Each gets the stage and gives the page to take the picture of, or a finished PNG.
 *  @type {Record<string, (stage: Stage) => Promise<any>>} */
export const STILLS = {
  "map-phone": ({ lisbon, device, openTrip }) => device().then((p) => openTrip(p, lisbon, "ben")),
  "map-phone-dark": async ({ lisbon, device, openTrip }) =>
    openTrip(await device({ ...PHONE, colorScheme: "dark" }), lisbon, "ben"),
  "list-phone": async ({ lisbon, device, openTrip }) => {
    const p = await openTrip(await device(), lisbon, "ben");
    await p.locator("#grab").click();
    await scrollTo(p, ".card");
    return p;
  },
  "place-phone": async ({ lisbon, device, openTrip }) => {
    const p = await openTrip(await device(), lisbon, "ben");
    await openPlace(p, "canela");
    await p.locator("#grab").click();
    return p;
  },
  "map-laptop": async ({ lisbon, device, openTrip }) => {
    const p = await openTrip(await device(LAPTOP), lisbon, "ben");
    await openPlace(p, "patio-limoeiro");
    return p;
  },
  "join-phone": async ({ lisbon, device }) => {
    const p = await device({ ...PHONE, viewport: { width: 390, height: 480 } });
    await p.goto(await lisbon.invite("leo"));
    await p.waitForSelector("form button");
    return p;
  },
  "filters-phone": async ({ lisbon, device, openTrip }) => {
    const p = await openTrip(await device(), lisbon, "ben");
    await press(p, "#fOpen");
    await p.waitForSelector("#fpanel");
    await p.locator("#fpanel .chip", { hasText: "Indoor" }).click();
    return p;
  },
  "import-phone": async ({ lisbon, device, openTrip }) => {
    const p = await openTrip(await device(), lisbon, "ben");
    await press(p, "#addBtn");
    await p.locator("#f-import").click();
    await p.locator("#i-file").setInputFiles(FILE);
    await p.waitForSelector("#i-rows");
    return p;
  },
  "meet-phone": async ({ lisbon, device, openTrip }) => {
    const p = await device({
      ...PHONE,
      permissions: ["geolocation"],
      geolocation: { latitude: 38.7127, longitude: -9.1346, accuracy: 8 },
    });
    await openTrip(p, lisbon, "ben");
    await press(p, "#menuBtn");
    await press(p, "#meetBtn");
    await p.locator("#meetGps").click();
    await p.locator("#meetNote").fill("Under the lemon tree");
    await p.waitForSelector("#meetShare:not([disabled])");
    return p;
  },
  "code-phone": async ({ lisbon, device, openTrip }) => {
    const computer = { width: 800, height: 700 };
    const a = await openTrip(await device({ viewport: computer, deviceScaleFactor: 2 }), lisbon, "ben");
    await press(a, "#menuBtn");
    await press(a, "#menuPeople");
    await a.locator("#showCode").click();
    const code = (await a.locator(".pcode").textContent()) || "";
    const b = await device(LOW_PHONE);
    await b.goto(`${new URL(a.url()).origin}/#host`);
    await b.locator("#incode").fill(code);
    await b.locator(".waycard").evaluate((card) => card.scrollIntoView({ block: "start" }));
    return frame({
      screens: [
        { png: await still(a), ...computer, name: "The computer shows the code" },
        { png: await still(b), ...LOW_PHONE.viewport, name: "The phone asks for it" },
      ],
    });
  },
  "settings-phone": async ({ lisbon, device, openTrip }) => {
    const p = await openTrip(await device({ ...PHONE, viewport: { width: 390, height: 802 } }), lisbon, "anna");
    await press(p, "#menuBtn");
    await press(p, "#adminBtn");
    await p.waitForSelector("#at-trip");
    return p;
  },
  "host-menu-phone": async ({ site, lisbon, host, device, openTrip, signIn }) => {
    const p = await openTrip(await device(), lisbon, "anna");
    await signIn(p, host);
    await p.goto(`${site.url}/`);
    await p.locator(`[data-trip="${lisbon.trip.id}"] .tmore`).click();
    await p.waitForSelector(".tmenu");
    return p;
  },
  "hike-phone": async ({ hike, device, openTrip }) => openTrip(await device(), hike, "ben"),
  "hike-place": async ({ hike, device, openTrip }) => {
    const p = await openTrip(await device(), hike, "ben");
    await openPlace(p, "marmot-path");
    await p.locator("#grab").click();
    return p;
  },
  "home-phone": async ({ site, lisbon, hike, device, openTrip }) => {
    const p = await openTrip(await device(), lisbon, "ben");
    await openTrip(p, hike, "ben");
    await p.goto(`${site.url}/`);
    await p.waitForSelector(".tcard");
    return p;
  },
};

/** These three also stand on the site's own home page, smaller: static/shot-<name>.webp (lib/home.js). */
const ON_HOME_PAGE = { "map-phone": "map", "list-phone": "list", "place-phone": "place" };

/** Take one and write it into `dir`; what the home page shows goes into `homeDir`. @param {Stage} stage */
export async function takeStill(stage, name, dir, homeDir) {
  const made = await STILLS[name](stage);
  const png = Buffer.isBuffer(made) ? made : await still(made);
  await writeStill(png, dir, name);
  const small = ON_HOME_PAGE[name];
  if (small)
    await sharp(png)
      .resize(480, 1039, { fit: "fill" })
      .webp({ quality: 80, effort: 6 })
      .toFile(join(homeDir, `shot-${small}.webp`));
}
