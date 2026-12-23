#!/usr/bin/env node
// npm run setup: put the app on your own Cloudflare account, the first time. It signs you in (in the browser), makes the
// setup secret, builds the app and sends it. Afterwards `npm run deploy` is enough.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, checkTools, run, sayAndStop } from "./demo/site.mjs";

checkTools();
const tool = process.env.WRANGLER || join(ROOT, "node_modules/wrangler/bin/wrangler.js"); // another one: for the test
/** ask: the person sees it and can answer; otherwise its output comes back. */
const wrangler = (args, { ask = false, env = {} } = {}) => spawnSync(process.execPath, [tool, ...args], { cwd: ROOT, encoding: "utf8", stdio: ask ? "inherit" : ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false", ...env } });
const config = ["-c", "wrangler.jsonc"];

console.log("1/3  Your Cloudflare account (free: https://dash.cloudflare.com/sign-up)");
if (wrangler(["whoami", "--json"]).status !== 0) {
  console.log("     Your browser opens: sign in and press Allow.");
  if (wrangler(["login"], { ask: true }).status !== 0) sayAndStop("Not signed in to Cloudflare. Run npm run setup again.");
}
// Never replace the secret of a site that is there already: it may hold trips, and somebody has the old secret.
const have = wrangler(["secret", "list", ...config]);
if (have.status === 0 && have.stdout.includes('"SETUP_SECRET"')) sayAndStop(`This account has the site already, with its setup secret.
  To send a new version:         npm run deploy
  To choose a new setup secret:  npx wrangler secret put SETUP_SECRET`);

if (have.status !== 0 && !/not found|does not exist|10007/i.test(have.stderr + have.stdout)) sayAndStop(`Cloudflare could not say whether the site exists already:\n${(have.stderr || have.stdout).slice(-800)}`);

console.log("2/3  Building the app…");
if (!process.env.SKIP_BUILD) await run("vite/bin/vite.js", ["build", "--logLevel", "error"]).catch((e) => sayAndStop(`The app could not be built.\n${e.message}`));

console.log("3/3  Sending it to Cloudflare. If it asks for a workers.dev subdomain, choose any name: it becomes part of your address.\n");
const dir = mkdtempSync(join(tmpdir(), "tripopotamus-setup-")), secret = randomBytes(24).toString("base64url");
let address, sent;
try { // the secret goes through a file only this user can read, never through the command line
  writeFileSync(join(dir, "secret.json"), JSON.stringify({ SETUP_SECRET: secret }), { mode: 0o600 });
  sent = wrangler(["deploy", ...config, "--secrets-file", join(dir, "secret.json")], { ask: true, env: { WRANGLER_OUTPUT_FILE_PATH: join(dir, "out") } }).status === 0;
  try {
    const targets = readFileSync(join(dir, "out"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((l) => l.type === "deploy")?.targets || [];
    address = targets.map((t) => (/^https:\/\//.test(t) ? t : `https://${t}`)).find((t) => URL.canParse(t))?.replace(/\/$/, "");
  } catch { /* it is in what wrangler printed */ }
} finally { rmSync(dir, { recursive: true, force: true }); }
if (!sent) sayAndStop("Cloudflare did not take it (see above). Nothing is lost: run npm run setup again.");

console.log(`
Your site is ready: ${address || "at the address above"}

Your setup secret, shown only this once. Save it in your password manager now:

  ${secret}

Next:
  1. Open ${address || "<your address>"}/setup, paste the setup secret, and create your passkey.
     (A new address can need a minute or two before it answers.)
  2. Make your first trip.

With the setup secret you can always get back in. Whoever has it can manage your site, so don't send it to anyone.`);
