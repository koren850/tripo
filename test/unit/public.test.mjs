// What people read before they run anything: every link, command and file named in the docs exists, the licences are
// there, and nothing refers to the version before this one.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { shipped } from "../../scripts/notices.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const read = (f) => readFileSync(join(root, f), "utf8");
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
  cwd: root,
  encoding: "utf8",
})
  .trim()
  .split("\n")
  .filter((f) => existsSync(join(root, f)));
const docs = files.filter((f) => f.endsWith(".md") && f !== "THIRD-PARTY-NOTICES.md");
const pkg = JSON.parse(read("package.json"));
/** GitHub's anchor for each heading. */
const anchors = (text) =>
  new Set(
    text
      .replace(/```[\s\S]*?```/g, "")
      .split("\n")
      .filter((l) => /^#{1,6} /.test(l))
      .map((l) =>
        l
          .replace(/^#+ /, "")
          .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
          .toLowerCase()
          .replace(/[^\p{L}\p{N}\s_-]/gu, "")
          .trim()
          .replace(/ /g, "-"),
      ),
  );

test("links between the docs lead somewhere", () => {
  const dead = [];
  for (const f of docs)
    for (const m of read(f).matchAll(/\]\(([^)\s]+)\)|(?:src|srcset)="([^"]+)"/g)) {
      const [path, hash] = (m[1] || m[2]).split("#");
      if (/^[a-z]+:/.test(path) || path.startsWith("…")) continue;
      const to = path ? normalize(join(dirname(f), path)) : f;
      if (!existsSync(join(root, to))) dead.push(`${f}: ${m[1] || m[2]}`);
      else if (hash && to.endsWith(".md") && !anchors(read(to)).has(hash)) dead.push(`${f}: ${m[1]}`);
    }
  assert.deepEqual(dead, []);
});

test("commands and files named in the docs exist", () => {
  const wrong = [];
  for (const f of docs) {
    const text = read(f);
    for (const [, name] of text.matchAll(/npm run ([\w:-]+)/g))
      if (!pkg.scripts[name]) wrong.push(`${f}: npm run ${name}`);
    for (const [path] of text.matchAll(
      /(?<![\w./<~-])(?:scripts|test|worker|lib|web|docs|static|translations)\/[\w./-]*\w/g,
    )) {
      if (path === "test/shots") continue; // made by a test
      if (!existsSync(join(root, path)) && !existsSync(join(root, dirname(f), path))) wrong.push(`${f}: ${path}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("files named in the code exist", () => {
  const FILE =
    /(?<![\w./@~:-])(?:docs|lib|scripts|static|test|translations|web|worker)\/[\w./-]*\w\.(?:js|mjs|tsx?|css|sh|md|json|svg|html|bin)\b/g;
  const wrong = [];
  for (const f of files.filter((f) => /\.(m?js|tsx?|css|sh|jsonc?|ya?ml|html)$/.test(f)))
    for (const [path] of read(f).matchAll(FILE))
      // (The app's files name each other from web/src.)
      if (!existsSync(join(root, path)) && !(f.startsWith("web/") && existsSync(join(root, "web/src", path))))
        wrong.push(`${f}: ${path}`);
  assert.deepEqual(wrong, []);
});

test("the pictures in the docs are the ones npm run screenshots takes, no more and no fewer", () => {
  const shown = new Set(
    docs.flatMap((f) => [...read(f).matchAll(/="(?:docs\/)?shots\/([\w-]+)\.(?:webp|gif|mp4)"/g)].map((m) => m[1])),
  );
  // Read, not imported: these files need the browser's package.
  const namesIn = (file) =>
    [...read(`scripts/shots/${file}.mjs`).matchAll(/^ {2}"?([\w-]+)"?: (?:async )?\(/gm)].map((m) => m[1]);
  const taken = [...namesIn("stills"), ...namesIn("recordings").flatMap((name) => [name, `${name}-still`])];
  assert.ok(taken.length > 5);
  assert.deepEqual([...shown].sort(), taken.sort());
  assert.deepEqual(
    files
      .filter((f) => f.startsWith("docs/shots/"))
      .map((f) => f.replace(/^docs\/shots\/|\.\w+$/g, ""))
      .sort(),
    taken,
  );
});

test("nothing is left of the version with one site per trip", () => {
  const gone =
    /lib\/(store|people|tiles|bytes|langs|strings|instructions)\.|functions\/|new-trip\.mjs <|deploy\.sh|migrate\.sh|\.pages\.dev|Esri/;
  const about = /^(docs\/MIGRATE\.md|scripts\/legacy-|test\/(unit\/(public|archive)\.test|api\/import)\.mjs)/; // moving over from it
  const left = files.filter(
    (f) =>
      /\.(md|m?js|tsx?|sh|jsonc?|ya?ml)$/.test(f) &&
      f !== "THIRD-PARTY-NOTICES.md" &&
      f !== "package-lock.json" &&
      !about.test(f) &&
      gone.test(read(f)),
  );
  assert.deepEqual(left, []);
});

test("licences: the AGPL as published, and a notice for every package that is shipped", () => {
  assert.equal(
    createHash("sha256").update(read("LICENSE")).digest("hex"),
    "0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0",
    "https://www.gnu.org/licenses/agpl-3.0.txt",
  );
  assert.equal(pkg.license, "AGPL-3.0-only");
  const text = read("THIRD-PARTY-NOTICES.md");
  const missing = shipped().filter(
    (p) =>
      !new RegExp(
        `^\\| \\[?${p.name.replaceAll("/", "\\/")}[\\]\\s].* \\| ${p.version.replaceAll(".", "\\.")} \\| `,
        "m",
      ).test(text),
  );
  assert.deepEqual(
    missing.map((p) => p.name),
    [],
    "run: node scripts/notices.mjs",
  );
  for (const name of [
    "OpenStreetMap",
    "OpenMapTiles",
    "OpenFreeMap",
    "Photon",
    "Fredoka",
    "Inter",
    "Bricolage Grotesque",
    "Lucide",
  ])
    assert.ok(text.includes(name), name);
});

test("CI runs only in the project, not in the copies the button makes", () => {
  const jobs = read(".github/workflows/ci.yml")
    .split(/^jobs:$/m)[1]
    .split(/^ {2}(?=[\w-]+:$)/m)
    .slice(1);
  const owner = /github\.com\/([^/]+)\//.exec(pkg.repository.url)?.[1];
  assert.ok(jobs.length >= 3);
  for (const job of jobs)
    assert.ok(job.includes(`\n    if: github.repository_owner == '${owner}'`), job.split("\n")[0]);
});

test("one address for the project: the README, the docs and npm run update agree", () => {
  const home = pkg.repository.url.replace(/^git\+|\.git$/g, "");
  assert.ok(read("README.md").includes(`https://deploy.workers.cloudflare.com/?url=${home})`), "the button");
  for (const f of ["README.md", "docs/NEW-TRIP.md"]) assert.ok(read(f).includes(`git clone ${home}.git`), f);
  assert.ok(
    pkg.cloudflare.bindings.SETUP_SECRET.description && /^SETUP_SECRET=$/m.test(read(".dev.vars.example")),
    "the button asks for the secret",
  );
});
