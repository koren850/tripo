#!/usr/bin/env node
// npm run screenshots: every picture and recording of the app in the README and the guides (docs/shots), and the three on
// the site's home page (static/shot-*.webp), in one go. They show the real app with the invented trips of scripts/demo,
// never a real trip. The map in them is the real one, so this needs the internet, and once: npx playwright install chromium
//   npm run screenshots                            all of them
//   HOUR=8 npm run screenshots -- --only=day-phone     a plan in the morning; the others show an early afternoon
//   npm run screenshots -- --only=live,map-phone   only these   ·   --to=<folder>   somewhere else   ·   SKIP_BUILD=1   use dist/ as it is
// Afterwards: look at every one, then put the lines this prints into the list in scripts/check-repo.mjs.
//
// scripts/shots/stills.mjs      the single pictures, one entry each
// scripts/shots/recordings.mjs  the moving ones, step by step; each also gives <name>-still.webp, for less motion
// scripts/shots/tour.mjs        the tour, a film (tour.mp4, needs ffmpeg); video.mjs draws and writes it
// scripts/shots/assistant.mjs   what Claude does in them
// scripts/shots/stage.mjs       phones that are signed in, and waiting until a page has stopped changing
// scripts/shots/frames.mjs      drawing: the words above a screen, the dot of a finger
// scripts/shots/terminal.mjs    the recording of npm run setup
//
// Two things to know when a picture looks wrong:
// - It uses the full Chromium, not Playwright's small headless one: that one left an empty strip across the map.
// - There are no fixed waits for the map. A picture is taken when two in a row are the same.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ROOT, checkTools, run, sayAndStop } from "./demo/site.mjs";

checkTools(); // before the files that need the packages are loaded
const { chromium } = await import("playwright");
const { STILLS, takeStill } = await import("./shots/stills.mjs");
const { RECORDINGS } = await import("./shots/recordings.mjs");
const { openStage } = await import("./shots/stage.mjs");

const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const names = [...Object.keys(STILLS), ...Object.keys(RECORDINGS)];
const only = option("only")?.split(",") || names;
for (const name of only)
  if (!names.includes(name)) sayAndStop(`There is no picture "${name}". There are: ${names.join(", ")}`);
const dir = option("to") || join(ROOT, "docs/shots");
const homeDir = option("to") || join(ROOT, "static");
mkdirSync(dir, { recursive: true });

/** The browser first, because it says what to do when there is none. */
const browser = await chromium
  .launch({ channel: "chromium", args: ["--enable-unsafe-swiftshader"] })
  .catch((e) =>
    sayAndStop(
      /Executable doesn't exist|playwright install/.test(e.message)
        ? "The browser for the pictures is missing. Run this once:  npx playwright install chromium"
        : e.message,
    ),
  );
let stage;
try {
  if (!process.env.SKIP_BUILD) await run("vite/bin/vite.js", ["build", "--logLevel", "error"]);
  stage = await openStage(browser, Number(process.env.PORT) || 4797);
  for (const name of names.filter((n) => only.includes(n))) {
    if (STILLS[name]) await takeStill(stage, name, dir, homeDir);
    else await RECORDINGS[name](stage, dir, name);
    console.log(name);
    for (const c of browser.contexts()) await c.close();
  }
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  await stage?.stop();
}

/** The files in a folder that this script makes. */
const made = (folder, fits) =>
  readdirSync(folder)
    .filter((f) => fits.test(f))
    .sort()
    .map((f) => join(folder, f));
if (!process.exitCode) {
  const files = [...new Set([...made(dir, /\.(webp|gif|mp4)$/), ...made(homeDir, /^shot-\w+\.webp$/)])];
  const size = files.reduce((sum, f) => sum + statSync(f).size, 0) / 1e6;
  console.log(
    `\n${files.length} files, ${size.toFixed(2)} MB. Look at every one. Then these lines go into the list in scripts/check-repo.mjs:\n`,
  );
  for (const f of files) {
    const id = execFileSync("git", ["hash-object", f], { encoding: "utf8" }).trim();
    console.log(`  "${relative(ROOT, f).replaceAll("\\", "/")} ${id}",`);
  }
}
