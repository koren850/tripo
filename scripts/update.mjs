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

/** Whether wrangler.jsonc is the only file that was changed: npm run setup writes the site's name into it. */
const onlyNameChanged = () => /^M +wrangler\.jsonc$/.test(git("status", "--porcelain"));

/** address: where a copy of the project comes from. */
function refuseUnusableFolder(address) {
  if (tryGit("rev-parse", "--git-dir").status !== 0)
    stop(`This folder can't be updated: it has no git history (a ZIP comes without one). Get your copy with git clone:

  git clone ${address}

Is your site online already? Then take the line "name" of wrangler.jsonc over from this folder: it is part of your site's
address. From then on, npm run update works in the new folder.`);
  if (git("status", "--porcelain") && !onlyNameChanged())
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

/** Say that there is nothing to do, and end the script. */
function stay(from, to, wanted) {
  console.log(`You have ${from}. ${wanted ? `${to} is not newer.` : "That is the newest."}`);
  process.exit(0);
}

/** The release to go to. Ends the script when there is nothing to do. wanted: the one asked for, if any. One with the
 *  same number as the copy's can still be newer: see hasAll(). */
function chooseRelease(releases, from, wanted) {
  const to = wanted || releases.at(-1);
  if (!to) {
    console.log(
      "There is no release yet, so there is nothing to update to. (This says nothing about how old your copy is.)",
    );
    process.exit(0);
  }
  if (!releases.includes(to)) stop(`There is no release ${to}.`);
  if (order(to) < order(from)) stay(from, to, wanted);
  return to;
}

function fetchReleases(upstream, tags) {
  const refs = tags.map((tag) => `+refs/tags/${tag}:${releaseRef(tag)}`);
  const fetched = tryGit("fetch", "--no-tags", "--quiet", upstream, ...refs);
  if (fetched.status !== 0)
    stop(`${tags[0]} could not be fetched. Nothing was changed. Try again later.\n${fetched.stderr.trim()}`);
}

/* ---------- bringing it in ---------- */
/** Whether git knows a commit that the copy and the release both come from. */
const sharesHistory = (to) => tryGit("merge-base", "HEAD", releaseRef(to)).status === 0;

/** The commit a copy began with. */
const firstCommit = () => git("rev-list", "--max-parents=0", "HEAD").split("\n").at(-1);

/** The files of a commit, but for wrangler.jsonc: the Deploy button writes the site's name into it before the first commit. */
const filesOf = (commit) =>
  git("ls-tree", commit)
    .split("\n")
    .filter((line) => !line.endsWith("\twrangler.jsonc"))
    .join("\n");
/** wrangler.jsonc in a commit, whatever the site is called there. */
const configOf = (commit) =>
  tryGit("show", `${commit}:wrangler.jsonc`).stdout.replace(/"name"\s*:\s*"[^"]*"/, '"name": ""');

/** What a copy without the project's history was made from: the commit of the project with the same files as the copy's first
 *  one. It can be older than the release that its version names. Else that release; null: there is none. */
function originOf(from, to, releases) {
  const first = firstCommit();
  const files = filesOf(first);
  const same = git("log", "--format=%H", releaseRef(to))
    .split("\n")
    .filter((commit) => filesOf(commit) === files);
  // Several differ only in wrangler.jsonc: the one with the same settings, else the oldest, so that no change is left out.
  if (same.length) return same.find((commit) => configOf(commit) === configOf(first)) || same.at(-1);
  return releases.includes(from) ? releaseRef(from) : null;
}

/** Whether a copy whose version is the release's number has everything of it. It may not: between two releases the project's
 *  version stays the same, so a copy made before the release says the same number. origin: as for bringIn(). */
function hasAll(origin, to) {
  const has = (commit) => tryGit("merge-base", "--is-ancestor", releaseRef(to), commit).status === 0;
  if (!origin) return has("HEAD");
  const versionAtFirst = tryGit("show", `${firstCommit()}:package.json`).stdout.match(/"version"\s*:\s*"([^"]*)"/)?.[1];
  const wasUpdated = `v${versionAtFirst}` !== to || !!git("log", "--format=%H", `--grep=^${UPDATE_TO}${to}$`);
  return wasUpdated || has(origin);
}

/** How the commit of an update is called, with the release behind it. */
const UPDATE_TO = "Update to ";
/** Put the release into the copy, as one commit. origin: what the copy was made from; null: it has the project's history.
 *  Gives git's answer to the step that decides. */
function bringIn(origin, to) {
  const message = UPDATE_TO + to;
  if (!origin) return tryGit("merge", "--no-edit", "-m", message, releaseRef(to));

  // No history in common: put what changed between the two releases on top. diff-tree, as `git diff` writes it the way
  // this person likes to read it (diff.noprefix, colours, another tool), which `git apply` can't always read.
  const patch = execFileSync("git", ["diff-tree", "-p", "--binary", "--full-index", origin, releaseRef(to)], {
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
  const releases = releasesOf(upstream);
  const to = chooseRelease(releases, from, wanted);
  fetchReleases(upstream, releases.includes(from) ? [to, from] : [to]);
  const origin = sharesHistory(to) ? null : originOf(from, to, releases);
  if (!origin && !sharesHistory(to))
    stop(`Your copy says it is ${from}, which is not a release, so what changed since can't be told.`);
  if (from === to && hasAll(origin, to)) stay(from, to, wanted);

  signAsThisScript();
  if (onlyNameChanged()) {
    const saved = tryGit("commit", "--quiet", "-m", "The name of my site", "wrangler.jsonc");
    if (saved.status !== 0)
      stop(`Nothing was changed: git could not save wrangler.jsonc. It said:\n${saved.stderr.trim()}`);
  }
  const before = git("rev-parse", "HEAD");
  const result = bringIn(origin, to);
  if (result.status !== 0) stopAfterFailure(result, { to, before, keep });

  const span = from === to ? `to ${to}, which is newer than your copy was` : `from ${from} to ${to}`;
  console.log(`Updated ${span}. What changed: ${repository.url.replace(/^git\+|\.git$/g, "")}/releases
Next:
  npm ci
  npm run deploy        or, when Cloudflare builds your site from GitHub: git push
To go back: git reset --hard ${before.slice(0, 10)}`);
}
main();
