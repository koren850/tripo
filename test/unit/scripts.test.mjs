// The scripts a person runs: npm run demo (its trip), npm run setup (with a stand-in for wrangler: nothing reaches
// Cloudflare) and npm run update (with small repositories made here).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { openArchive } from "../../lib/archive.js";
import { checkWrite, placeContext } from "../../lib/schema.js";
import { inBounds, countTiles, OFFLINE } from "../../lib/geo.js";
import { tripCategories } from "../../lib/shared.js";
import { PEOPLE, demoArchive } from "../../scripts/demo/trip.mjs";

const script = (name) => fileURLToPath(new URL(`../../scripts/${name}`, import.meta.url)), temp = mkdtempSync(join(tmpdir(), "tm-scripts-"));
after(() => rmSync(temp, { recursive: true, force: true }));

test("the demo's trip: every document is one the app would accept, every photo is there", async () => {
  const now = Date.UTC(2027, 3, 11, 12), a = await openArchive(await demoArchive(now)), of = (col) => a.docs.filter((d) => d.col === col);
  assert.deepEqual(a.skipped, []);
  const config = a.docs.find((d) => d.id === "config").data, cats = tripCategories(config), ids = new Set(PEOPLE.map(([id]) => id));
  assert.equal(config.start, "2027-04-10");
  assert.ok(countTiles(config.offline.bounds) < OFFLINE.maxTiles);
  assert.ok(of("places").length >= 25);
  for (const { id, data } of of("places")) {
    const r = checkWrite("places", id, "create", data, placeContext(config));
    assert.ok(!("error" in r), `${id}: ${"message" in r ? r.message : ""}`);
    assert.ok(cats[data.cat] && (data.cat === "stay" || cats[data.cat].subs.some(([k]) => k === data.sub)), `${id}: ${data.cat}/${data.sub}`);
    assert.ok(inBounds(data.lat, data.lng, config.bounds), id);
    for (const p of data.guests || []) assert.ok(ids.has(p), id);
    for (const img of [data.img, ...(data.imgs || [])]) for (const s of ["", "-s"]) assert.ok(a.media.some((m) => m.id === img.slice(6) + s), `${id}: ${img}`);
  }
  for (const { id } of of("marks")) { const [place, person] = id.split("."); assert.ok(of("places").some((p) => p.id === place) && ids.has(person), id); }
});

/* ---------- npm run setup ---------- */
const stub = join(temp, "wrangler.mjs"), log = join(temp, "log");
writeFileSync(stub, `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const a = process.argv.slice(2), at = a.indexOf("--secrets-file"), how = process.env.HOW;
appendFileSync(process.env.LOG, JSON.stringify({ a, secret: at > 0 ? JSON.parse(readFileSync(a[at + 1], "utf8")).SETUP_SECRET : undefined }) + "\\n");
if (a[0] === "whoami") process.exit(how === "stranger" ? 1 : 0);
if (a[0] === "secret") { if (how === "again") console.log('[{ "name": "SETUP_SECRET", "type": "secret_text" }]'); else { console.error(how === "down" ? "fetch failed" : 'Worker "tripopotamus" not found.'); process.exit(1); } }
if (a[0] === "deploy") writeFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, '{"type":"wrangler-session"}\\n{"type":"deploy","targets":["https://tripopotamus.example.workers.dev"]}\\n');
`);
const setup = (how) => {
  writeFileSync(log, "");
  const r = spawnSync(process.execPath, [script("setup.mjs")], { encoding: "utf8", env: { ...process.env, WRANGLER: stub, HOW: how, LOG: log, SKIP_BUILD: "1" } });
  return { ...r, calls: readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) };
};
test("npm run setup: signs in when needed, sends the site with a new secret, and says where it is", () => {
  const r = setup("stranger"), deploy = r.calls.at(-1);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.calls.map((c) => c.a[0]), ["whoami", "login", "secret", "deploy"]);
  assert.ok(deploy.secret.length >= 20 && r.stdout.includes(deploy.secret), "the secret is shown, once");
  assert.equal(r.stdout.split(deploy.secret).length, 2);
  assert.ok(!deploy.a.join(" ").includes(deploy.secret), "never on the command line");
  assert.ok(!existsSync(deploy.a[deploy.a.indexOf("--secrets-file") + 1]), "its file is gone");
  assert.match(r.stdout, /https:\/\/tripopotamus\.example\.workers\.dev\/setup/);
});
test("npm run setup never replaces the secret of a site that is there, nor when Cloudflare can't say", () => {
  for (const how of ["again", "down"]) { const r = setup(how); assert.equal(r.status, 1, how); assert.ok(!r.calls.some((c) => c.a[0] === "deploy"), how); }
});

