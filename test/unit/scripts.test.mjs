// The scripts a person runs: npm run demo (its trip), npm run setup (with a stand-in for wrangler: nothing reaches
// Cloudflare) and npm run update (with small repositories made here).
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { openArchive } from "../../lib/archive.ts";
import { checkWrite, placeContext } from "../../lib/schema.ts";
import { inBounds, countTiles, OFFLINE } from "../../lib/geo.ts";
import { tripCategories } from "../../lib/shared.ts";
import { HIKE } from "../../scripts/demo/hike.mjs";
import { PEOPLE, demoArchive } from "../../scripts/demo/trip.mjs";

const script = (name) => fileURLToPath(new URL(`../../scripts/${name}`, import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "tm-scripts-"));
after(() => rmSync(temp, { recursive: true, force: true }));

for (const [name, trip, least] of /** @type {[string, any, number][]} */ ([
  ["Lisbon", undefined, 25],
  ["the hike", HIKE, 15],
]))
  test(`the invented trip, ${name}: every document is one the app would accept, every photo is there`, async () => {
    const now = Date.UTC(2027, 3, 11, 12);
    const a = await openArchive(await demoArchive(now, trip));
    const of = (col) => a.docs.filter((d) => d.col === col);
    assert.deepEqual(a.skipped, []);
    const config = a.docs.find((d) => d.id === "config").data;
    const cats = tripCategories(config);
    const ids = new Set(PEOPLE.map(([id]) => id));
    assert.equal(config.start, "2027-04-10");
    assert.ok(countTiles(config.offline.bounds) < OFFLINE.maxTiles);
    assert.ok(of("places").length >= least);
    for (const { id, data } of of("places")) {
      const r = checkWrite("places", id, "create", data, placeContext(config));
      assert.ok(!("error" in r), `${id}: ${"message" in r ? r.message : ""}`);
      assert.ok(
        cats[data.cat] && (data.cat === "stay" || cats[data.cat].subs.some(([k]) => k === data.sub)),
        `${id}: ${data.cat}/${data.sub}`,
      );
      assert.ok(inBounds(data.lat, data.lng, config.bounds), id);
      for (const p of data.guests || []) assert.ok(ids.has(p), id);
      for (const img of [data.img, ...(data.imgs || [])])
        for (const s of ["", "-s"])
          assert.ok(
            a.media.some((m) => m.id === img.slice(6) + s),
            `${id}: ${img}`,
          );
    }
    for (const { id } of of("marks")) {
      const [place, person] = id.split(".");
      assert.ok(of("places").some((p) => p.id === place) && ids.has(person), id);
    }
  });

/* ---------- the first time: npm run demo and npm run setup fetch the packages themselves ---------- */
test("without its packages, a script fetches them once, and says so when that fails", () => {
  const dir = join(temp, "fresh");
  const fake = join(temp, "npm-cli.js");
  const said = join(temp, "npm-args");
  cpSync(fileURLToPath(new URL("../../scripts", import.meta.url)), join(dir, "scripts"), { recursive: true });
  put(dir, {
    "package.json": '{"type":"module"}',
    "try.mjs": 'import { checkTools } from "./scripts/demo/site.mjs";\ncheckTools(); console.log("goes on");\n',
  });
  put(temp, {
    "npm-cli.js": `const { appendFileSync, mkdirSync, writeFileSync } = require("node:fs");
appendFileSync(${JSON.stringify(said)}, process.argv.slice(2).join(" ") + "\\n");
if (process.env.OFFLINE) process.exit(1);
for (const t of ["wrangler/bin/wrangler.js", "vite/bin/vite.js"]) { mkdirSync("node_modules/" + t.replace(/[^/]+$/, ""), { recursive: true }); writeFileSync("node_modules/" + t, ""); }
`,
  });
  const start = (more = {}, file = "try.mjs") =>
    spawnSync(process.execPath, [join(dir, file)], {
      encoding: "utf8",
      env: { ...process.env, npm_execpath: fake, ...more },
    });
  const offline = start({ OFFLINE: "1" });
  assert.equal(offline.status, 1);
  assert.match(offline.stderr, /npm ci/);
  assert.doesNotMatch(offline.stdout, /goes on/);
  // the real scripts get as far as this too, without any package
  for (const name of ["demo", "setup", "screenshots"])
    assert.match(start({ OFFLINE: "1" }, `scripts/${name}.mjs`).stderr, /Not everything could be fetched/, name);
  const first = start();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /The first time[\s\S]*goes on/);
  const calls = readFileSync(said, "utf8");
  assert.match(calls, /^ci /);
  assert.equal(start().stdout, "goes on\n");
  assert.equal(readFileSync(said, "utf8"), calls, "not fetched again");
});

