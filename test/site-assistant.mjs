// "Connect Claude" on the admin's page: making the address, the trip that comes of it on the admin's screen, letting the
// assistant work on every trip, a new address, and removing it.   test/local.sh site-assistant   (SHOTS=<folder>: pictures)
import { mkdirSync } from "node:fs";
import { BASE, device, done, emptyTrip, freshHost, must, ok, open, phone } from "./helpers.mjs";

const dir = process.env.SHOTS;
if (dir) mkdirSync(dir, { recursive: true });
const shot = (d, name) => dir && d.p.locator("#siteAssistant").screenshot({ path: `${dir}/${name}.png` });

const other = await emptyTrip({ name: "Made by hand", owner: "Olga" });
const H = await device({ who: "the host", model: "iPhone 15" });
await H.ctx.addCookies(
  [...(await freshHost()).jar].map(([name, value]) => ({
    name,
    value,
    url: BASE.replace("http:", "https:"),
    secure: true,
    httpOnly: true,
  })),
);
await H.p.goto(`${BASE}/#host/access`);
ok("nobody connected: one button", (await H.has("#siteAdd")) && (await H.count("#siteAssistant li")) === 0);
await shot(H, "1-start");
await H.click("#siteAdd");
ok("one press makes the address, without a question", await H.has("#siteAssistant .linkbox"));
const link = (await H.text("#siteAssistant .linkbox code")).trim();
ok("it is one of this site", /^https?:\/\/[^/]+\/mcp\/site~[\w-]{32}$/.test(link));
ok("with the way to Claude, and what to ask", await H.says("#siteAssistant ol", "Make a trip to Lisbon"));
await shot(H, "2-address");

let n = 0;
const rpc = async (name, args = {}, address = link) => {
  const { status, body } = await phone().call(
    "POST",
    new URL(address).pathname,
    { jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } },
    { Origin: "" },
  );
  return { status, ...body?.result, text: body?.result?.content.map((c) => c.text).join("\n") };
};
const made = await rpc("create_trip", {
  name: "Lisbon with friends",
  destinations: ["Lisbon, Portugal"],
  center: { lat: 38.71, lng: -9.14 },
  start: "2027-04-10",
  end: "2027-04-15",
  owner: "Anna",
});
ok("a trip from one call", !made.isError, made.isError ? made.text : "");
await H.p.reload();
ok("the assistant says what it did", await H.says("#siteAssistant li", "1 trip made"));
await shot(H, "3-made");
await H.click('.adminnav a[href="/#host/trips"]');
await H.has(".tlines");
if (await H.count("#findTrip")) await H.p.fill("#findTrip", "Lisbon with friends"); // (when other tests have made many trips)
ok("it is among the admin's trips", await H.says(".tlines", "Lisbon with friends"));
await H.click('.adminnav a[href="/#host"]');
ok("the log too", await H.says(".loglines", "An assistant made a trip"));
await H.click('.adminnav a[href="/#host/access"]');

const all = H.p.getByRole("checkbox", { name: "Also the trips it didn’t make" });
ok("by itself it can't use a trip that is there already", (await rpc("list_places", { trip: other.slug })).isError);
await all.evaluate((e) => /** @type {any} */ (e).click());
ok("the switch lets it", await H.until(() => document.querySelector("#siteAssistant input[type=checkbox]:checked")));
ok("and it can", !(await rpc("list_places", { trip: other.slug })).isError);

const O = await open(other, "anna", { cards: 0 });
await O.toList();
await O.click("#tripBtn2");
await O.click("#peopleBtn");
ok(
  "the trip's owner sees it, and whose it is",
  await O.says("#assistants li", "set up by the admin, for the whole site"),
);
ok("without a button for an address", !(await O.count('[id^="address-"]')));
await O.click('[id^="remove-"]');
await O.click("#assistants .rollbox .danger");
ok("and can take it out", await O.until(() => !document.querySelector("#assistants li")));
ok("then it is out", /unauthorized/.test((await rpc("list_places", { trip: other.slug })).text || ""));

await H.click('[id^="siteAddress-"]');
await H.clickText("#siteAssistant .rollbox button", /^Make a new address/);
await H.has("#siteAssistant .linkbox");
const second = (await H.text("#siteAssistant .linkbox code")).trim();
ok("a new address ends the old one", (await rpc("list_trips")).status === 401 && second !== link);
ok("and works", !(await rpc("list_trips", {}, second)).isError);
await H.click('[id^="siteRemove-"]');
await H.clickText("#siteAssistant .rollbox button", /^Remove Claude/);
ok("removed: the page is as in the beginning", await H.until(() => !document.querySelector("#siteAssistant li")));
ok("its address is dead", (await rpc("list_trips", {}, second)).status === 401);
must(await (await freshHost()).call("DELETE", `/api/trips/${other.id}`));
await done();