/* ---------- npm run update ---------- */
const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@users.noreply.github.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@users.noreply.github.com" };
const git = (cwd, ...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: "pipe" }).trim();
const put = (dir, files) => { for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text); };
const commit = (dir, message) => { git(dir, "add", "-A"); git(dir, "commit", "-qm", message); };
const pkg = (version) => JSON.stringify({ version, repository: { url: "git+https://example.com/x.git" } }, null, 2) + "\n";
const LINES = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\n";
const upstream = join(temp, "upstream");
mkdirSync(upstream); git(upstream, "init", "-qb", "main");
put(upstream, { "package.json": pkg("2.0.0"), "app.txt": LINES, "old.txt": "x\n" }); commit(upstream, "2.0.0"); git(upstream, "tag", "v2.0.0");
rmSync(join(upstream, "old.txt")); put(upstream, { "package.json": pkg("2.0.1"), "app.txt": LINES.replace("one", "ONE"), "new.txt": "new\n" }); commit(upstream, "2.0.1"); git(upstream, "tag", "v2.0.1");
put(upstream, { "package.json": pkg("2.0.10"), "app.txt": LINES.replace("one", "ONE").replace("nine", "NINE") }); commit(upstream, "2.0.10"); git(upstream, "tag", "v2.0.10"); git(upstream, "tag", "v3.0.0-beta");

/** A copy at 2.0.0, with its history or, like the button's, without. */
function copy(name, { history }) {
  const dir = join(temp, name);
  git(temp, "clone", "-q", upstream, dir); git(dir, "reset", "-q", "--hard", "v2.0.0");
  for (const t of git(dir, "tag").split("\n")) git(dir, "tag", "-d", t);
  if (!history) { rmSync(join(dir, ".git"), { recursive: true }); git(dir, "init", "-qb", "main"); commit(dir, "Initial commit"); }
  return dir;
}
const update = (dir, ...args) => spawnSync(process.execPath, [script("update.mjs"), ...args], { encoding: "utf8", env: { ...env, UPDATE_DIR: dir, UPSTREAM: upstream } });
const text = (dir, f) => readFileSync(join(dir, f), "utf8");

for (const history of [true, false]) test(`npm run update, a copy ${history ? "with" : "without"} the project's history`, () => {
  const dir = copy(`copy-${history}`, { history });
  put(dir, { "app.txt": LINES.replace("five", "mine") }); // not saved in git yet
  assert.match(update(dir).stderr, /Commit them first/);
  commit(dir, "mine");
  const r = update(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /from v2\.0\.0 to v2\.0\.10/, "2.0.10 comes after 2.0.1, and a beta is no release");
  assert.equal(text(dir, "app.txt"), LINES.replace("one", "ONE").replace("nine", "NINE").replace("five", "mine"));
  assert.ok(existsSync(join(dir, "new.txt")) && !existsSync(join(dir, "old.txt")));
  assert.equal(git(dir, "status", "--porcelain"), "");
  assert.match(update(dir).stdout, /That is the newest/);
});
test("npm run update: a clash changes nothing, unless asked", () => {
  for (const history of [true, false]) {
    const dir = copy(`clash-${history}`, { history });
    put(dir, { "app.txt": LINES.replace("one", "my one") }); commit(dir, "mine");
    const head = git(dir, "rev-parse", "HEAD"), r = update(dir);
    assert.equal(r.status, 1); assert.match(r.stderr, /Nothing was changed[\s\S]*app\.txt/);
    assert.equal(git(dir, "rev-parse", "HEAD"), head); assert.equal(git(dir, "status", "--porcelain"), "");
    assert.match(update(dir, "--keep").stderr, /Solve them/); assert.match(text(dir, "app.txt"), /<<<<<<<[\s\S]*my one/);
  }
  assert.match(update(copy("which", { history: false }), "v2.0.1").stdout, /to v2\.0\.1/);
  assert.match(update(copy("none", { history: true }), "v9.9.9").stderr, /no release v9\.9\.9/);
});
