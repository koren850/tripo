// Move a trip from the old file-based version (trip details in the code) into its database, in one go:
//   node scripts/upgrade-trip.mjs <base-url> <owner-token-file (.tokens-<trip>.json)> <connector-token-file> <upgrade-dir>
// upgrade-dir (kept outside git, e.g. backups/<trip>-upgrade/):
//   config.json       trip settings → update_trip_config (title, city, dates, tz, center, bounds, offline, local)
//   i18n/<code>.json  { "name": "Русский", "strings": { "<English>": "<translation>" } } → set_ui_strings
//   media/            photos and tiles, see scripts/import-media.mjs
//   renames.json      optional { "sub": { "<old key>": "<new key>" } }: place values renamed in the code
//   brief-append.md   optional: lines added to the end of the trip brief (once)
// Safe to run again. Run it right after the new version is live.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { connector, listAll, signIn, signOut } from "./lib/connector.mjs";
import { importMedia } from "./import-media.mjs";

const [base, ownerFile, mcpFile, dir] = process.argv.slice(2);
if (!dir) { console.error("usage: node scripts/upgrade-trip.mjs <base-url> <owner-token-file (.tokens-<trip>.json)> <connector-token-file> <upgrade-dir>"); process.exit(1); }
const call = connector(base, mcpFile);
const json = (f) => JSON.parse(readFileSync(join(dir, f), "utf8"));
const step = (s) => console.log(`• ${s}`);

// 1. Languages first, so nobody sees English for long.
for (const f of existsSync(join(dir, "i18n")) ? readdirSync(join(dir, "i18n")).filter((f) => /^[a-z]{2}\.json$/.test(f)) : []) {
  const { name, strings } = json(join("i18n", f));
  const r = await call("set_ui_strings", { lang: f.slice(0, 2), name, strings });
  step(`${name}: ${r.translated} interface texts`);
}
// 2. Trip settings
if (existsSync(join(dir, "config.json"))) { await call("update_trip_config", json("config.json")); step("trip settings saved"); }
// 3. Values the code renamed
if (existsSync(join(dir, "renames.json"))) {
  const ren = json("renames.json"), places = await listAll(call, { fields: Object.keys(json("renames.json")) });
  for (const [field, map] of Object.entries(ren))
    for (const p of places.filter((p) => p[field] in map)) await call("update_place", { id: p.id, fields: { [field]: map[p[field]] } });
  step("renamed values updated");
}
// 4. Brief additions (once)
if (existsSync(join(dir, "brief-append.md"))) {
  const add = readFileSync(join(dir, "brief-append.md"), "utf8").trim();
  const got = String(await call("get_trip_brief")), cur = got === "(empty)" ? "" : got; // the tool says "(empty)" for none
  if (!cur.includes(add.split("\n")[0])) { await call("update_trip_brief", { text: cur ? `${cur.trimEnd()}\n\n${add}\n` : `${add}\n` }); step("brief updated"); }
  else step("brief already has the additions");
}
// 5. Photos and tiles
if (existsSync(join(dir, "media"))) {
  const h = await signIn(base, ownerFile);
  const r = await importMedia(base, h, call, join(dir, "media")).finally(() => signOut(base, h));
  step(`media: photos with ids ${r.blobs}, named photos moved ${r.named}, tiles ${r.tiles}, new items ${r.added}`);
}
const langs = await call("list_languages");
step(`done. Languages: ${langs.languages.map((l) => `${l.code}${l.of ? ` ${l.translated}/${l.of}` : ""}`).join(", ")}`);
