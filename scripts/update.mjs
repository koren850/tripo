#!/usr/bin/env node
// npm run update: bring your copy to the newest release, also a copy the "Deploy to Cloudflare" button made (those share no
// history with this project). It never sends anything to Cloudflare: you do that afterwards.
//   npm run update                 the newest release        npm run update -- v2.1.0   that one
//   npm run update -- --keep       leave clashes in the files, to solve them yourself
// UPSTREAM=<address or folder>: where releases come from, instead of "repository" in package.json.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cwd = process.env.UPDATE_DIR || fileURLToPath(new URL("..", import.meta.url)); // UPDATE_DIR: for the test
const git = (...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 29, stdio: ["pipe", "pipe", "pipe"] }).trim();
const tries = (...args) => spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 29, env });
let env = process.env;
const stop = (message) => {
  console.error(`\n${message}\n`);
  process.exit(1);
};
const read = () => JSON.parse(readFileSync(`${cwd}/package.json`, "utf8"));

const args = process.argv.slice(2);
const keep = args.includes("--keep");
const wanted = args.find((a) => !a.startsWith("--"));
const RELEASE = /^v(\d+)\.(\d+)\.(\d+)$/;
const order = (tag) => (RELEASE.exec(tag) || []).slice(1).reduce((n, x) => n * 100_000 + Number(x), 0);
if (wanted && !RELEASE.test(wanted)) stop("A release looks like v2.1.0");
if (tries("rev-parse", "--git-dir").status !== 0)
  stop("This folder is not a git repository. Get your copy with git clone, then run this in it.");
if (git("status", "--porcelain"))
  stop(
    'Some files here have changes that are not saved in git. Commit them first (git add -A && git commit -m "My changes"), or undo them.',
  );

const { version, repository } = read();
const from = `v${version}`;
const upstream = process.env.UPSTREAM || repository.url.replace(/^git\+/, "");
const listed = tries("ls-remote", "--tags", "--refs", upstream);
if (listed.status !== 0) stop(`${upstream} can't be reached. Try again later.`);
const releases = listed.stdout
  .split("\n")
  .map((l) => l.split("refs/tags/")[1])
  .filter((t) => RELEASE.test(t || ""))
  .sort((a, b) => order(a) - order(b));
const to = wanted || releases.at(-1);
if (!to || !releases.includes(to)) stop(wanted ? `There is no release ${wanted}.` : "There is no release yet.");
if (order(to) <= order(from)) {
  console.log(`You have ${from}. ${wanted ? `${to} is not newer.` : "That is the newest."}`);
  process.exit(0);
}
if (!releases.includes(from))
  stop(`Your copy says it is ${from}, which is not a release, so what changed since can't be told.`);

const ref = (tag) => `refs/upstream/${tag}`;
const fetched = tries("fetch", "--no-tags", "--quiet", upstream, ...[from, to].map((t) => `+refs/tags/${t}:${ref(t)}`));
if (fetched.status !== 0)
  stop(`${to} could not be fetched. Nothing was changed. Try again later.\n${fetched.stderr.trim()}`);
const before = git("rev-parse", "HEAD");
// Git wants a name for every commit, and someone who installed it only for this has not given one: sign as this script.
if (["AUTHOR", "COMMITTER"].some((who) => tries("var", `GIT_${who}_IDENT`).status !== 0)) {
  const name = "npm run update";
  const email = "update@localhost";
  env = {
    ...env,
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
  };
}
let last; // what git answered to the step that decides
if (tries("merge-base", "--is-ancestor", ref(from), "HEAD").status === 0)
  last = tries("merge", "--no-edit", "-m", `Update to ${to}`, ref(to));
else {
  // no history in common: put what changed between the two releases on top
  const patch = execFileSync("git", ["diff", "--binary", "--full-index", ref(from), ref(to)], {
    cwd,
    maxBuffer: 1 << 29,
  });
  last = spawnSync("git", ["apply", "--3way", "--index", "--whitespace=nowarn"], {
    cwd,
    input: patch,
    encoding: "utf8",
  });
  if (last.status === 0) last = tries("commit", "--quiet", "-m", `Update to ${to}`);
}
if (last.status !== 0) {
  const clash = git("diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean);
  const files = clash.map((f) => `  ${f}`).join("\n");
  if (keep && clash.length)
    stop(
      `${to} and your own changes touch the same lines. Solve them in these files, then git add -A && git commit:\n${files}\nTo go back: git reset --hard ${before.slice(0, 10)}`,
    );
  git("reset", "--hard", "--quiet", before);
  if (!clash.length)
    stop(
      `Nothing was changed: git could not bring in ${to}. It said:\n${`${last.stderr}${last.stdout}`.trim().slice(-1500)}`,
    );
  stop(
    `Nothing was changed: ${to} and your own changes touch the same lines, in\n${files}\nTo solve that yourself: npm run update -- --keep`,
  );
}
console.log(`Updated from ${from} to ${to}. What changed: ${repository.url.replace(/^git\+|\.git$/g, "")}/releases
Next:
  npm ci
  npm run deploy        or, when Cloudflare builds your site from GitHub: git push
To go back: git reset --hard ${before.slice(0, 10)}`);
