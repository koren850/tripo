#!/usr/bin/env node
// npm run demo: try the app on this computer with an invented trip. No account, nothing sent to Cloudflare; its data is
// removed when you stop it.   PORT=5000 npm run demo   another port ·   npm run demo -- --no-open   don't open a browser
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { checkTools, fillSite, freePort, run, sayAndStop, startSite } from "./demo/site.mjs";

/* ---------- opening the browser ---------- */
// Safari is not here: it doesn't keep the sign-in for an address like this one.
const MAC_BROWSERS = ["Google Chrome", "Microsoft Edge", "Firefox", "Brave Browser"];

/** Open the link in a browser where signing in works. False when there is none. @param {string} url */
function openBrowser(url) {
  if (process.platform === "darwin") {
    const app = MAC_BROWSERS.find((name) => existsSync(`/Applications/${name}.app`));
    return !!app && spawnSync("open", ["-a", app, url]).status === 0;
  }
  const [command, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  const opener = spawn(command, args, { stdio: "ignore", detached: true });
  opener.on("error", () => {});
  opener.unref();
  return true;
}

/* ---------- stopping ---------- */
let site;
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  await site?.stop();
  process.exit(code);
}
function stopOnCtrlC() {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.on(signal, () => {
      if (!stopping) console.log("\nStopping. The demo's data is removed.");
      stop(); // npm passes a second signal on: stop() ignores it
    });
}

/* ---------- the demo ---------- */
/** Say how to open the trip as each of three people. */
async function sayReady({ invite, ownerLink }) {
  const ben = await invite("ben");
  const opened = !process.argv.includes("--no-open") && openBrowser(ben);
  console.log(`
Ready: "Lisbon with friends", an invented trip.

  Open it as Ben, who can add and change places${opened ? " (your browser should be opening it now)" : ""}:
  ${ben}

  See it live: open it as Mia in a private window beside it, and mark a place in one of them:
  ${await invite("mia")}

  Be Anna, the trip's owner (it asks you to create a passkey on this computer, which you can delete afterwards):
  ${await ownerLink()}

Each link works once: press "Join the trip". Use Chrome, Edge or Firefox; Safari doesn't keep the sign-in on a local
address. The map itself comes from the internet. Only this computer can open these links.

Press Ctrl+C to stop: that removes the demo's data. Your browser may keep its own copy until you clear the site data for
localhost; a private window forgets it when you close it.`);
}

async function main() {
  checkTools();
  stopOnCtrlC();
  try {
    console.log("1/3  Building the app…");
    await run("vite/bin/vite.js", ["build", "--logLevel", "error"]);

    console.log("2/3  Starting it on this computer…");
    site = await startSite(await freePort(Number(process.env.PORT) || 4747));

    console.log("3/3  Making the invented trip…");
    await sayReady(await fillSite(site));

    await site.ended;
    if (!stopping) {
      console.error("The app stopped by itself.");
      await stop(1);
    }
  } catch (e) {
    await site?.stop();
    sayAndStop(`The demo could not start.\n${e.message}`);
  }
}
await main();
