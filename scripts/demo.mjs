#!/usr/bin/env node
// npm run demo: try the app on this computer with an invented trip. No account, nothing sent to Cloudflare; its data is
// removed when you stop it.   PORT=5000 npm run demo   another port ·   npm run demo -- --no-open   don't open a browser
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { checkTools, fillSite, freePort, run, sayAndStop, startSite } from "./demo/site.mjs";

checkTools();
/** Open the link where sign-ins work: Safari doesn't keep them for an address like this one. @param {string} url */
function openBrowser(url) {
  if (process.platform === "darwin") {
    const app = ["Google Chrome", "Microsoft Edge", "Firefox", "Brave Browser"].find((a) =>
      existsSync(`/Applications/${a}.app`),
    );
    return !!app && spawnSync("open", ["-a", app, url]).status === 0;
  }
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  const p = spawn(cmd, args, { stdio: "ignore", detached: true });
  p.on("error", () => {});
  p.unref();
  return true;
}

let site;
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  await site?.stop();
  process.exit(code);
}
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(s, () => {
    if (!stopping) console.log("\nStopping. The demo's data is removed.");
    stop();
  }); // npm passes a second one on

try {
  console.log("1/3  Building the app…");
  await run("vite/bin/vite.js", ["build", "--logLevel", "error"]);
  console.log("2/3  Starting it on this computer…");
  site = await startSite(await freePort(Number(process.env.PORT) || 4747));
  console.log("3/3  Making the invented trip…");
  const { invite, ownerLink } = await fillSite(site);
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
  await site.ended;
  if (!stopping) {
    console.error("The app stopped by itself.");
    await stop(1);
  }
} catch (e) {
  await site?.stop();
  sayAndStop(`The demo could not start.\n${e.message}`);
}
