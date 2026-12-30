#!/usr/bin/env node
// npm run setup: put the app on your own Cloudflare account, the first time. It asks for the site's name, signs you in (in
// the browser), makes the setup secret, builds the app and sends it. Afterwards `npm run deploy` is enough. The steps are
// in main(), at the end.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { ROOT, checkTools, run, sayAndStop } from "./demo/site.mjs";

/* ---------- wrangler, Cloudflare's own tool ---------- */
const WRANGLER = process.env.WRANGLER || join(ROOT, "node_modules/wrangler/bin/wrangler.js"); // another one: for the test
const CONFIG = ["-c", "wrangler.jsonc"];
/** CLOUDFLARE_ACCOUNT_ID, once it is known: every later call of wrangler gets it. */
const accountEnv = {};

/** Run wrangler. ask: the person sees it and can answer; otherwise its output comes back. */
const wrangler = (args, { ask = false, env = {} } = {}) =>
  spawnSync(process.execPath, [WRANGLER, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ask ? "inherit" : ["ignore", "pipe", "pipe"],
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true", ...accountEnv, ...env },
  });

/** Is the site there, and does it have a setup secret? is: "yes", "no secret", "no site" or "unknown"; said: wrangler's words. */
function lookForSite() {
  const result = wrangler(["secret", "list", ...CONFIG]);
  const said = `${result.stderr || ""}${result.stdout || ""}`;
  if (result.status === 0) return { is: result.stdout.includes('"SETUP_SECRET"') ? "yes" : "no secret", said };
  return { is: /not found|does not exist|10007/i.test(said) ? "no site" : "unknown", said };
}

/* ---------- questions ---------- */
/** Ask until check() accepts a line; undefined when there is nobody to answer. */
const question = (text, check) =>
  new Promise((answer) => {
    const terminal = createInterface({ input: process.stdin, output: process.stdout, prompt: text });
    terminal.on("close", () => answer(undefined));
    terminal.on("SIGINT", () => {
      console.log();
      process.exit(130);
    });
    terminal.on("line", (line) => {
      const accepted = check(line.trim());
      if (!accepted) return terminal.prompt();
      answer(accepted);
      terminal.close();
    });
    terminal.prompt();
  });

