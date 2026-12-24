#!/usr/bin/env node
// npm run setup: put the app on your own Cloudflare account, the first time. It signs you in (in the browser), makes the
// setup secret, builds the app and sends it. Afterwards `npm run deploy` is enough.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { ROOT, checkTools, run, sayAndStop } from "./demo/site.mjs";

checkTools();
const tool = process.env.WRANGLER || join(ROOT, "node_modules/wrangler/bin/wrangler.js"); // another one: for the test
const account = {}; // CLOUDFLARE_ACCOUNT_ID, once it is known
/** ask: the person sees it and can answer; otherwise its output comes back. */
const wrangler = (args, { ask = false, env = {} } = {}) =>
  spawnSync(process.execPath, [tool, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ask ? "inherit" : ["ignore", "pipe", "pipe"],
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", ...account, ...env },
  });
const config = ["-c", "wrangler.jsonc"];
/** Is the site there, and does it have a setup secret? "yes", "no secret", "no site", or "unknown" with what was said. */
function site() {
  const r = wrangler(["secret", "list", ...config]);
  const said = `${r.stderr || ""}${r.stdout || ""}`;
  if (r.status === 0) return { is: r.stdout.includes('"SETUP_SECRET"') ? "yes" : "no secret", said };
  return { is: /not found|does not exist|10007/i.test(said) ? "no site" : "unknown", said };
}
/** Ask until check() accepts a line; undefined when there is nobody to answer. */
const question = (text, check) =>
  new Promise((yes) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: text });
    rl.on("close", () => yes(undefined)).on("SIGINT", () => {
      console.log();
      process.exit(130);
    });
    rl.on("line", (line) => {
      const v = check(line.trim());
      if (v) {
        yes(v);
        rl.close();
      } else rl.prompt();
    });
    rl.prompt();
  });

console.log("1/3  Your Cloudflare account (free: https://dash.cloudflare.com/sign-up)");
let me = wrangler(["whoami", "--json"]);
if (me.status !== 0) {
  console.log("     Your browser opens: sign in and press Allow.");
  if (wrangler(["login"], { ask: true }).status !== 0)
    sayAndStop("Not signed in to Cloudflare. Run npm run setup again.");
  me = wrangler(["whoami", "--json"]);
}
// Someone can belong to several accounts (a client's, an employer's). Wrangler can only ask which one when it has the
// terminal, so ask here, once, and tell it from then on.
let accounts = [];
try {
  accounts = JSON.parse(me.stdout).accounts || [];
} catch {
  /* wrangler says what is wrong, below */
}
const fixed =
  process.env.CLOUDFLARE_ACCOUNT_ID ||
  /^\s*"account_id":\s*"(\w+)"/m.exec(readFileSync(join(ROOT, "wrangler.jsonc"), "utf8"))?.[1];
let chosen = fixed ? accounts.find((a) => a.id === fixed) : accounts[0];
if (!fixed && accounts.length > 1) {
  console.log(
    `\n     You can use several accounts:\n${accounts.map((a, i) => `       ${i + 1}  ${a.name}`).join("\n")}\n`,
  );
  chosen = await question(`     Which one is the site for? Type its number (1 to ${accounts.length}): `, (line) =>
    /^\d+$/.test(line) ? accounts[Number(line) - 1] : undefined,
  );
  if (!chosen) sayAndStop("No account chosen, and nothing was sent. Run npm run setup again.");
}
if (chosen) {
  account.CLOUDFLARE_ACCOUNT_ID = chosen.id;
  console.log(`     Using the account "${chosen.name}".`);
}

// Never replace the secret of a site that is there already: it may hold trips, and somebody has the old secret.
const have = site();
if (have.is === "yes")
  sayAndStop(`This account has the site already, with its setup secret.
  To send a new version:         npm run deploy
  To choose a new setup secret:  npx wrangler secret put SETUP_SECRET
Did an earlier try stop before you saw the secret? Then do both: first choose a new one, of 20 characters or more, and
keep it in your password manager. Then run npm run deploy.`);
if (have.is === "unknown")
  sayAndStop(`Cloudflare could not say whether the site exists already:\n${have.said.slice(-800)}`);

console.log("2/3  Building the app…");
if (!process.env.SKIP_BUILD)
  await run("vite/bin/vite.js", ["build", "--logLevel", "error"]).catch((e) =>
    sayAndStop(`The app could not be built.\n${e.message}`),
  );

console.log(
  "3/3  Sending it to Cloudflare. If it asks to register a workers.dev subdomain, answer yes and choose any name: it becomes part of your address.\n",
);
const dir = mkdtempSync(join(tmpdir(), "tripopotamus-setup-"));
const secret = randomBytes(24).toString("base64url");
let address, sent;
for (const s of ["SIGINT", "SIGHUP"]) process.on(s, () => {}); // Ctrl+C stops wrangler; what follows must still be said
try {
  // the secret goes through a file only this user can read, never through the command line
  writeFileSync(join(dir, "secret.json"), JSON.stringify({ SETUP_SECRET: secret }), { mode: 0o600 });
  sent =
    wrangler(["deploy", ...config, "--secrets-file", join(dir, "secret.json")], {
      ask: true,
      env: { WRANGLER_OUTPUT_FILE_PATH: join(dir, "out") },
    }).status === 0;
  try {
    const targets =
      readFileSync(join(dir, "out"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
        .find((l) => l.type === "deploy")?.targets || [];
    address = targets
      .map((t) => (/^https:\/\//.test(t) ? t : `https://${t}`))
      .find((t) => URL.canParse(t))
      ?.replace(/\/$/, "");
  } catch {
    /* it is in what wrangler printed */
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const which = accounts.length > 1 && chosen ? `\n(If it asks for the account: "${chosen.name}".)` : "";
if (!sent) {
  // Wrangler sends the site with its secret first, and only then asks about the subdomain. So it can be there all the same.
  const now = site().is;
  if (now === "no site" || now === "no secret")
    sayAndStop("Cloudflare did not take it (see above). Nothing is lost: run npm run setup again.");
  sayAndStop(`It is not finished (see above), but ${now === "yes" ? "the site is at Cloudflare already" : "the site may be at Cloudflare already"}, with this setup secret.
It is shown only this once. Save it in your password manager now:

  ${secret}

Then run:  npm run deploy${which}
If that asks to register a workers.dev subdomain, answer yes and choose any name. It prints your address. Open that
address with /setup at the end, paste the setup secret, press Continue, and create your passkey.${
    now === "yes"
      ? ""
      : `
If /setup says that setup is closed, the secret did not arrive: npx wrangler secret put SETUP_SECRET, and paste it.`
  }`);
}

console.log(`
Your site is ready: ${address || "at the address above"}

Your setup secret, shown only this once. Save it in your password manager now:

  ${secret}

Next:
  1. Open ${address || "<your address>"}/setup, paste the setup secret, press Continue, and create your passkey.
     (A new address can need a minute or two before it answers.)
  2. Make your first trip.

With the setup secret you can always get back in. Whoever has it can manage your site, so don't send it to anyone.
To send a new version later: npm run deploy${which}`);
