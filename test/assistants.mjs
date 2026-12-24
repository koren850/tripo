// Assistants in the app: nothing speaks of them until one is connected, the owner decides on the screen what they may do
// besides adding and changing places, and their connector follows at once.   test/local.sh assistants   (SHOTS=<folder>: pictures)
import { mkdirSync } from "node:fs";
import { BASE, addPerson, done, get, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const dir = process.env.SHOTS;
// the sample's places say an assistant found them: here they are people's
const places = must(await t.api(t.owner, "GET", "docs")).docs.filter((d) => d.col === "places");
for (const d of places) must(await t.api(t.owner, "PATCH", `doc/places/${d.id}`, { by: null }));

const A = await open(t, "anna", { viewport: { width: 390, height: 844 } });
const people = async (d) => {
  await d.toList();
  await d.click("#tripBtn2");
  await d.click("#peopleBtn");
  await d.has(".people .pblock");
};
const words = (d) => d.p.evaluate(() => document.body.innerText);
await A.live();
ok(
  "nobody connected: no filter for an assistant's places",
  await A.until(() => !/Claude|ssistant/.test(document.querySelector("#chips")?.textContent || "Claude")),
);
await A.click("#fOpen");
await A.has("#fpanel");
ok("nobody connected: no filter for an assistant's places in the filter panel", !(await A.count("#hideClaude")));
await A.toList();
await A.click("#tripBtn2");
await A.has("#briefView");
ok("nobody connected: not a word about an assistant at the brief", !/Claude|ssistant/.test(await words(A)));
await people(A);
ok("no rights to give while there is no assistant", (await A.has("#assistants")) && !(await A.count(".pmay")));

const bot = await addPerson(t, "Claude", "assistant");
const other = await addPerson(t, "Reisebegleiter der Familie Mustermann-Ex", "assistant");
let id = 0;
const mcp = async (name, args = {}) => {
  const r = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${bot.token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }),
  });
  return (await r.json()).result;
};
const rights = async () => (await get(t, "trip", "config")).data.assistant || {};
/** By script, like the other tests: a real click waits for steady frames, which a busy computer doesn't give. */
const flip = (name) => box(name).evaluate((e) => /** @type {any} */ (e).click());
const box = (name) => A.p.getByRole("checkbox", { name, exact: true });
await box("Delete places").waitFor();
// (Answered here: a server from before says nothing of it.)
let lastUsed = /** @type {number | null | undefined} */ (null);
await A.p.route("**/api/people", async (r) => {
  if (r.request().method() !== "GET") return r.continue();
  const answer = await r.fetch();
  const list = (await answer.json()).map(({ last_used: _, ...p }) => ({
    ...p,
    ...(p.role === "assistant" && lastUsed !== undefined ? { last_used: lastUsed } : {}),
  }));
  await r.fulfill({ response: answer, json: list });
});
for (const [at, words] of /** @type {[number | null | undefined, string][]} */ ([
  [null, "not used yet"],
  [Date.now() - 3 * 3_600_000, "last used 3 h ago"],
  [undefined, "has an address"],
])) {
  lastUsed = at;
  await A.toList();
  await people(A);
  ok(`beside an assistant: ${words}`, await A.says("#assistants .devs li", words), await A.text("#assistants .devs"));
}
await A.p.unroute("**/api/people");
ok(
  "with one, the owner sees what it may also do: nothing yet",
  !(await box("Delete places").isChecked()) && !(await box("Change the trip’s settings").isChecked()),
);
ok(
  "the server agrees that a new assistant may do nothing more",
  (await mcp("delete_place", { id: "sample-1" })).isError &&
    (await mcp("update_trip_config", { city: "Porto" })).isError,
);
await box("Delete places").focus();
await A.p.keyboard.press("Space");
ok(
  "the keyboard turns one on, and keeps its place",
  (await until(async () => (await rights()).delete === true)) &&
    (await box("Delete places").evaluate((e) => e === document.activeElement)),
);
ok(
  "the switch turned on by keyboard allows deleting, and nothing else",
  (await mcp("update_trip_config", { city: "Porto" })).isError &&
    !(await mcp("delete_place", { id: "sample-1" })).isError,
);
await sleep(300);
ok("the switch stays on after the settings came back", await box("Delete places").isChecked());
const low = await A.p.evaluate(() =>
  [...document.querySelectorAll("#assistants button, #assistants .pcheck")]
    .map((e) => [e.textContent, e.getBoundingClientRect().height])
    .filter(([, h]) => Number(h) < 44),
);
ok("everything is easy to tap", !low.length, JSON.stringify(low));
ok(
  "each button says whose it is",
  (await A.p.getByRole("button", { name: "New address for Claude" }).count()) === 1 &&
    (await A.p.getByRole("button", { name: "Remove Claude" }).count()) === 1,
);
ok(
  "nothing sticks out sideways",
  await A.p.evaluate(() =>
    [...document.querySelectorAll("#assistants *")].every((e) => e.getBoundingClientRect().right <= innerWidth + 1),
  ),
);
// no connection: it says so, and the switch goes back
await A.ctx.setOffline(true);
await flip("Change the trip’s settings");
ok(
  "offline: told so, and nothing looks changed",
  (await A.says(".pmay .pwrong", "No connection")) &&
    !(await box("Change the trip’s settings").isChecked()) &&
    (await box("Delete places").isChecked()),
);
if (dir) {
  mkdirSync(dir, { recursive: true });
  await A.p.locator(".pmay").scrollIntoViewIfNeeded();
  await A.p.screenshot({ path: `${dir}/phone-light-offline.png` });
}
await A.ctx.setOffline(false);
await flip("Delete places");
ok(
  "off again",
  (await until(async () => (await rights()).delete === false)) &&
    (await mcp("delete_place", { id: "sample-2" })).isError,
);

