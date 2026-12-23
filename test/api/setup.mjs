// The host's page in a real browser with a virtual passkey: setup secret, passkey, a trip, a new invitation, signing in again.
// PLAYWRIGHT_BROWSERS_PATH may point to the browsers.
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { chromium } from "playwright";
import { BASE, join, ok, phone } from "./helpers.mjs";

const browser = await chromium.launch();
after(() => browser.close());

test("from a new install to a trip, and back in", async () => {
  const page = await (await browser.newContext()).newPage(), problems = [];
  page.on("console", (m) => { if (/Content Security Policy|Refused/.test(m.text())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(String(e)));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await page.goto(`${BASE}/setup`);
  await page.fill("#s", "a wrong secret"); await page.click("#secret button");
  await page.locator("#msg", { hasText: "didn't work" }).waitFor();
  await page.fill("#s", process.env.SETUP_SECRET || ""); await page.click("#secret button");
  await page.click("#make");
  await page.fill("#name", "Lisbon with friends"); await page.fill("#owner", "Anna"); await page.fill("#slug", "lisbon-2027"); await page.click("#new button");
  await page.locator("#link a").waitFor();
  const owner = await join(phone(), await page.locator("#link a").getAttribute("href"));
  assert.equal(ok(await owner.get("/api/at/lisbon-2027")).name, "Lisbon with friends");
  assert.match(await page.locator("#trips li").innerText(), /Lisbon with friends · \/lisbon-2027\//);

  await page.click("#out"); await page.click("#signin");
  await page.click("#trips button");
  await page.locator("#link", { hasText: "For Anna" }).waitFor();
  assert.deepEqual(problems, []);
});
