// Screenshots of every screen on a 375px phone (light + dark) and a laptop, for UX review. Read-only.
//   BASE=<url> TOKENS_FILE=<file> node test/shots.mjs   → test/shots/*.png
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), tok = Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).find(([, v]) => v === "Anna")[0];
fs.mkdirSync("test/shots", { recursive: true });
const b = await chromium.launch();
async function run(tag, opts) {
  const ctx = await b.newContext({ serviceWorkers: "block",  ...devices["Pixel 7"], viewport: { width: 375, height: 740 }, bypassCSP: true, ...opts });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/join/${tok}`); await p.waitForFunction(() => document.querySelectorAll("#scroll .card").length > 100); await p.waitForTimeout(1500);
  const shot = (n) => p.screenshot({ path: `test/shots/${tag}-${n}.png` });
  await shot("1-list-half");
  await p.evaluate(() => document.querySelector('[data-id="tasca"]').click()); await p.waitForTimeout(1200); await shot("2-detail");
  await p.evaluate(() => document.querySelector("#scroll").scrollTop = 600); await p.waitForTimeout(300); await shot("3-detail-scrolled");
  await p.evaluate(() => document.querySelector("#edit").click()); await p.waitForTimeout(800); await shot("4-form");
  await p.evaluate(() => document.querySelector("#back").click()); await p.evaluate(() => document.querySelector("#back").click()); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector("#tripBtn2").click()); await p.waitForTimeout(600); await shot("5-trip");
  await p.evaluate(() => document.querySelector("#back").click());
  await p.evaluate(() => (document.querySelector("#actBtn") || document.querySelector("#adminBtn")).click()); await p.waitForTimeout(1500); await shot("6-activity");
  await p.evaluate(() => document.querySelector("#back").click()); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector("#sOpen").click()); await p.keyboard.type("hot chocolate"); await p.waitForTimeout(1200); await shot("7-search");
  await p.evaluate(() => document.querySelector("#tqx").click()); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('.chip[aria-pressed="false"]:nth-of-type(2)').click()); await p.waitForTimeout(1200); await shot("8-wishlist-chip");
  await p.mouse.click(180, 150); await p.waitForTimeout(800); await shot("9-closed");
  await ctx.close();
}
await run("light", {});
await run("dark", { colorScheme: "dark" });
const ctx = await b.newContext({ serviceWorkers: "block",  viewport: { width: 1280, height: 800 }, bypassCSP: true }); const p = await ctx.newPage();
await p.goto(`${BASE}/join/${tok}`); await p.waitForFunction(() => document.querySelectorAll("#scroll .card").length > 100); await p.waitForTimeout(1500);
await p.screenshot({ path: "test/shots/laptop-list.png" });
await b.close(); console.log("done");