/* ---------- npm run setup ---------- */
const stub = join(temp, "wrangler.mjs");
const log = join(temp, "log");
writeFileSync(
  stub,
  `import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
const a = process.argv.slice(2), at = a.indexOf("--secrets-file"), how = process.env.HOW;
appendFileSync(process.env.LOG, JSON.stringify({ a, account: process.env.CLOUDFLARE_ACCOUNT_ID, secret: at > 0 ? JSON.parse(readFileSync(a[at + 1], "utf8")).SETUP_SECRET : undefined }) + "\\n");
const state = process.env.LOG + ".state", there = existsSync(state) ? readFileSync(state, "utf8") : "";
if (a[0] === "login") writeFileSync(state, "in");
if (a[0] === "whoami") { if (how === "stranger" && !there) process.exit(1); console.log(JSON.stringify({ loggedIn: true, accounts: [{ id: "a1", name: "Anna's own" }, { id: "b2", name: "A client" }].slice(0, how === "two" ? 2 : 1) })); }
if (a[0] === "secret") { if (there === "lost") { console.error("fetch failed"); process.exit(1); } if (how === "stranger's") console.log("[]"); else if (how === "again" || there === "sent") console.log('[{ "name": "SETUP_SECRET", "type": "secret_text" }]'); else { console.error(how === "down" ? "fetch failed" : 'Worker "tripopotamus" not found.'); process.exit(1); } }
if (a[0] === "deploy" && how === "refused") process.exit(1);
if (a[0] === "deploy" && how === "lost") { writeFileSync(state, "lost"); process.exit(1); }
if (a[0] === "deploy" && how === "halfway") { writeFileSync(state, "sent"); process.exit(1); } // uploaded, then no subdomain
if (a[0] === "deploy" && how === "ctrl-c") { writeFileSync(state, "sent"); console.log("subdomain?"); await new Promise((r) => setTimeout(r, 60_000)); }
if (a[0] === "deploy") writeFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, '{"type":"wrangler-session"}\\n{"type":"deploy","targets":["https://tripopotamus.example.workers.dev"]}\\n');
`,
);
const setupEnv = (how) => {
  const e = { ...process.env, WRANGLER: stub, HOW: how, LOG: log, SKIP_BUILD: "1" };
  delete e.CLOUDFLARE_ACCOUNT_ID;
  return e;
};
const calls = () =>
  readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