// two switches one after the other, while the settings are slow to come back: the second keeps the first
await A.p.route("**/api/docs?*", async (r) => {
  await sleep(1500);
  await r.continue().catch(() => {});
});
await flip("Delete places");
await until(async () => (await rights()).delete === true);
await sleep(50);
await flip("Change the trip’s settings");
ok(
  "two quick changes are both kept",
  await until(async () => {
    const r = await rights();
    return r.delete === true && r.settings === true;
  }),
  JSON.stringify(await rights()),
);
await A.p.unroute("**/api/docs?*");
must(await t.api(t.owner, "PATCH", "doc/trip/config", { assistant: { delete: false, settings: false } }));
ok(
  "both off again from another phone",
  await until(
    async () => !(await box("Delete places").isChecked()) && !(await box("Change the trip’s settings").isChecked()),
  ),
  JSON.stringify([
    await rights(),
    await box("Delete places").isChecked(),
    await box("Change the trip’s settings").isChecked(),
    await A.text(".livedot"),
    await A.text(".pmay"),
  ]),
);

// a second tap while the first is still being saved: sent after it, also when it takes a right away
let slow = 0;
await A.p.route("**/doc/trip/config", async (r) => {
  slow++;
  await sleep(1500);
  await r.continue().catch(() => {});
});
await flip("Delete places");
await until(() => slow === 1);
await flip("Change the trip’s settings");
await flip("Delete places");
ok(
  "taps during a save show at once",
  (await box("Change the trip’s settings").isChecked()) && !(await box("Delete places").isChecked()),
);
ok(
  "taps during a save are saved after it",
  await until(async () => {
    const r = await rights();
    return slow === 2 && r.settings === true && r.delete === false;
  }),
  JSON.stringify([slow, await rights()]),
);
ok(
  "switches tapped during a save stay as they are",
  (await until(async () => (await A.p.locator(".pmay").getAttribute("aria-busy")) === "false")) &&
    (await box("Change the trip’s settings").isChecked()) &&
    !(await box("Delete places").isChecked()),
);
await A.p.unroute("**/doc/trip/config");

