// What must never reach the public repo, checked over the whole history and the index (CI runs it; so can you):
//   node scripts/check-repo.mjs [folder]
// 1. Images: only the exact files listed below (path + git blob id), so a photo can't slip in, not even one added and
//    removed again. Found by file name and by content. To add one: check it holds no real person, place or metadata,
//    then add the line this script prints.
// 2. The pictures in docs/ together stay below 5 MB, so that the README opens quickly on a phone.
// 3. Every author, committer and tagger address is a "noreply" one (GitHub → Settings → Emails → keep my email private).
import { execFileSync } from "node:child_process";

// git ls-files -s <image> prints the blob id.
const IMAGES = new Set([
  "docs/brand/lockup-dark.svg c062558ca244684e920bd526efc308725b1488fe",
  "docs/brand/lockup.svg ed351d27847d4f13ae68f599d2fa0bc9a2d1ae99",
  "docs/brand/logo-clear.svg ad6fcb027cd9956ffa6a905e04fec8dd509ee9da",
  "static/tripo.svg ad6fcb027cd9956ffa6a905e04fec8dd509ee9da",
  "static/word.svg b6e3c9246eaefa84debdf96254901845c53c9e10", // the name from lockup.svg, in the colour of the text around it
  "docs/brand/logo.svg 3c5d8f2d22080064449180e4e34dda66f059c1a9",
  "docs/brand/social.png cc1c99083f507386b78c14f0bac3e1936a77f1d6",
  "docs/brand/tripo-3d-still.png 6a19cfa9d91b1ca111b68c378302fefdd4406f08",
  "docs/brand/tripo-3d.gif 2841c8a327ff7e66d1a4f64f350fbf04466616f0",
  // npm run screenshots: the app with invented trips. The link and QR code in invite-phone led to localhost
  "docs/shots/hike-phone.webp 0deb4de8230257f94b5a285eed495c3e76470353",
  "docs/shots/hike-place.webp 377033185900573712a4c8411130653dba6ad0c1",
  "docs/shots/home-phone.webp 659d1908a4d9144be617a581a8570207f5bca20e",
  "docs/shots/invite-phone.webp eb92ef41e33bf618c61030140eebce07e8bdc85e",
  "docs/shots/list-phone.webp 13b5b6df0319fc116d91b0356ca6a8167aa61491",
  "docs/shots/live-still.webp 48d7d8da8f571f54f55cc502b57f6e1e8022f6e2",
  "docs/shots/live.gif 2daf10751436a0117c1338b237377023bcfad7a9",
  "docs/shots/map-laptop.webp 06ba39c257d379c62a135db8b3d5d749836d811a",
  "docs/shots/map-phone-dark.webp 3f724ef78d7e40400937f7ca46636163cedd3f9e",
  "docs/shots/map-phone.webp 8626e1b90e9fe9ef5a43a2698003d7cf06a39e03",
  "docs/shots/new-trip-kind.webp 521f0fb7ec27431eb5519ea76ee951c0636a5d28",
  "docs/shots/offline-phone.webp 42fa27b18257a90d86e8074a82a284239d8c672a",
  "docs/shots/place-phone.webp f040d3bf85df18c778b21f9bcc8d8165c7d24964",
  "static/apple-touch-icon.png f21ccdd1651ce4b55492606a08428fb891dc5cc4",
  "static/favicon.ico 532614433c67e7699b940898c98028bb4b785074",
  "static/favicon.svg a1ca3533a9df72a2e1d00c12dbf419cffbc2eddc",
  "static/icon-192.png 2724f76e1a55bc6bdb464c9c51d3b9c9cf981207",
  "static/shot-map.webp 0808d61dde2b5f67f43083ee0734ce8a54b0d148",
  "static/shot-list.webp 04cb8b7efe5f637b03b9f63f3dd63ce6bc73aae2",
  "static/shot-place.webp a0f30d9daa0ff2fbc7ce7979605f0f5ab246910c",
  "static/social.png cc1c99083f507386b78c14f0bac3e1936a77f1d6",
  "static/icon-512.png 3e62f1e179ceec40aa9893aaa1687eb4eae4653d",
  "static/icon-maskable-512.png 954070361df81a9e97e9505970c3d78a05c66a3c",
  "test/fixtures/photo-s.jpg d9d1aef3ba363ca8f8daf62dcf996119f3b6357d", // a generated colour card
  // earlier ones, still in the history
  "docs/shots/list-phone.webp 1d7c2e98bd0bab315986ebf8d41cefb2fe6a930a",
  "docs/shots/hike-place.webp b6ba46a36132a78b3a7f606cdc743955689143cb",
  "docs/shots/live-still.webp e2432166eed45a2cbc292e9c8e1c075f5cb7eb64",
  "docs/shots/live.gif dfda359c8d4f2ff79c07420864203d00ec4cacde",
  "docs/shots/map-laptop.webp 1f1331249a67ef866e2e4f68641f526c46bbf41c",
  "docs/shots/place-phone.webp 7eea2066be45fc6d910589eabff9ab455191673c",
  "docs/brand/tripo-3d.gif f69935fb8cc068fde4c202383550411e2c10585f",
  "static/favicon-32.png 58f15571b4e450eda4eab2532e066c2358fb2814",
  "static/favicon.svg 2c262fe3553ff8145e34945cdec7f2f042e8cc1e",
  "static/icon-180.png 729774afca52897042638a218d1a7e2893d7b710",
  "static/icon-192.png 7ac094fbe84d0cae06b4c7789a6308e1ac4614e0",
  "static/icon-192.png 5a086b62b63f1afba49d26480c677f4e2e5d8a17",
  "static/icon-512.png 92746ef36569f70e84659cf51b96dc203f1aae6c",
  "static/icon-512.png 86545cd72d1bfc539ddae4d765d947fb2a1f689b",
  "static/icon-maskable-512.png 53aca01ba8c7f28b01f140062b8c18cf0e1990f4",
]);
const MAX_DOCS_MB = 5;
const IMAGE_NAME = /\.(png|jpe?g|gif|webp|avif|heic|heif|bmp|tiff?|ico|svg)$/i;
const NOREPLY = /^([^@]+@users\.noreply\.github\.com|noreply@github\.com|noreply@anthropic\.com)$/i;

