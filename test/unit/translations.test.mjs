// The ready-made translations: complete forms, the same placeholders as the English, and honest about who made them.
// (Whether a text is missing needs the build: node scripts/translations.mjs.)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkWrite, checkDoc } from "../../lib/schema.js";

const dir = new URL("../../translations/", import.meta.url), about = readFileSync(new URL("README.md", dir), "utf8");
const langs = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
const holes = (s) => [...new Set(s.match(/\{\w+\}/g) || [])].sort().join(" ");

for (const lang of langs) test(`${lang}: a dictionary the server takes, with every placeholder and plural form`, () => {
  const pack = JSON.parse(readFileSync(new URL(`${lang}.json`, dir), "utf8")), forms = new Intl.PluralRules(lang).resolvedOptions().pluralCategories.length;
  assert.deepEqual(Object.keys(pack), ["name", "strings"]);
  assert.ok(!("error" in checkWrite("i18n", lang, "set", pack)), "accepted by the store");
  assert.equal(checkDoc("i18n", lang, pack), null);
  for (const [en, text] of Object.entries(pack.strings)) {
    assert.ok(text.trim(), en);
    assert.equal(holes(text), holes(en), en);
    assert.equal(text.split("|").length, en.includes("|") ? forms : 1, `plural forms of: ${en}`);
  }
  assert.ok(about.includes(`\`${lang}.json\``), "translations/README.md says who made it");
});

test("--batch gives jobs that add up to the file", () => {
  const jobs = JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/translations.mjs", import.meta.url)), "--batch", "sk"], { encoding: "utf8" }));
  assert.ok(jobs.every((j) => j.tool === "set_ui_strings" && j.args.lang === "sk" && j.args.name));
  assert.deepEqual(Object.assign({}, ...jobs.map((j) => j.args.strings)), JSON.parse(readFileSync(new URL("sk.json", dir), "utf8")).strings);
});
