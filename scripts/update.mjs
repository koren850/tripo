#!/usr/bin/env node
// npm run update: bring your copy to the newest release, also a copy the "Deploy to Cloudflare" button made (those share no
// history with this project). It never sends anything to Cloudflare: you do that afterwards. The steps are in main(), at the end.
//   npm run update                 the newest release        npm run update -- v2.1.0   that one
//   npm run update -- --keep       leave clashes in the files, to solve them yourself
// UPSTREAM=<address or folder>: where releases come from, instead of "repository" in package.json.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cwd = process.env.UPDATE_DIR || fileURLToPath(new URL("..", import.meta.url)); // UPDATE_DIR: for the test
const maxBuffer = 1 << 29; // bytes: a release can hold pictures

/** Stop with something a person can act on. */
function stop(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

/* ---------- git ---------- */
/** What git needs to know to make a commit; signAsThisScript() adds to it. */
let env = process.env;
/** Run git and give what it says. Throws when it fails. */
const git = (...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer, stdio: ["pipe", "pipe", "pipe"] }).trim();
/** Run git where it may fail: {status, stdout, stderr}. */
const tryGit = (...args) => spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer, env });
/** Where a release of the project is kept in this copy, apart from the copy's own tags. */
const releaseRef = (tag) => `refs/upstream/${tag}`;

/** address: where a copy of the project comes from. */
function refuseUnusableFolder(address) {
  if (tryGit("rev-parse", "--git-dir").status !== 0)
    stop(`This folder can't be updated: it has no git history (a ZIP comes without one). Get your copy with git clone:

  git clone ${address}

Is your site online already? Then take the line "name" of wrangler.jsonc over from this folder: it is part of your site's
address. From then on, npm run update works in the new folder.`);
  if (git("status", "--porcelain"))
    stop(
      'Some files here have changes that are not saved in git. Commit them first (git add -A && git commit -m "My changes"), or undo them.',
    );
}

/** Git wants a name for every commit. Someone who installed it only for this has not given one: sign as this script. */
function signAsThisScript() {
  const isNamed = (who) => tryGit("var", `GIT_${who}_IDENT`).status === 0;
  if (isNamed("AUTHOR") && isNamed("COMMITTER")) return;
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

/* ---------- releases ---------- */
const RELEASE = /^v(\d+)\.(\d+)\.(\d+)$/;
/** A number that grows with the version: v2.0.10 comes after v2.0.9. */
const order = (tag) => (RELEASE.exec(tag) || []).slice(1).reduce((number, part) => number * 100_000 + Number(part), 0);

/** The tags of all releases, the oldest first. */
function releasesOf(upstream) {
  const listed = tryGit("ls-remote", "--tags", "--refs", upstream);
  if (listed.status !== 0) stop(`${upstream} can't be reached. Try again later.`);
  return listed.stdout
    .split("\n")
    .map((line) => line.split("refs/tags/")[1])
    .filter((tag) => RELEASE.test(tag || ""))
    .sort((a, b) => order(a) - order(b));
}

/** The release to go to. Ends the script when there is nothing to do. wanted: the one asked for, if any. */
function chooseRelease(releases, from, wanted) {
  const to = wanted || releases.at(-1);
  if (!to) {
    console.log("Nothing newer has been released yet. You are up to date.");
    process.exit(0);
  }
  if (!releases.includes(to)) stop(`There is no release ${to}.`);
  if (order(to) <= order(from)) {
    console.log(`You have ${from}. ${wanted ? `${to} is not newer.` : "That is the newest."}`);
    process.exit(0);
  }
  if (!releases.includes(from))
    stop(`Your copy says it is ${from}, which is not a release, so what changed since can't be told.`);
  return to;
}

function fetchReleases(upstream, from, to) {
  const refs = [from, to].map((tag) => `+refs/tags/${tag}:${releaseRef(tag)}`);
  const fetched = tryGit("fetch", "--no-tags", "--quiet", upstream, ...refs);
  if (fetched.status !== 0)
    stop(`${to} could not be fetched. Nothing was changed. Try again later.\n${fetched.stderr.trim()}`);
}

/* ---------- bringing it in ---------- */
/** Put the release into the copy, as one commit. Gives git's answer to the step that decides. */
function bringIn(from, to) {
  const message = `Update to ${to}`;
  const sharesHistory = tryGit("merge-base", "--is-ancestor", releaseRef(from), "HEAD").status === 0;
  if (sharesHistory) return tryGit("merge", "--no-edit", "-m", message, releaseRef(to));

  // No history in common: put what changed between the two releases on top. diff-tree, as `git diff` writes it the way
  // this person likes to read it (diff.noprefix, colours, another tool), which `git apply` can't always read.
  const patch = execFileSync("git", ["diff-tree", "-p", "--binary", "--full-index", releaseRef(from), releaseRef(to)], {
    cwd,
    maxBuffer,
  });
  const applied = spawnSync("git", ["apply", "--3way", "--index", "--whitespace=nowarn"], {
    cwd,
    input: patch,
    encoding: "utf8",
  });
  return applied.status === 0 ? tryGit("commit", "--quiet", "-m", message) : applied;
}

/** It did not go in. Go back to the commit `before`, or with --keep leave the clashes in the files, and say so. */
function stopAfterFailure(result, { to, before, keep }) {
  const clashing = git("diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean);
  const files = clashing.map((file) => `  ${file}`).join("\n");
  if (keep && clashing.length)
    stop(
      `${to} and your own changes touch the same lines. Solve them in these files, then git add -A && git commit:\n${files}\nTo go back: git reset --hard ${before.slice(0, 10)}`,
    );
  git("reset", "--hard", "--quiet", before);
  if (!clashing.length)
    stop(
      `Nothing was changed: git could not bring in ${to}. It said:\n${`${result.stderr}${result.stdout}`.trim().slice(-1500)}`,
    );
  stop(
    `Nothing was changed: ${to} and your own changes touch the same lines, in\n${files}\nTo solve that yourself: npm run update -- --keep`,
  );
}

function main() {
  const args = process.argv.slice(2);
  const keep = args.includes("--keep");
  const wanted = args.find((arg) => !arg.startsWith("--"));
  if (wanted && !RELEASE.test(wanted)) stop("A release looks like v2.1.0");
  const { version, repository } = JSON.parse(readFileSync(`${cwd}/package.json`, "utf8"));
  const from = `v${version}`;
  const address = repository.url.replace(/^git\+/, "");
  refuseUnusableFolder(address);

  const upstream = process.env.UPSTREAM || address;
  const to = chooseRelease(releasesOf(upstream), from, wanted);
  fetchReleases(upstream, from, to);

  const before = git("rev-parse", "HEAD");
  signAsThisScript();
  const result = bringIn(from, to);
  if (result.status !== 0) stopAfterFailure(result, { to, before, keep });

  console.log(`Updated from ${from} to ${to}. What changed: ${repository.url.replace(/^git\+|\.git$/g, "")}/releases
Next:
  npm ci
  npm run deploy        or, when Cloudflare builds your site from GitHub: git push
To go back: git reset --hard ${before.slice(0, 10)}`);
}
main();