// a phone that is behind (its live connection says nothing and its catch-up is slow): another owner took deleting away,
// and this one only ticks the other switch
let deaf = false;
await A.p.routeWebSocket(/\/t\//, (ws) => {
  const server = ws.connectToServer();
  server.onMessage((m) => {
    if (!deaf) ws.send(m);
  });
});
await A.p.reload({ waitUntil: "commit", timeout: 90_000 });
await A.live();
await people(A);
await box("Delete places").waitFor();
must(await t.api(t.owner, "PATCH", "doc/trip/config", { assistant: { delete: true, settings: false } }));
await until(
  async () => (await box("Delete places").isChecked()) && !(await box("Change the trip’s settings").isChecked()),
);
let letGo = () => {};
const held = new Promise((r) => {
  letGo = () => r(null);
});
await A.p.route("**/api/docs?*", async (r) => {
  await held;
  await r.continue().catch(() => {});
});
deaf = true;
must(await t.api(t.owner, "PATCH", "doc/trip/config", { assistant: { delete: false } }));
await sleep(500);
ok("this phone still shows the old rights", await box("Delete places").isChecked());
await flip("Change the trip’s settings");
ok(
  "the right taken away stays away",
  (await until(async () => (await rights()).settings === true)) && (await rights()).delete === false,
  JSON.stringify(await rights()),
);
ok(
  "after a right was taken away the phone shows what is saved, before the settings came",
  await until(
    async () => !(await box("Delete places").isChecked()) && (await box("Change the trip’s settings").isChecked()),
  ),
);
deaf = false;
letGo();
await A.p.unroute("**/api/docs?*");
must(await t.api(t.owner, "PATCH", "doc/trip/config", { assistant: { settings: false } }));

// a place it adds: now the filter is there, on every phone
must(await t.api(t.owner, "PATCH", "doc/trip/config", { assistant: { delete: false, settings: true } }));
ok(
  "another owner's phone changes it here too",
  await until(() => box("Change the trip’s settings").isChecked()),
  JSON.stringify([await rights(), A.news.filter((m) => m.id === "config").map((m) => [m.version, m.data.assistant])]),
);
const M = await open(t, "mia");
await M.live();
await M.click("#tripBtn2");
ok(
  "everyone is told that an assistant reads the brief",
  await M.says(".sheet, #app, body", "An assistant reads this too"),
);
await M.toList();
const made = await mcp("upsert_places", {
  places: [
    { id: "bot-1", name: "Found one", cat: "food", lat: 38.712, lng: -9.14 },
    { id: "bot-2", name: "Found two", cat: "food", lat: 38.713, lng: -9.14 },
  ],
});
ok(
  "several places in one call reach the open phones",
  JSON.parse(made.content[0].text).created === 2 &&
    (await M.has('[data-id="bot-1"]')) &&
    (await M.has('[data-id="bot-2"]')),
);
ok(
  "the assistant's places reach the open phones with a filter for them",
  await M.until(() => /Assistant’s picks/.test(document.querySelector("#chips")?.textContent || "")),
);
ok(
  "a member can't change what assistants may do",
  (await M.api("PATCH", "doc/trip/config", { assistant: { delete: true } })).status === 403,
);

// an address is shown once: removing another assistant meanwhile must not take it off the screen
await people(A);
await A.clickText("#assistants button", /^Add an assistant/);
await A.p.fill("#assistants input[placeholder]", "Helper");
await A.clickText("#assistants button", /^Make its address$/);
await A.has("#assistants .linkbox code");
const address = await A.text("#assistants .linkbox code");
await A.click(`#assistants button[aria-label^="Remove Reisebegleiter"]`);
await A.clickText("#assistants .rollbox button.danger", /^Remove Reisebegleiter/);
await until(async () => !must(await t.api(t.owner, "GET", "people")).some((p) => p.id === other.id && !p.revoked_at));
await A.gone(`#assistants button[aria-label^="Remove Reisebegleiter"]`);
ok(
  "a new address stays on the screen when another assistant is removed",
  /\/mcp\//.test(address) && (await A.text("#assistants .linkbox code")) === address,
);

if (dir) {
  for (const [tag, options] of /** @type {[string, any][]} */ ([
    ["phone-light", { viewport: { width: 390, height: 844 } }],
    ["phone-dark", { viewport: { width: 390, height: 844 }, colorScheme: "dark" }],
    ["desktop-light", { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } }],
    ["desktop-dark", { model: "Desktop Chrome", viewport: { width: 1280, height: 800 }, colorScheme: "dark" }],
  ])) {
    const D = await open(t, "anna", options);
    await D.live();
    await D.click("#tripBtn2");
    await D.has("#briefView");
    await sleep(500);
    await D.p.screenshot({ path: `${dir}/${tag}-brief.png` });
    await people(D);
    await D.has(".pmay");
    await D.p.locator("#assistants").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await sleep(500);
    await D.p.screenshot({ path: `${dir}/${tag}-assistants.png` });
    await D.ctx.close();
  }
}
await done();
