// Copy photos and map tiles from a folder into a trip's database (owner only), and point places at their photos.
//   node scripts/import-media.mjs <base-url> <owner-token-file (.tokens-<trip>.json)> <connector-token-file> <media-dir>
// media-dir layout (what the old file-based version kept in static/):
//   blobs/<32-hex id>.jpg (+ <id>-s.jpg)   photos that already have ids (places say img: "asset:<id>")
//   photos/<name>.jpg, sm/photos/<name>.jpg photos named by file (places say img: "photos/<name>.jpg") → given ids
//   tiles/<z>/<x>/<y>.jpg                  map tiles
// Safe to run again: it asks what is already there first and sends only the rest.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { connector, signIn, signOut, pool } from "./lib/connector.mjs";

export async function importMedia(base, headers, call, dir) {
  const B = base.replace(/\/$/, "");
  const put = async (body) => {
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`${B}/api/admin/import`, { method: "POST", headers, body: JSON.stringify(body) });
      if (r.ok) return (await r.json()).added;
      if (r.status < 500) throw new Error(`import: ${r.status}`);
      await new Promise((s) => setTimeout(s, 1000 * (i + 1))); // a busy moment: try again
    }
    throw new Error("import failed");
  };
  const b64 = (f) => readFileSync(f).toString("base64");
  const files = (d) => (existsSync(d) ? readdirSync(d) : []);
  let added = 0;
  const add = async (body) => { const n = await put(body); added += n; };
  // what the trip already has: one request, so a re-run uploads only what is missing
  const have = await (await fetch(`${B}/api/admin/import`, { method: "POST", headers, body: JSON.stringify({ kind: "have" }) })).json();
  const hasBlob = new Set(have.blobs), hasTile = new Set(have.tiles);

  // 1. photos that already have ids
  const blobs = files(join(dir, "blobs")).filter((f) => /^[0-9a-f]{32}(-s)?\.jpg$/.test(f));
  await pool(blobs.filter((f) => !hasBlob.has(f.slice(0, -4))), 6, (f) => add({ kind: "blob", id: f.slice(0, -4), type: "image/jpeg", data: b64(join(dir, "blobs", f)) }));
  // 2. photos named by file: new ids, then the place points at them
  const docs = (await (await fetch(`${B}/api/docs?since=0`, { headers })).json()).docs.filter((d) => d.col === "places" && !d.deleted && d.data);
  const named = docs.filter((d) => /^photos\/[\w.-]+\.jpg(\?v=\d+)?$/.test(d.data.img || ""));
  let moved = 0;
  await pool(named, 4, async (d) => {
    const name = d.data.img.replace(/^photos\//, "").replace(/\?v=\d+$/, "");
    const full = join(dir, "photos", name), small = join(dir, "sm", "photos", name);
    if (!existsSync(full)) return console.log(`  no file for ${d.id} (${name})`);
    const id = randomBytes(16).toString("hex");
    await add({ kind: "blob", id, type: "image/jpeg", data: b64(full) });
    if (existsSync(small)) await add({ kind: "blob", id: id + "-s", type: "image/jpeg", data: b64(small) });
    await call("update_place", { id: d.id, fields: { img: "asset:" + id } });
    moved++;
  });
  // 3. map tiles
  const tiles = [];
  for (const z of files(join(dir, "tiles"))) for (const x of files(join(dir, "tiles", z))) for (const y of files(join(dir, "tiles", z, x)))
    if (/^\d+\.jpg$/.test(y) && statSync(join(dir, "tiles", z, x, y)).size > 0) tiles.push([+z, +x, +y.slice(0, -4)]);
  await pool(tiles.filter(([z, x, y]) => !hasTile.has(`${z}/${x}/${y}`)), 6, ([z, x, y]) => add({ kind: "tile", z, x, y, data: b64(join(dir, "tiles", String(z), String(x), `${y}.jpg`)) }));
  return { blobs: blobs.length, named: `${moved}/${named.length}`, tiles: tiles.length, added };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [base, ownerFile, mcpFile, dir] = process.argv.slice(2);
  const h = await signIn(base, ownerFile);
  try {
    const r = await importMedia(base, h, connector(base, mcpFile), dir);
    console.log(`photos with ids: ${r.blobs} · named photos moved: ${r.named} · tiles: ${r.tiles} · new items: ${r.added}`);
  } finally { await signOut(base, h); }
}