const setup = (how, { input = "", again = false } = {}) => {
  writeFileSync(log, "");
  if (!again) rmSync(`${log}.state`, { force: true });
  const r = spawnSync(process.execPath, [script("setup.mjs")], { encoding: "utf8", input, env: setupEnv(how) });
  return { ...r, calls: calls() };
};
test("npm run setup: signs in when needed, sends the site with a new secret, and says where it is", () => {
  const r = setup("stranger");
  const deploy = r.calls.at(-1);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(
    r.calls.map((c) => c.a[0]),
    ["whoami", "login", "whoami", "secret", "deploy"],
  );
  assert.ok(deploy.secret.length >= 20 && r.stdout.includes(deploy.secret), "the secret is shown, once");
  assert.equal(r.stdout.split(deploy.secret).length, 2);
  assert.ok(!deploy.a.join(" ").includes(deploy.secret), "never on the command line");
  assert.ok(!existsSync(deploy.a[deploy.a.indexOf("--secrets-file") + 1]), "its file is gone");
  assert.match(r.stdout, /https:\/\/tripopotamus\.example\.workers\.dev\/setup/);
});
test("npm run setup never replaces the secret of a site that is there, nor when Cloudflare can't say", () => {
  for (const how of ["again", "down"]) {
    const r = setup(how);
    assert.equal(r.status, 1, how);
    assert.ok(!r.calls.some((c) => c.a[0] === "deploy"), how);
  }
});
test("npm run setup asks before it replaces a Worker of this name that has no setup secret", () => {
  for (const [input, sends] of [
    ["", false],
    ["no\n", false],
    ["maybe\nyes\n", true],
  ]) {
    const r = setup("stranger's", { input });
    assert.match(r.stdout, /already has a Worker named "tripopotamus"/);
    assert.equal(
      r.calls.some((c) => c.a[0] === "deploy"),
      sends,
      JSON.stringify(input),
    );
    assert.equal(r.status, sends ? 0 : 1, r.stderr);
  }
});
test("npm run setup: a site that was sent but not finished never leaves its secret unseen", () => {
  for (const how of ["halfway", "lost"]) {
    const r = setup(how);
    const { secret } = r.calls.find((c) => c.a[0] === "deploy");
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes(secret), how);
    assert.match(r.stderr, /npm run deploy/);
    assert.doesNotMatch(r.stderr, /Nothing is lost/);
  }
  setup("halfway");
  assert.match(
    setup("halfway", { again: true }).stderr,
    /has a site with this name already[\s\S]*before you saw the secret[\s\S]*npm run deploy/,
  );
  const r = setup("refused");
  const { secret } = r.calls.find((c) => c.a[0] === "deploy");
  assert.match(r.stderr, /Nothing is lost: run npm run setup again/);
  assert.ok(!r.stderr.includes(secret), "it was not sent, so there is nothing to keep");
});
test(
  "npm run setup: Ctrl+C at wrangler's question still shows the secret and removes its file",
  { skip: process.platform === "win32" },
  async () => {
    writeFileSync(log, "");
    rmSync(`${log}.state`, { force: true });
    const p = spawn(process.execPath, [script("setup.mjs")], {
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: setupEnv("ctrl-c"),
    });
    let out = "";
    let err = "";
    let pressed = false;
    p.stdout.on("data", (d) => {
      out += d;
      if (!pressed && out.includes("subdomain?")) {
        pressed = true;
        process.kill(-Number(p.pid), "SIGINT");
      }
    }); // like a terminal: to both
    p.stderr.on("data", (d) => {
      err += d;
    });
    await new Promise((r) => p.on("close", r));
    const deploy = calls().find((c) => c.a[0] === "deploy");
    assert.ok(pressed && err.includes(deploy.secret), out + err);
    assert.ok(!existsSync(deploy.a[deploy.a.indexOf("--secrets-file") + 1]));
  },
);
test("npm run setup: with several accounts it asks for one, and uses it everywhere", () => {
  const r = setup("two", { input: "7\n2\n" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 {2}Anna's own\n +2 {2}A client/);
  assert.match(r.stdout, /Using the account "A client"/);
  assert.deepEqual(
    r.calls.map((c) => [c.a[0], c.account]),
    [
      ["whoami", undefined],
      ["secret", "b2"],
      ["deploy", "b2"],
    ],
  );
  const none = setup("two");
  assert.equal(none.status, 1);
  assert.match(none.stderr, /No account chosen/);
  assert.ok(!none.calls.some((c) => c.a[0] === "deploy"));
});

test("npm run setup asks for the site's name in a terminal, and writes it down without touching the rest", () => {
  const dir = join(temp, "named");
  const config = join(dir, "wrangler.jsonc");
  const original = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");
  cpSync(fileURLToPath(new URL("../../scripts", import.meta.url)), join(dir, "scripts"), { recursive: true });
  for (const tool of ["wrangler/bin", "vite/bin"]) mkdirSync(join(dir, "node_modules", tool), { recursive: true });
  put(dir, { "node_modules/wrangler/bin/wrangler.js": "", "node_modules/vite/bin/vite.js": "" });
  put(dir, { "package.json": '{"type":"module"}', "wrangler.jsonc": original });
  /** isTerminal: as if a person sat there; what they type is `input`. */
  const run = (input, { how = "", isTerminal = true } = {}) => {
    writeFileSync(log, "");
    rmSync(`${log}.state`, { force: true });
    const asTerminal = ["--import", "data:text/javascript,process.stdin.isTTY=true"];
    const args = [...(isTerminal ? asTerminal : []), join(dir, "scripts/setup.mjs")];
    return spawnSync(process.execPath, args, { encoding: "utf8", input, env: setupEnv(how) });
  };
  const QUESTION = "Name of your site (part of its address) [tripopotamus]: ";
  const isAsked = (r) => r.stdout.includes(QUESTION);

  const quiet = run("", { isTerminal: false });
  assert.equal(quiet.status, 0, quiet.stderr);
  assert.ok(!isAsked(quiet), "nobody there to ask");
  const enter = run("\n");
  assert.equal(enter.status, 0, enter.stderr);
  assert.ok(isAsked(enter));
  assert.equal(readFileSync(config, "utf8"), original, "Enter keeps the name");
  const gone = run("");
  assert.equal(gone.status, 1);
  assert.match(gone.stderr, /nothing was sent/);
  assert.equal(readFileSync(log, "utf8"), "", "wrangler was not even started");

  const named = run(`our trips\n-x\n${"a".repeat(64)}\n1st-Trips\n`, { how: "again" });
  assert.equal(named.stdout.split(QUESTION).length - 1, 4, "asked until it is a name Cloudflare takes");
  assert.equal(readFileSync(config, "utf8"), original.replace('"name": "tripopotamus"', '"name": "1st-trips"'));
  assert.equal(named.status, 1, "a site that is there already is not overwritten, whatever its name");
  assert.ok(!calls().some((c) => c.a[0] === "deploy"));
  const later = run("");
  assert.equal(later.status, 0, later.stderr);
  assert.ok(!isAsked(later), "a name that was chosen stays");
  assert.match(later.stdout, /The name of your site is "1st-trips"/, "and is said again");
  assert.match(later.stdout, /change "name" in wrangler\.jsonc/, "with how to change it");
});
test("everything that explains the setup secret says that it works once", () => {
  const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
  const texts = {
    "scripts/setup.mjs": read("scripts/setup.mjs"),
    "package.json": JSON.parse(read("package.json")).cloudflare.bindings.SETUP_SECRET.description,
    ".dev.vars.example": read(".dev.vars.example"),
    "docs/MIGRATE.md": read("docs/MIGRATE.md"),
  };
  for (const [file, all] of Object.entries(texts)) {
    const aboutIt = all.split(/\n\s*\n/).filter((part) => /secret/i.test(part));
    assert.match(
      aboutIt.join(" ").replace(/[\s#`]+/g, " "),
      /works once, for your first passkey\. .* set a new secret/,
      file,
    );
    for (const part of aboutIt) assert.doesNotMatch(part, /\balways\b|way back in/i, file);
  }
});

/* ---------- npm run update ---------- */
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "T",
  GIT_AUTHOR_EMAIL: "t@users.noreply.github.com",
  GIT_COMMITTER_NAME: "T",
  GIT_COMMITTER_EMAIL: "t@users.noreply.github.com",
};
const git = (cwd, ...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: "pipe" }).trim();
const put = (dir, files) => {
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
};
const commit = (dir, message) => {
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", message);
};
const pkg = (version) =>
  JSON.stringify({ version, repository: { url: "git+https://example.com/x.git" } }, null, 2) + "\n";
const LINES = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\n";
const upstream = join(temp, "upstream");
mkdirSync(upstream);
git(upstream, "init", "-qb", "main");
put(upstream, { "package.json": pkg("2.0.0"), "app.txt": LINES, "old.txt": "x\n" });
commit(upstream, "2.0.0");
git(upstream, "tag", "v2.0.0");
rmSync(join(upstream, "old.txt"));
put(upstream, { "package.json": pkg("2.0.1"), "app.txt": LINES.replace("one", "ONE"), "new.txt": "new\n" });
commit(upstream, "2.0.1");
git(upstream, "tag", "v2.0.1");
put(upstream, { "package.json": pkg("2.0.10"), "app.txt": LINES.replace("one", "ONE").replace("nine", "NINE") });
commit(upstream, "2.0.10");
git(upstream, "tag", "v2.0.10");
git(upstream, "tag", "v3.0.0-beta");

/** A copy at 2.0.0, with its history or, like the button's, without. */
function copy(name, { history }) {
  const dir = join(temp, name);
  git(temp, "clone", "-q", upstream, dir);
  git(dir, "reset", "-q", "--hard", "v2.0.0");
  for (const t of git(dir, "tag").split("\n")) git(dir, "tag", "-d", t);
  if (!history) {
    rmSync(join(dir, ".git"), { recursive: true });
    git(dir, "init", "-qb", "main");
    commit(dir, "Initial commit");
  }
  return dir;
}
const update = (dir, ...args) =>
  spawnSync(process.execPath, [script("update.mjs"), ...args], {
    encoding: "utf8",
    env: { ...env, UPDATE_DIR: dir, UPSTREAM: upstream },
  });
const text = (dir, f) => readFileSync(join(dir, f), "utf8");

for (const history of [true, false])
  test(`npm run update, a copy ${history ? "with" : "without"} the project's history`, () => {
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
    put(dir, { "app.txt": LINES.replace("one", "my one") });
    commit(dir, "mine");
    const head = git(dir, "rev-parse", "HEAD");
    const r = update(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Nothing was changed[\s\S]*app\.txt/);
    assert.equal(git(dir, "rev-parse", "HEAD"), head);
    assert.equal(git(dir, "status", "--porcelain"), "");
    assert.match(update(dir, "--keep").stderr, /Solve them/);
    assert.match(text(dir, "app.txt"), /<<<<<<<[\s\S]*my one/);
  }
  assert.match(update(copy("which", { history: false }), "v2.0.1").stdout, /to v2\.0\.1/);
  assert.match(update(copy("none", { history: true }), "v9.9.9").stderr, /no release v9\.9\.9/);
});
test("npm run update: nothing released yet is no error, and a folder without git hears what to do", () => {
  const unreleased = join(temp, "unreleased");
  mkdirSync(unreleased);
  git(unreleased, "init", "-qb", "main");
  const run = (dir) =>
    spawnSync(process.execPath, [script("update.mjs")], {
      encoding: "utf8",
      env: { ...env, UPDATE_DIR: dir, UPSTREAM: unreleased },
    });
  const newest = run(copy("newest", { history: true }));
  assert.equal(newest.status, 0, newest.stderr);
  assert.match(newest.stdout, /There is no release yet, so there is nothing to update to\./);
  const unzipped = join(temp, "unzipped");
  mkdirSync(unzipped);
  put(unzipped, { "package.json": pkg("2.0.0") });
  const zip = run(unzipped);
  assert.equal(zip.status, 1);
  assert.match(zip.stderr, /ZIP[\s\S]*git clone https:\/\/example\.com\/x\.git/);
});
test("npm run update works where git knows no name, and says what git says when it can't go on", () => {
  const nobody = { ...env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.useConfigOnly", GIT_CONFIG_VALUE_0: "true" };
  for (const k of ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL", "EMAIL"])
    delete nobody[k];
  for (const history of [true, false]) {
    const dir = copy(`nobody-${history}`, { history });
    const run = () =>
      spawnSync(process.execPath, [script("update.mjs")], {
        encoding: "utf8",
        env: { ...nobody, UPDATE_DIR: dir, UPSTREAM: upstream },
      });
    put(dir, { "app.txt": LINES.replace("five", "mine") });
    commit(dir, "mine");
    assert.notEqual(
      spawnSync("git", ["var", "GIT_COMMITTER_IDENT"], { cwd: dir, env: nobody }).status,
      0,
      "git knows nobody here",
    );
    // a hook that refuses: not a clash, and nothing stays half done
    const hook = join(dir, ".git/hooks", history ? "pre-merge-commit" : "pre-commit");
    const head = git(dir, "rev-parse", "HEAD");
    mkdirSync(join(dir, ".git/hooks"), { recursive: true });
    writeFileSync(hook, "#!/bin/sh\necho not today >&2\nexit 1\n", { mode: 0o755 });
    const no = run();
    assert.equal(no.status, 1);
    assert.match(no.stderr, /Nothing was changed: git could not bring in[\s\S]*not today/);
    assert.doesNotMatch(no.stderr, /same lines|at .*update\.mjs/);
    assert.equal(git(dir, "rev-parse", "HEAD"), head);
    assert.equal(git(dir, "status", "--porcelain"), "");
    rmSync(hook);
    const r = run();
    assert.equal(r.status, 0, r.stderr);
    assert.equal(git(dir, "status", "--porcelain"), "");
    assert.equal(git(dir, "log", "-1", "--format=%an, %s"), "npm run update, Update to v2.0.10");
  }
});

test("npm run update: how someone likes to see differences changes nothing, with or without the history", () => {
  for (const [key, value] of [
    ["diff.noprefix", "true"],
    ["diff.mnemonicPrefix", "true"],
    ["color.ui", "always"],
    ["diff.external", "echo"],
  ])
    for (const history of [true, false]) {
      const dir = copy(`likes-${key}-${history}`, { history });
      git(dir, "config", key, value);
      const r = update(dir);
      assert.equal(r.status, 0, `${key}: ${r.stderr}`);
      assert.equal(text(dir, "app.txt"), LINES.replace("one", "ONE").replace("nine", "NINE"), key);
    }
});

test("npm run update: a copy made before its version was released gets everything since, also without the history", () => {
  const late = join(temp, "late");
  mkdirSync(late);
  git(late, "init", "-qb", "main");
  put(late, { "package.json": pkg("2.0.0"), "app.txt": LINES });
  commit(late, "work");
  const madeFrom = git(late, "rev-parse", "HEAD");
  put(late, { "app.txt": LINES.replace("one", "ONE") });
  commit(late, "more work on 2.0.0");
  const whole = git(late, "rev-parse", "HEAD");
  put(late, { "package.json": pkg("2.1.0"), "new.txt": "new\n" });
  commit(late, "2.1.0");
  git(late, "tag", "v2.1.0");
  for (const isTagged of [false, true]) {
    if (isTagged) git(late, "tag", "v2.0.0", whole);
    for (const history of [true, false]) {
      const dir = join(temp, `early-${isTagged}-${history}`);
      git(temp, "clone", "-q", "--no-tags", late, dir);
      git(dir, "reset", "-q", "--hard", madeFrom);
      if (!history) {
        rmSync(join(dir, ".git"), { recursive: true });
        git(dir, "init", "-qb", "main");
        commit(dir, "Initial commit");
      }
      put(dir, { "app.txt": LINES.replace("five", "mine") });
      commit(dir, "mine");
      const r = spawnSync(process.execPath, [script("update.mjs")], {
        encoding: "utf8",
        env: { ...env, UPDATE_DIR: dir, UPSTREAM: late },
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(text(dir, "app.txt"), LINES.replace("one", "ONE").replace("five", "mine"));
      assert.ok(existsSync(join(dir, "new.txt")));
    }
  }
});
test("npm run update: the number of the newest release says nothing alone: a copy from before it gets the rest", () => {
  const same = join(temp, "same-number");
  mkdirSync(same);
  git(same, "init", "-qb", "main");
  put(same, { "package.json": pkg("2.0.0"), "app.txt": LINES });
  commit(same, "work");
  const early = git(same, "rev-parse", "HEAD");
  put(same, { "app.txt": LINES.replace("one", "ONE") });
  commit(same, "the last work on 2.0.0");
  git(same, "tag", "v2.0.0");
  for (const history of [true, false])
    for (const start of [early, "v2.0.0"]) {
      const dir = join(temp, `same-${history}-${start.slice(0, 6)}`);
      git(temp, "clone", "-q", same, dir);
      git(dir, "reset", "-q", "--hard", start);
      git(dir, "tag", "-d", "v2.0.0");
      if (!history) {
        rmSync(join(dir, ".git"), { recursive: true });
        git(dir, "init", "-qb", "main");
        commit(dir, "Initial commit");
      }
      const run = () =>
        spawnSync(process.execPath, [script("update.mjs")], {
          encoding: "utf8",
          env: { ...env, UPDATE_DIR: dir, UPSTREAM: same },
        });
      const r = run();
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, start === early ? /Updated to v2\.0\.0, which is newer/ : /That is the newest/);
      assert.equal(text(dir, "app.txt"), LINES.replace("one", "ONE"));
      assert.match(run().stdout, /That is the newest/, "and the second time there is nothing more");
    }
});
test("npm run update: the Deploy button's copy, with the site's own name in its first commit", () => {
  const project = join(temp, "button");
  mkdirSync(project);
  git(project, "init", "-qb", "main");
  const config = (name, more = "") => `{\n  "name": "${name}",\n  "a": 1,\n  "b": 2,\n  "c": 3${more}\n}\n`;
  put(project, { "package.json": pkg("2.0.0"), "app.txt": LINES, "wrangler.jsonc": config("tripopotamus") });
  commit(project, "work");
  put(project, { "wrangler.jsonc": config("tripopotamus", ',\n  "d": 4') });
  commit(project, "a setting");
  put(project, { "package.json": pkg("2.0.1"), "app.txt": LINES.replace("one", "ONE") });
  commit(project, "2.0.1");
  git(project, "tag", "v2.0.1");
  const dir = join(temp, "from-button");
  mkdirSync(dir);
  git(dir, "init", "-qb", "main");
  put(dir, { "package.json": pkg("2.0.0"), "app.txt": LINES, "wrangler.jsonc": config("our-trips") });
  commit(dir, "Initial commit");
  const r = spawnSync(process.execPath, [script("update.mjs")], {
    encoding: "utf8",
    env: { ...env, UPDATE_DIR: dir, UPSTREAM: project },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(text(dir, "app.txt"), LINES.replace("one", "ONE"));
  assert.equal(
    text(dir, "wrangler.jsonc"),
    config("our-trips", ',\n  "d": 4'),
    "its name stays, the new setting comes",
  );
});
test("npm run update saves the name that npm run setup wrote, and nothing else that is not in git", () => {
  const dir = copy("site-name", { history: true });
  put(dir, { "wrangler.jsonc": '{ "name": "tripopotamus" }\n' });
  commit(dir, "as it comes");
  put(dir, { "wrangler.jsonc": '{ "name": "our-trips" }\n', "app.txt": LINES.replace("five", "mine") });
  assert.match(update(dir).stderr, /Commit them first/);
  put(dir, { "app.txt": LINES });
  const r = update(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(text(dir, "wrangler.jsonc"), /our-trips/);
  assert.equal(git(dir, "status", "--porcelain"), "");
});

/* ---------- npm run check:repo ---------- */
test("check-repo refuses a picture nobody listed, and pictures in docs/ that are too heavy together", () => {
  const dir = join(temp, "pictures");
  const look = () => spawnSync(process.execPath, [script("check-repo.mjs"), dir], { encoding: "utf8" });
  mkdirSync(join(dir, "docs"), { recursive: true });
  git(dir, "init", "-qb", "main");
  put(dir, { "a.txt": "text\n" });
  commit(dir, "text");
  assert.equal(look().status, 0, look().stderr);
  const webp = (bytes) => Buffer.concat([Buffer.from("RIFF0000WEBP"), Buffer.alloc(bytes, 1)]);
  put(dir, { "docs/a.webp": webp(5e6) });
  git(dir, "add", "-A");
  assert.match(look().stderr, /not on the list: "docs\/a\.webp [0-9a-f]{40}"/);
  assert.doesNotMatch(look().stderr, /MB together/);
  put(dir, { "docs/b.webp": webp(4.5e6) });
  git(dir, "add", "-A");
  assert.match(look().stderr, /pictures in docs\/ are 9\.5 MB together/);
  // a video is found by its name, and by its first bytes under any name
  put(dir, {
    "clip.mov": "x",
    "one.bin": Buffer.from("\0\0\0\x18ftypisom0000"),
    "two.bin": Buffer.from("1a45dfa3", "hex"),
  });
  git(dir, "add", "-A");
  for (const name of ["clip.mov", "one.bin", "two.bin"]) assert.match(look().stderr, new RegExp(`list: "${name} `));
});
