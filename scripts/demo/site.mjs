// The app on this computer with the invented trip in it, for scripts/demo.mjs and scripts/screenshots.mjs. Everything is
// kept in a temporary folder that is removed at the end. Nothing is sent to Cloudflare, and no account is needed.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The project's folder. */
export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const tool = (path) => join(ROOT, "node_modules", path);

/** Stop with something a person can act on. */
export function sayAndStop(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}
/** The right Node.js, and the packages in package-lock.json: the first time they are fetched here, so nobody has to know
 *  `npm ci`. Whoever imports this file must import packages only after calling it. */
export function checkTools() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 19))
    sayAndStop(
      `This needs Node.js 22.19 or newer, and this is ${process.versions.node}. Get it from https://nodejs.org`,
    );
  const there = () => existsSync(tool("wrangler/bin/wrangler.js")) && existsSync(tool("vite/bin/vite.js"));
  if (there()) return;
  console.log("The first time: getting what it needs (some minutes)…");
  const npm = process.env.npm_execpath || "";
  const args = ["ci", "--no-audit", "--no-fund", "--loglevel=error"];
  // `npm run` says where npm is. Started without it, look for npm the normal way (on Windows that needs a shell).
  const r = /npm-cli\.js$/.test(npm)
    ? spawnSync(process.execPath, [npm, ...args], { cwd: ROOT, stdio: "inherit" })
    : spawnSync("npm", args, { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0 || !there())
    sayAndStop("Not everything could be fetched (see above). Are you online? Then try again, or run:  npm ci");
}
/** What a computer without IPv6 says to ::1: it has no such address, or (switched off in the system) no such kind. */
const NO_SUCH_ADDRESS = ["EADDRNOTAVAIL", "EAFNOSUPPORT"];
const canListen = (port, host) =>
  new Promise((yes) => {
    const s = createServer().once("error", (/** @type {any} */ e) => yes(NO_SUCH_ADDRESS.includes(e.code)));
    s.listen(port, host, () => s.close(() => yes(true)));
  });
/** Asked for each address of this computer: on a Mac "all addresses" is free even while wrangler has one of them. */
async function free(port) {
  for (const host of [undefined, "127.0.0.1", "::1"]) if (!(await canListen(port, host))) return false;
  return true;
}
/** The first port from here on that nothing uses (its neighbour, 1000 higher, is for wrangler). */
export async function freePort(from) {
  for (let p = from; p < from + 50; p++) if ((await free(p)) && (await free(p + 1000))) return p;
  throw new Error(`no free port from ${from}`);
}

/** Run one of the tools, quietly; its output comes out only when it fails. */
export function run(path, args) {
  return new Promise((yes, no) => {
    const p = spawn(process.execPath, [tool(path), ...args], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (d) => {
      out += d;
    });
    p.stderr.on("data", (d) => {
      out += d;
    });
    p.on("close", (code) => (code ? no(new Error(out.slice(-3000))) : yes(out)));
  });
}

/** Start the built app: {url, secret, state, stop()}. It is ready when this returns. */
export async function startSite(port) {
  const state = mkdtempSync(join(tmpdir(), "tripopotamus-"));
  const secret = randomBytes(24).toString("base64url");
  const url = `http://localhost:${port}`;
  // A group of its own (not on Windows), so that stop() reaches the server wrangler starts too, and Ctrl+C comes to us first.
  const group = process.platform !== "win32";
  const p = spawn(
    process.execPath,
    [
      tool("wrangler/bin/wrangler.js"),
      "dev",
      "-c",
      "wrangler.jsonc",
      "--port",
      String(port),
      "--inspector-port",
      String(port + 1000),
      "--persist-to",
      state,
      "--var",
      `SETUP_SECRET:${secret}`,
    ],
    {
      cwd: ROOT,
      detached: group,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
    },
  );
  let log = "";
  let over = false;
  const keep = (d) => {
    log = (log + d).slice(-8000);
  };
  p.stdout.on("data", keep);
  p.stderr.on("data", keep);
  const ended = new Promise((r) =>
    p.on("close", () => {
      over = true;
      r(null);
    }),
  );
  const kill = (signal) => {
    try {
      if (group) process.kill(-Number(p.pid), signal);
      else p.kill(signal);
    } catch {
      /* already gone */
    }
  };
  async function stop() {
    if (!over) {
      kill("SIGTERM");
      await Promise.race([ended, new Promise((r) => setTimeout(r, 5000))]);
      kill("SIGKILL");
    }
    rmSync(state, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  const answers = () =>
    fetch(`${url}/setup`, { signal: AbortSignal.timeout(3000) }).then(
      (r) => r.ok,
      () => false,
    );
  for (const end = Date.now() + 120_000; ;) {
    if (await answers()) return { url, secret, state, stop, ended };
    if (over || Date.now() > end) {
      await stop();
      throw new Error(`the app didn't start:\n${log}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
}

/** Make a trip and bring an archive into it, the way the app does it. */
async function addTrip(site, host, body, archive) {
  const { newTrip } = await import("../../test/api/helpers.mjs");
  const { importTrip, openArchive } = await import("../../lib/archive.js");
  const trip = await newTrip(host, body);
  await importTrip(
    (path, init = {}) =>
      fetch(`${site.url}/t/${trip.id}/api/${path}`, {
        ...init,
        headers: { ...init.headers, Cookie: trip.owner.cookie(), Origin: site.url },
      }),
    await openArchive(archive),
  );
  return trip;
}
/** The second invented trip, for the pictures only: a hike from hut to hut (hike.mjs). */
export async function addHike(site, host) {
  const { ok } = await import("../../test/api/helpers.mjs");
  const { demoArchive } = await import("./trip.mjs");
  const { HIKE } = await import("./hike.mjs");
  const now = Date.now();
  const config = HIKE.config(now);
  const trip = await addTrip(
    site,
    host,
    { name: config.title, owner: "Anna", config: { city: config.city, start: config.start } },
    await demoArchive(now, HIKE),
  );
  return { trip, invite: async (person) => ok(await trip.api(trip.owner, "POST", "invites", { person })).join };
}
/** The invented trip in Lisbon. Gives {trip, invite(person)}. */
export async function addLisbon(site, host) {
  const { join: joinTrip, ok, phone } = await import("../../test/api/helpers.mjs");
  const { config, demoArchive } = await import("./trip.mjs");
  const now = Date.now();
  const { title, city, start } = config(now);
  const trip = await addTrip(
    site,
    host,
    { name: title, owner: "Anna", config: { city, start } },
    await demoArchive(now),
  );
  const invite = async (person) => ok(await trip.api(trip.owner, "POST", "invites", { person })).join;
  // Mia is in town already and has said where to meet; pins like hers are never part of a file.
  const mia = await joinTrip(phone(), await invite("mia"));
  ok(
    await trip.api(mia, "POST", "meet", {
      lat: 38.7109,
      lng: -9.1391,
      note: "By the tarts. I got us a table!",
      hours: 3,
    }),
  );
  return { trip, invite };
}
/** Put the invented trip into a site that has just started, the way the app does it. Gives an invitation for each person. */
export async function fillSite(site) {
  process.env.BASE = site.url;
  process.env.SETUP_SECRET = site.secret; // read when the helpers are loaded
  const { newHost, ok } = await import("../../test/api/helpers.mjs");
  const host = await newHost();
  const { trip, invite } = await addLisbon(site, host);
  return { trip, host, invite, ownerLink: async () => ok(await host.post(`/api/trips/${trip.id}/owner-link`)).join };
}