/* ---------- the site's name ---------- */
const CONFIG_FILE = join(ROOT, "wrangler.jsonc");
/** The name in wrangler.jsonc as the project comes. Another one there was chosen by somebody. */
const DEFAULT_NAME = "tripopotamus";
/** The line of the name: the first "name" in the file that begins a line. ("name" of a binding is inside its line.) */
const NAME_LINE = /^(\s*"name":\s*")([^"]*)(")/m;
/** What Cloudflare takes as the first part of an address. */
const SITE_NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** Ask for the name and write it into wrangler.jsonc. Passkeys belong to the address it becomes a part of, so it has to be
 *  right before the first one is made. Not asked: without a terminal, and when the name was changed already. That one is
 *  said again, with how to change it: once there are passkeys it is too late. */
async function chooseName() {
  const config = readFileSync(CONFIG_FILE, "utf8");
  const chosen = NAME_LINE.exec(config)?.[2];
  if (chosen !== DEFAULT_NAME) {
    console.log(`The name of your site is "${chosen}": it becomes part of its address, and passkeys belong to the address.
Another one? Press Ctrl+C, change "name" in wrangler.jsonc, and run npm run setup again.\n`);
    return;
  }
  if (!process.stdin.isTTY) return;
  console.log(
    "The name becomes part of your site's address. Choose one you will keep: passkeys belong to the address.",
  );
  const name = await question(`Name of your site (part of its address) [${DEFAULT_NAME}]: `, (line) => {
    const wanted = line.toLowerCase() || DEFAULT_NAME;
    if (SITE_NAME.test(wanted)) return wanted;
    console.log("  Letters a to z, digits and hyphens, up to 63, with a letter or digit first and last.");
  });
  if (!name) sayAndStop("No name chosen, and nothing was sent. Run npm run setup again.");
  if (name !== DEFAULT_NAME) {
    writeFileSync(
      CONFIG_FILE,
      config.replace(NAME_LINE, (_line, start, _old, end) => start + name + end),
    );
    console.log(`     "${name}" is now the name in wrangler.jsonc.`);
  }
}

/* ---------- step 1: the account ---------- */
/** Sign in, if needed. Gives the accounts this person can use. */
function signIn() {
  let whoami = wrangler(["whoami", "--json"]);
  if (whoami.status !== 0) {
    console.log("     Your browser opens: sign in and press Allow.");
    if (wrangler(["login"], { ask: true }).status !== 0)
      sayAndStop("Not signed in to Cloudflare. Run npm run setup again.");
    whoami = wrangler(["whoami", "--json"]);
  }
  try {
    return JSON.parse(whoami.stdout).accounts || [];
  } catch {
    return []; // wrangler says what is wrong, in the next step
  }
}

/** The account in the environment or in wrangler.jsonc, if somebody put one there. */
const presetAccountId = () =>
  process.env.CLOUDFLARE_ACCOUNT_ID || /^\s*"account_id":\s*"(\w+)"/m.exec(readFileSync(CONFIG_FILE, "utf8"))?.[1];

/**
 * Which account the site is for. Someone can belong to several (a client's, an employer's). Wrangler can only ask which
 * one when it has the terminal, so ask here, once, and tell it from then on.
 */
async function chooseAccount(accounts) {
  const presetId = presetAccountId();
  let chosen = presetId ? accounts.find((account) => account.id === presetId) : accounts[0];
  if (!presetId && accounts.length > 1) {
    const list = accounts.map((account, i) => `       ${i + 1}  ${account.name}`).join("\n");
    console.log(`\n     You can use several accounts:\n${list}\n`);
    chosen = await question(`     Which one is the site for? Type its number (1 to ${accounts.length}): `, (line) =>
      /^\d+$/.test(line) ? accounts[Number(line) - 1] : undefined,
    );
    if (!chosen) sayAndStop("No account chosen, and nothing was sent. Run npm run setup again.");
  }
  if (chosen) {
    accountEnv.CLOUDFLARE_ACCOUNT_ID = chosen.id;
    console.log(`     Using the account "${chosen.name}".`);
  }
  return chosen;
}

/** Never replace the secret of a site that is there already: it may hold trips, and somebody has the old secret. */
async function refuseExistingSite() {
  const site = lookForSite();
  if (site.is === "yes")
    sayAndStop(`This account has a site with this name already, with its setup secret.
  To send a new version:         npm run deploy
  To choose a new setup secret:  npx wrangler secret put SETUP_SECRET
  To make another site beside it: change "name" in wrangler.jsonc, then npm run setup
Did an earlier try stop before you saw the secret? Then do both: first choose a new one, of 20 characters or more, and
keep it in your password manager. Then run npm run deploy.`);
  if (site.is === "unknown")
    sayAndStop(`Cloudflare could not say whether the site exists already:\n${site.said.slice(-800)}`);
  if (site.is === "no secret") return askToReplace();
}
/** Something with this name is there, without a setup secret: an earlier try, or something else that would be lost. */
async function askToReplace() {
  const name = NAME_LINE.exec(readFileSync(CONFIG_FILE, "utf8"))?.[2];
  console.log(`
     This account already has a Worker named "${name}", without a setup secret. Is it from an earlier try with
     Tripopotamus? If it is anything else, sending this would replace it.`);
  const reply = await question(`     Replace "${name}"? (yes or no): `, (line) =>
    /^(yes|no)$/i.exec(line)?.[0].toLowerCase(),
  );
  if (reply !== "yes")
    sayAndStop(
      'Nothing was sent. Change "name" in wrangler.jsonc to a name you do not use yet, then run npm run setup.',
    );
}

/* ---------- step 2: the app ---------- */
async function buildApp() {
  if (process.env.SKIP_BUILD) return;
  await run("vite/bin/vite.js", ["build", "--logLevel", "error"]).catch((e) =>
    sayAndStop(`The app could not be built.\n${e.message}`),
  );
}

/* ---------- step 3: sending it ---------- */
/** What people need to know of the setup secret (it is used up by the passkey it makes: worker/host/passkeys.ts). The same
 *  words are in package.json, .dev.vars.example and docs/MIGRATE.md. */
const ABOUT_SECRET = `It works once, for your first passkey. Then add a second passkey on another device. If you lose them all, set a new
secret at Cloudflare and open /setup again. Until you have used it, don't show it to anyone.`;

/** The site's address, from the file in which wrangler notes what it did. Throws when there is no such file. */
function addressIn(outputFile) {
  const deploy = readFileSync(outputFile, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .find((entry) => entry.type === "deploy");
  return (deploy?.targets || [])
    .map((target) => (/^https:\/\//.test(target) ? target : `https://${target}`))
    .find((target) => URL.canParse(target))
    ?.replace(/\/$/, "");
}

/** Send the app with its secret. Gives {sent, address}; no address when wrangler didn't note it (it has printed it). */
function sendSite(secret) {
  const folder = mkdtempSync(join(tmpdir(), "tripopotamus-setup-"));
  const secretFile = join(folder, "secret.json");
  const outputFile = join(folder, "out");
  for (const signal of ["SIGINT", "SIGHUP"]) process.on(signal, () => {}); // Ctrl+C stops wrangler; what follows must still be said
  try {
    // the secret goes through a file only this user can read, never through the command line
    writeFileSync(secretFile, JSON.stringify({ SETUP_SECRET: secret }), { mode: 0o600 });
    const deploy = wrangler(["deploy", ...CONFIG, "--secrets-file", secretFile], {
      ask: true,
      env: { WRANGLER_OUTPUT_FILE_PATH: outputFile },
    });
    let address;
    try {
      address = addressIn(outputFile);
    } catch {
      /* it is in what wrangler printed */
    }
    return { sent: deploy.status === 0, address };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * Wrangler said no. It sends the site with its secret first, and only then asks about the subdomain, so the site can be
 * there all the same: then the secret must be shown, or nobody would have it.
 */
function stopUnfinished(secret, accountHint) {
  const site = lookForSite().is;
  if (site === "no site" || site === "no secret")
    sayAndStop("Cloudflare did not take it (see above). Nothing is lost: run npm run setup again.");
  const isThere = site === "yes";
  const where = isThere ? "the site is at Cloudflare already" : "the site may be at Cloudflare already";
  const ifClosed = isThere
    ? ""
    : `
If /setup says that setup is closed, the secret did not arrive: npx wrangler secret put SETUP_SECRET, and paste it.`;
  sayAndStop(`It is not finished (see above), but ${where}, with this setup secret.
It is shown only this once. Save it in your password manager now:

  ${secret}

${ABOUT_SECRET}

Then run:  npm run deploy${accountHint}
If that asks to register a workers.dev subdomain, answer yes and choose any name. It prints your address. Open that
address with /setup at the end, paste the setup secret, press Continue, and create your passkey.${ifClosed}`);
}

/** The last words: the address, the secret (this once), and what to do next. */
function sayReady(address, secret, accountHint) {
  console.log(`
Your site is ready: ${address || "at the address above"}

Your setup secret, shown only this once. Save it in your password manager now:

  ${secret}

${ABOUT_SECRET}

Next:
  1. Open ${address || "<your address>"}/setup, paste the setup secret, press Continue, and create your passkey.
     (A new address can need a minute or two before it answers.)
  2. Make your first trip.

To send a new version later: npm run deploy${accountHint}`);
}

async function main() {
  checkTools();
  await chooseName();

  console.log("1/3  Your Cloudflare account (free: https://dash.cloudflare.com/sign-up)");
  const accounts = signIn();
  const account = await chooseAccount(accounts);
  await refuseExistingSite();

  console.log("2/3  Building the app…");
  await buildApp();

  console.log(
    "3/3  Sending it to Cloudflare. If it asks to register a workers.dev subdomain, answer yes and choose any name: it becomes part of your address.\n",
  );
  const secret = randomBytes(24).toString("base64url");
  const { sent, address } = sendSite(secret);

  const accountHint = accounts.length > 1 && account ? `\n(If it asks for the account: "${account.name}".)` : "";
  if (!sent) stopUnfinished(secret, accountHint);
  sayReady(address, secret, accountHint);
}
await main();
