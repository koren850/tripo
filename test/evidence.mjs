// What a failed test leaves behind, for looking at afterwards: a picture of every open page and what happened on it
// (messages, errors, answers, live messages). Written to the folder in TEST_RESULTS, or not at all; GitHub keeps that folder
// when a run fails (.github/workflows/ci.yml). Only invented trips on a throwaway server are ever in it.
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const DIR = process.env.TEST_RESULTS && join(process.env.TEST_RESULTS, basename(process.argv[1] || "test", ".mjs"));
const pages = /** @type {{ page: import("playwright").Page, who: string, log: string[] }[]} */ ([]);
let n = 0;

/** Keep a diary of this page. @param {import("playwright").Page} page */
export function watch(page, who = "page") {
  if (!DIR) return;
  const log = /** @type {string[]} */ ([]);
  const note = (/** @type {string} */ what) => {
    log.push(`${new Date().toISOString().slice(11, 23)} ${what.slice(0, 400)}`);
    if (log.length > 3000) log.splice(0, 1000);
  };
  const path = (/** @type {string} */ u) => u.replace(/^https?:\/\/localhost:\d+/, "");
  pages.push({ page, who, log });
  page.on("crash", () => note("the page CRASHED"));
  page.on("console", (m) => note(`${m.type()}: ${m.text()}`));
  page.on("pageerror", (e) => note(`ERROR ${e.stack || e}`));
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) note(`── at ${path(f.url())}`);
  });
  page.on("response", (r) => {
    if (!/\/blob\//.test(r.url())) note(`${r.status()} ${r.request().method()} ${path(r.url())}`);
  });
  page.on("requestfailed", (r) => note(`failed: ${r.method()} ${path(r.url())} ${r.failure()?.errorText}`));
  page.on("websocket", (ws) => {
    ws.on("framereceived", ({ payload }) => note(`live: ${payload}`));
    ws.on("close", () => note("live: closed"));
  });
}
/** Pictures and diaries of the pages that are open now. Never fails and never waits long: the test has its own result to tell. */
export async function keep(/** @type {string} */ why) {
  if (!DIR) return;
  const name = `${++n}-${why.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60)}`;
  try {
    mkdirSync(DIR, { recursive: true });
    await Promise.all(
      pages.map(async ({ page, who, log }, i) => {
        if (page.isClosed()) return;
        const file = join(DIR, `${name}.${i + 1}-${who.replace(/[^\w]+/g, "-")}`);
        writeFileSync(`${file}.log`, [why, page.url(), "", ...log, ""].join("\n"));
        await page
          .screenshot({ path: `${file}.png`, timeout: 10_000 })
          .catch((e) => writeFileSync(`${file}.log`, `no picture: ${e}\n`, { flag: "a" }));
      }),
    );
  } catch (e) {
    console.log(`  (no pictures: ${e})`);
  }
}
