// The recording of `npm run setup`. The real scripts/setup.mjs runs, and what it prints is drawn as a terminal. Only
// Cloudflare is not there: a small stand-in takes the place of wrangler, as in the unit tests, so nothing is sent.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../demo/site.mjs";
import { frame } from "./frames.mjs";
import { SHOWN_SITE } from "./stage.mjs";

const SIZE = { width: 760, height: 500 };

/** Answers as wrangler does for someone with one account and no site yet. It prints nothing of its own. */
const STAND_IN = `import { existsSync, writeFileSync } from "node:fs";
const [command] = process.argv.slice(2);
const signedIn = process.env.STAND_IN_STATE;
if (command === "login") writeFileSync(signedIn, "");
if (command === "whoami") {
  if (!existsSync(signedIn)) process.exit(1);
  console.log(JSON.stringify({ accounts: [{ id: "a1", name: "Anna's account" }] }));
}
if (command === "secret") {
  console.error("Worker not found.");
  process.exit(1);
}
if (command === "deploy")
  writeFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, JSON.stringify({ type: "deploy", targets: ["https://${SHOWN_SITE}"] }));
`;

/** Run npm run setup with the stand-in, and give all it printed. The name of the site is left as it is offered. */
async function setupOutput() {
  const folder = mkdtempSync(join(tmpdir(), "tripopotamus-shots-"));
  try {
    const standIn = join(folder, "wrangler.mjs");
    writeFileSync(standIn, STAND_IN);
    const { CLOUDFLARE_ACCOUNT_ID: _, ...env } = process.env;
    const p = spawn(
      process.execPath,
      // It asks for the name only when someone sits at a terminal.
      ["--import", "data:text/javascript,process.stdin.isTTY=true", join(ROOT, "scripts/setup.mjs")],
      {
        cwd: folder,
        env: { ...env, WRANGLER: standIn, STAND_IN_STATE: join(folder, "in"), SKIP_BUILD: "1" },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let out = "";
    let problem = "";
    p.stdout.on("data", (d) => {
      out += d;
    });
    p.stderr.on("data", (d) => {
      problem += d;
    });
    p.stdin.end("\n"); // Enter
    const code = await new Promise((r) => p.on("close", r));
    if (code) throw new Error(`npm run setup: ${problem || out}`);
    return out;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** The output in the parts in which it appears, with the secret covered. */
function parts(output) {
  const secret = /^ {2}([\w-]{32})$/m.exec(output)?.[1];
  if (!secret) throw new Error("npm run setup showed no secret");
  const text = output.replaceAll(secret, "•".repeat(32)).replace(/^(Name of your site.*?\]: )/m, "$1\n");
  const starts = ["1/3 ", "2/3 ", "3/3 ", "Your site is ready", "Next:"].map((words) => {
    const at = text.indexOf(words);
    if (at < 0) throw new Error(`npm run setup doesn't say "${words}" any more`);
    return at;
  });
  return [0, ...starts].map((at, i, all) => text.slice(at, all[i + 1]));
}

/** The frames for frames.mjs. device: a new page. */
export async function terminalFrames(device) {
  const p = await device({ viewport: SIZE, deviceScaleFactor: 2 });
  await p.setContent(`<!doctype html><style>
    body { margin: 0; height: 100vh; display: flex; flex-direction: column; background: #12262b; color: #e6f0ef; }
    header { flex: none; height: 34px; background: #1d3a41; display: flex; gap: 8px; align-items: center; padding: 0 14px; }
    header i { width: 11px; height: 11px; border-radius: 50%; background: #4b6a70; }
    div { flex: 1; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-start; }
    div.full { justify-content: flex-end; }
    pre { flex: none; margin: 0; padding: 16px 20px; font: 15px/1.5 ui-monospace, Menlo, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
    b { color: #ffd84d; font-weight: 600; }
  </style><header><i></i><i></i><i></i></header><div><pre></pre></div>`);
  const [name, account, building, sending, ready, next] = parts(await setupOutput());
  const frames = [];
  let shown = "";
  const step = async (more, words, ms, isStill = false) => {
    shown += more;
    await p.evaluate((text) => {
      const pre = document.querySelector("pre");
      pre.textContent = text;
      // the lines that matter most, in yellow
      pre.innerHTML = pre.innerHTML.replace(/^(\$ .*|Your site is ready.*| {2}•+)$/gm, "<b>$1</b>");
      const box = document.querySelector("div");
      box.className = pre.offsetHeight > box.offsetHeight ? "full" : ""; // a terminal shows its end
    }, shown);
    const png = await p.screenshot();
    frames.push({ png: await frame({ screens: [{ png, ...SIZE }], words }), ms, still: isStill });
  };
  await step("$ npm run setup\n", "In the folder of the project, type npm run setup", 2200);
  await step(name, "It asks for a name, a part of your address. Choose one you will keep", 3200);
  await step(account, "Your browser opens: sign in to Cloudflare and press Allow", 2800);
  await step(building, "It builds the app…", 1200);
  await step(sending, "…and sends it to your account", 2200);
  await step(ready, "Your site is ready. Save the setup secret in your password manager. (Here it is covered.)", 4500);
  await step(next, "Then open your address with /setup at the end", 4500, true);
  return frames;
}
