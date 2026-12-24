#!/usr/bin/env node
// The ready-made translations (translations/<code>.json) against the texts of the app (dist/i18n-keys.json, made by the build).
//   npm run build && node scripts/translations.mjs            what is missing or no longer used, per language (exit code 1 if anything)
//   node scripts/translations.mjs --missing ru                the English texts ru still needs, as JSON
//   node scripts/translations.mjs --drop                      remove the ones the app no longer has
//   node scripts/translations.mjs --batch ru > ru-jobs.json   for `scripts/mcp.mjs <site> <token file> --batch`: put ru into a trip
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../translations/", import.meta.url));
const [mode, code] = process.argv.slice(2);
const packs = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -5));
const pack = (lang) => {
  if (!packs.includes(lang)) {
    console.error(`One of: ${packs.join(", ")}`);
    process.exit(1);
  }
  return JSON.parse(readFileSync(`${dir}${lang}.json`, "utf8"));
};

if (mode === "--batch") {
  const { name, strings } = pack(code);
  const all = Object.entries(strings);
  const jobs = [];
  for (let i = 0; i < all.length; i += 200)
    jobs.push({
      tool: "set_ui_strings",
      args: { lang: code, name, strings: Object.fromEntries(all.slice(i, i + 200)) },
    });
  console.log(JSON.stringify(jobs));
} else {
  let keys;
  try {
    keys = JSON.parse(readFileSync(new URL("../dist/i18n-keys.json", import.meta.url), "utf8"));
  } catch {
    console.error("Run this first:  npm run build");
    process.exit(1);
  }
  const known = new Set(keys);
  const missing = (p) => keys.filter((k) => !p.strings[k]);
  const unused = (p) => Object.keys(p.strings).filter((k) => !known.has(k));
  if (mode === "--missing") console.log(JSON.stringify(missing(pack(code)), null, 1));
  else
    for (const lang of packs) {
      const p = pack(lang);
      const old = unused(p);
      const left = missing(p);
      if (mode === "--drop" && old.length) {
        for (const k of old) delete p.strings[k];
        writeFileSync(`${dir}${lang}.json`, `${JSON.stringify(p, null, 1)}\n`);
      }
      console.log(
        `${lang}: ${keys.length - left.length} of ${keys.length} texts, ${left.length} missing, ${old.length} no longer used${mode === "--drop" ? " (removed)" : ""}`,
      );
      if (left.length || (old.length && mode !== "--drop")) process.exitCode = 1;
    }
}
