// Make a trip's photos phone-sized without visible loss: every photo larger than needed becomes a WebP of at most
// 1600 px (quality 82), and every photo gets its small version for the list (256 px WebP) if it has none. A photo is only
// replaced when the new file is clearly smaller. Ids stay the same, so places keep their photos; phones that already
// saved the old file keep it (it shows the same), new phones get the small one.
//   node scripts/optimize-media.mjs <trip> [--preview] [--dry]
// <trip>: trips/<trip>.toml or a path to one. Signs in with the owner's link from .tokens-<trip>[-preview].json
// (override: TOKENS=<file> OWNER=<name>). Costs about two site requests per photo it changes, and signs out at the end.
// Run it after Claude has added photos (set_place_photo stores pictures as they come from the web). Each original it
// replaces is saved first in backups/<trip>-photos/<id>.<ext> (put one back: scripts/import-media.mjs, or the import API).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import sharp from "sharp";
import { pool, signOut } from "./lib/connector.mjs";

const args = process.argv.slice(2), arg = args.find((a) => !a.startsWith("--"));
if (!arg) { console.log("usage: node scripts/optimize-media.mjs <trip> [--preview] [--dry]"); process.exit(1); }
const preview = args.includes("--preview"), dry = args.includes("--dry");
const cfgFile = arg.endsWith(".toml") ? arg : `trips/${arg}.toml`;
const name = arg.replace(/^.*\//, "").replace(/\.toml$/, "");
const site0 = /SITE_URL = "([^"]+)"/.exec(readFileSync(cfgFile, "utf8"))[1].replace(/\/$/, "");
const site = preview ? site0.replace("https://", "https://v2.") : site0;

const BACKUP = `backups/${name}${preview ? "-preview" : ""}-photos`;
const FULL = { px: 1600, q: 82 }, SMALL = { px: 256, q: 75 };
const webp = (buf, { px, q }) => sharp(buf).rotate().resize({ width: px, height: px, fit: "inside", withoutEnlargement: true }).webp({ quality: q, effort: 5 }).toBuffer();

const t = JSON.parse(readFileSync(process.env.TOKENS || `.tokens-${name}${preview ? "-preview" : ""}.json`, "utf8"));
const token = Object.keys(t).find((k) => !process.env.OWNER || t[k] === process.env.OWNER);
const r0 = await fetch(`${site}/join/${token}`, { redirect: "manual" });
const cookie = (r0.headers.get("set-cookie") || "").split(";")[0];
if (!cookie.startsWith("pt=")) throw new Error(`couldn't sign in to ${site}`);
const H = { cookie, "content-type": "application/json", origin: site };

let before = 0, after = 0, replaced = 0, smalls = 0, failed = 0;
try {
  const have = await (await fetch(`${site}/api/admin/import`, { method: "POST", headers: H, body: JSON.stringify({ kind: "have" }) })).json();
  if (!Array.isArray(have.blobs)) throw new Error("the owner's link is needed (Trip info → People)");
  const ids = new Set(have.blobs), photos = have.blobs.filter((id) => !id.endsWith("-s"));
  const put = async (id, data, replace) => {
    if (dry) return true;
    const r = await fetch(`${site}/api/admin/import`, { method: "POST", headers: H, body: JSON.stringify({ kind: "blob", id, type: "image/webp", data: data.toString("base64"), replace }) });
    return r.ok;
  };
  console.log(`${photos.length} photos on ${site}${dry ? " (dry run: nothing is changed)" : ""}`);
  await pool(photos, 4, async (id) => {
    try {
      const r = await fetch(`${site}/_blob/${id}`, { headers: H });
      if (!r.ok) { failed++; return; }
      const orig = Buffer.from(await r.arrayBuffer()), meta = await sharp(orig).metadata();
      before += orig.length;
      const big = Math.max(meta.width || 0, meta.height || 0) > FULL.px, out = await webp(orig, FULL);
      // Replace only when it saves at least 10% (a photo already small and WebP stays as it is).
      if ((big || meta.format !== "webp") && out.length < orig.length * 0.9) {
        // The original is kept on this computer first (backups/, not in git), so a replaced photo can be put back.
        if (!dry) { mkdirSync(BACKUP, { recursive: true }); writeFileSync(`${BACKUP}/${id}.${(meta.format || "img").replace("jpeg", "jpg")}`, orig); }
        if (await put(id, out, true)) { replaced++; after += out.length; } else { failed++; after += orig.length; } }
      else after += orig.length;
      if (!ids.has(`${id}-s`)) { if (await put(`${id}-s`, await webp(orig, SMALL), false)) smalls++; else failed++; }
    } catch (e) { failed++; console.log(`  ${id}: ${e.message}`); }
  });
  const mb = (n) => (n / 1048576).toFixed(1);
  console.log(`photos: ${mb(before)} MB → ${mb(after)} MB (${replaced} made smaller), ${smalls} small versions added${failed ? `, ${failed} failed (run it again)` : ""}`);
} finally { await signOut(site, H); }