const cwd = process.argv[2] || new URL("..", import.meta.url);
const git = (args, input) => execFileSync("git", args, { cwd, input, maxBuffer: 1 << 30 });
const lines = (args) => git(args).toString("utf8").split("\0").filter(Boolean);

if (git(["rev-parse", "--is-shallow-repository"]).toString().trim() === "true") {
  console.error("check-repo needs the whole history (CI: fetch-depth: 0)");
  process.exit(1);
}

const bad = []; // what is wrong, one line each

/** Every file version there ever was, plus what is staged now. versions: blob id → the paths it had; staged: path → blob id. */
function readVersions() {
  const versions = new Map();
  const add = (id, path) => {
    if (!versions.has(id)) versions.set(id, new Set());
    versions.get(id).add(path);
  };
  // --raw -z: ":<modes> <old id> <new id> <status>" and then the path, as two entries. -m: merges against each parent.
  const raw = lines(["log", "--all", "-m", "--no-renames", "--root", "--raw", "--no-abbrev", "-z", "--format="]);
  for (let i = 0; i < raw.length; i++) {
    const [, mode, id] = /^\n?:\d+ (\d+) [0-9a-f]+ ([0-9a-f]+) /.exec(raw[i]) || [];
    if (!mode) continue;
    const path = raw[++i];
    if (mode.startsWith("100") || mode === "120000") add(id, path); // files and links (not deletions or submodules)
  }
  const staged = new Map();
  for (const line of lines(["ls-files", "-s", "-z"])) {
    const [, mode, id, path] = /^(\d+) ([0-9a-f]+) \d\t([\s\S]*)$/.exec(line) || [];
    if (!mode || mode === "160000") continue; // (a submodule)
    add(id, path);
    staged.set(path, id);
  }
  return { versions, staged };
}

/** Is it a picture, by its first bytes? */
function looksLikeImage(bytes) {
  const hex = bytes.subarray(0, 4).toString("hex");
  const text = (from, to) => bytes.subarray(from, to).toString("latin1");
  return (
    hex === "89504e47" || // PNG
    hex.startsWith("ffd8ff") || // JPEG
    hex === "49492a00" || // TIFF, in its two byte orders
    hex === "4d4d002a" ||
    text(0, 4) === "GIF8" ||
    (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") ||
    (text(4, 8) === "ftyp" && /^(heic|heix|mif1|msf1|avif)/.test(text(8, 12)))
  );
}

/** The content of each blob, one after another: [id, bytes]. */
function* contents(ids) {
  // cat-file --batch answers "<id> blob <size>\n<bytes>\n" for each id.
  const out = git(["cat-file", "--batch"], ids.join("\n") + "\n");
  for (let at = 0; at < out.length;) {
    const lineEnd = out.indexOf(10, at);
    const [id, type, size] = out.toString("latin1", at, lineEnd).split(" ");
    if (type !== "blob") throw new Error(`git cat-file: ${id} ${type}`);
    const bytesEnd = lineEnd + 1 + Number(size);
    yield [id, out.subarray(lineEnd + 1, bytesEnd)];
    at = bytesEnd + 1;
  }
}

/** 1 and 2: only listed images, and those in docs/ not too heavy together. */
function checkImages({ versions, staged }) {
  let bytesInDocs = 0;
  for (const [id, bytes] of contents([...versions.keys()])) {
    const isImage = looksLikeImage(bytes);
    for (const path of versions.get(id)) {
      if (!isImage && !IMAGE_NAME.test(path)) continue;
      if (path.startsWith("docs/") && staged.get(path) === id) bytesInDocs += bytes.length;
      if (!IMAGES.has(`${path} ${id}`)) bad.push(`image not on the list: "${path} ${id}"`);
    }
  }
  if (bytesInDocs > MAX_DOCS_MB * 1e6)
    bad.push(`the pictures in docs/ are ${(bytesInDocs / 1e6).toFixed(1)} MB together: at most ${MAX_DOCS_MB}`);
}

/** 3: the addresses in commits and tags. They are not printed: CI logs are public. Gives how many commits there are. */
function checkAddresses() {
  const textLines = (args) => git(args).toString().split("\n").filter(Boolean);
  const commits = textLines(["log", "--all", "--format=%h%x09%ae%x09%ce"]);
  for (const line of commits) {
    const [commit, author, committer] = line.split("\t");
    if (!NOREPLY.test(author)) bad.push(`commit ${commit}: the author address is not a noreply one`);
    if (!NOREPLY.test(committer)) bad.push(`commit ${commit}: the committer address is not a noreply one`);
  }
  for (const line of textLines(["for-each-ref", "--format=%(refname)%09%(taggeremail)", "refs/tags"])) {
    const [ref, email] = line.split("\t");
    if (email && !NOREPLY.test(email.replace(/^<|>$/g, "")))
      bad.push(`${ref}: the tagger address is not a noreply one`);
  }
  return commits.length;
}

const found = readVersions();
checkImages(found);
const commits = checkAddresses();
if (bad.length) {
  console.error(bad.join("\n"));
  process.exit(1);
}
console.log(`check-repo: ${found.versions.size} file versions, ${commits} commits, all fine`);
