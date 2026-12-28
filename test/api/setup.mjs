// The host's page in a real browser with a virtual passkey: setup secret, passkey, a trip, a new invitation, signing in again.
// PLAYWRIGHT_BROWSERS_PATH may point to the browsers.
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { chromium } from "playwright";
import { BASE, join, ok, phone } from "./helpers.mjs";

const browser = await chromium.launch();
after(() => browser.close());

test("from a new install to a trip, and back in", async () => {
  const page = await (await browser.newContext()).newPage();
  const problems = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Refused/.test(m.text())) problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(String(e)));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  // whoever opens the address without /setup is led there, as long as nobody runs the site
  await page.goto(BASE);
  await page.locator('#unclaimed a[href="/setup"]').click();
  // the secret is what a new site needs, so it comes first; the passkey is the quiet choice below it
  const heading = page.locator("h1");
  await page.locator("#secret").waitFor();
  assert.equal(await heading.innerText(), "Set up your site");
  const [secret, passkey] = [page.locator("#secret button"), page.locator("#signin")];
  assert.ok((await secret.boundingBox()).y < (await passkey.boundingBox()).y);
  assert.deepEqual([await secret.getAttribute("class"), await passkey.getAttribute("class")], [null, "quiet"]);
  await page.fill("#s", "a wrong secret");
  await page.click("#secret button");
  await page.locator("#msg", { hasText: "didn't work" }).waitFor();
  await page.fill("#s", process.env.SETUP_SECRET || "");
  await page.click("#secret button");
  await page.route("**/api/trips", async (r) => {
    await new Promise((go) => setTimeout(go, 700));
    await r.continue();
  });
  await page.click("#make");
  // a new install: the one main button leads to the app's own "New trip", already signed in as the host
  const first = page.locator("#home .go");
  await first.waitFor(); // it says the right thing from the moment it is there, also when the list of trips comes late (below)
  assert.equal(await first.innerText(), "Make your first trip");
  assert.ok((await page.locator("#first").isVisible()) && !(await page.locator("#new").isVisible()));
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(BASE);
  await stranger.locator(".features").waitFor();
  await stranger.waitForLoadState("networkidle");
  assert.equal(await stranger.locator("#unclaimed").count(), 0, "after that the home page says nothing of it");
  await first.click();
  await page.getByRole("heading", { name: "Where to?" }).waitFor();
  // the small form, for when the app doesn't open
  await page.goto(`${BASE}/setup`);
  await page.click("#home summary");
  await page.fill("#name", "Lisbon with friends");
  await page.fill("#owner", "Anna");
  await page.fill("#slug", "lisbon-2027");
  await page.click("#new button");
  await page.locator("#link a").waitFor();
  const owner = await join(phone(), await page.locator("#link a").getAttribute("href"));
  assert.equal(ok(await owner.get("/api/at/lisbon-2027")).name, "Lisbon with friends");
  await page.locator("#trips li").waitFor();
  assert.equal(await first.innerText(), "New trip");
  assert.equal(await page.locator("#first").isVisible(), false);
  assert.match(await page.locator("#trips li").innerText(), /Lisbon with friends · \/lisbon-2027\//);
  assert.equal(
    await page.locator("#trips a", { hasText: "Lisbon with friends" }).getAttribute("href"),
    `/#open/${ok(await owner.get("/api/at/lisbon-2027")).id}`,
  );
  assert.equal(await page.locator("#home a", { hasText: "Your trips" }).getAttribute("href"), "/");
  assert.match(await page.locator("#trips li").innerText(), /The owner can't get in\s+Makes an invitation .* replaces/);
  assert.equal(await heading.innerText(), "Admin");

  await page.click("#out"); // the secret is used up: the passkey is the way in, and how to get another secret is said
  await page.locator("#in", { hasText: "Settings, Variables and Secrets, SETUP_SECRET" }).waitFor();
  assert.ok(!(await page.locator("#secret").count()) && (await passkey.getAttribute("class")) === null);
  await page.click("#signin");
  await page.click("#trips button");
  await page.locator("#link", { hasText: "For Anna" }).waitFor();

  // the list of trips can't be had: the page says so, and the small form still makes a trip and shows its invitation
  await page.route("**/api/trips", (r) =>
    r.request().method() === "GET" ? r.fulfill({ status: 500, json: {} }) : r.continue(),
  );
  await page.goto(`${BASE}/setup`);
  await page.locator("#msg", { hasText: "can't be listed" }).waitFor();
  await first.waitFor();
  assert.equal(await first.innerText(), "New trip");
  assert.ok((await page.locator("#out").isVisible()) && !(await page.locator("#first").isVisible()));
  await page.click("#home summary");
  await page.fill("#name", "Porto by train");
  await page.fill("#owner", "Ben");
  await page.click("#new button");
  await page.locator("#link", { hasText: "Your trip is ready" }).waitFor();
  assert.match(await page.locator("#msg").innerText(), /can't be listed/);
  assert.deepEqual(problems, []);
});
