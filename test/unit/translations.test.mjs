// The ready-made translations: complete forms, the same placeholders as the English, and honest about who made them.
// (Whether a text is missing needs the build: node scripts/translations.mjs.)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { HOME } from "../../lib/home.ts";
import { checkWrite, checkDoc } from "../../lib/schema.ts";

const dir = new URL("../../translations/", import.meta.url);
const about = readFileSync(new URL("README.md", dir), "utf8");
const langs = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -5));
const holes = (s) => [...new Set(s.match(/\{\w+\}/g) || [])].sort().join(" ");

for (const lang of langs)
  test(`${lang}: a dictionary the server takes, with every placeholder and plural form`, () => {
    const pack = JSON.parse(readFileSync(new URL(`${lang}.json`, dir), "utf8"));
    const forms = new Intl.PluralRules(lang).resolvedOptions().pluralCategories.length;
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

test("every file has the same texts", () => {
  const texts = Object.fromEntries(
    langs.map((lang) => [lang, Object.keys(JSON.parse(readFileSync(new URL(`${lang}.json`, dir), "utf8")).strings)]),
  );
  const all = [...new Set(Object.values(texts).flat())];
  const missing = langs.flatMap((lang) => {
    const has = new Set(texts[lang]);
    return all.filter((en) => !has.has(en)).map((en) => `${lang}: ${en}`);
  });
  assert.deepEqual(missing, []);
});

test("the home page names as many languages as there are, for people and for search engines", () => {
  const page = readFileSync(new URL("../../worker/home-page.ts", import.meta.url), "utf8");
  const listed = JSON.parse(/inLanguage: (\[[^\]]*\])/.exec(page)[1].replace(/,\s*\]/, "]"));
  assert.deepEqual([...listed].sort(), ["en", ...langs].sort());
  const [, answer] = HOME.questions.find(([question]) => question === "Which languages are there?");
  assert.ok(answer.includes(` ${listed.length} languages`), answer);
});

// A prefix is written together with its word: with a hyphen before a Latin one ("ה־Airbnb"), without before a Hebrew one. What
// comes in for a placeholder can be either, so no prefix stands before one. Nor does a label end in a prefix without its word.
test("he: no prefix hangs before a placeholder or at the end of a label", () => {
  const { strings } = JSON.parse(readFileSync(new URL("he.json", dir), "utf8"));
  assert.deepEqual(
    Object.values(strings).filter(
      (x) => /(^|[\s(])ו?[בהכלמש]\{(kind|stay|style|names|name)\}/.test(x) || /(^|\s)[בהכלמש]$/.test(x),
    ),
    [],
  );
});

test("--batch gives jobs that add up to the file", () => {
  const jobs = JSON.parse(
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL("../../scripts/translations.mjs", import.meta.url)), "--batch", "sk"],
      { encoding: "utf8" },
    ),
  );
  assert.ok(jobs.every((j) => j.tool === "set_ui_strings" && j.args.lang === "sk" && j.args.name));
  assert.deepEqual(
    Object.assign({}, ...jobs.map((j) => j.args.strings)),
    JSON.parse(readFileSync(new URL("sk.json", dir), "utf8")).strings,
  );
});
