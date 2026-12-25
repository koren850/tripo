// dist/i18n-keys.json: every English text the app shows, so an assistant can translate the app into any language a trip
// needs (the translations themselves live in each trip's database). They are found by reading the source as text:
//   t("Save"), tt("Save")                  a text of the app
//   tn(n, "{n} day", "{n} days")           one and many: listed as "{n} day|{n} days"
//   tk("Hotel")                            a text that is shown later through a variable, with t(kind)
//   const SERVER_KEYS = ["…", "…"]         the server's own texts, in any file of lib/ or worker/
// The build stops when a tk() gets something other than plain text in quotes, so nothing is missed silently.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { walk } from "./files.ts";

/** A text in double quotes. Its one group is what is between them, with \" and the like as they are written. */
const QUOTED = String.raw`"((?:[^"\\]|\\.)*)"`;
/** t("…"), tt("…") and tk("…"): the text is group 1. */
const ONE_TEXT = new RegExp(String.raw`\b(?:t|tt|tk)\(\s*${QUOTED}`, "g");
/** tn(<number>, "…", "…"): the texts are groups 1 and 2. */
const TWO_TEXTS = new RegExp(String.raw`\btn\([^"]*?,\s*${QUOTED},\s*${QUOTED}`, "g");
/** tk( with anything but a quote after it. t() may get a variable: its text then comes from a tk() somewhere. */
const NOT_PLAIN = /\btk\(\s*([^"\s)])/g;
/** What the text says, once \" and the like are read. */
const unescaped = (inside: string) => JSON.parse(`"${inside}"`) as string;

/** The texts of the app, and of what it shares with the server. */
function keysInApp(root: string) {
  const keys: string[] = [];
  const notPlain: string[] = [];
  const files = [...walk(join(root, "web/src")), ...walk(join(root, "lib"))];
  for (const file of files.filter((name) => /\.(tsx?|js)$/.test(name))) {
    const source = readFileSync(file, "utf8");
    for (const [, text] of source.matchAll(ONE_TEXT)) keys.push(unescaped(text));
    for (const [, one, many] of source.matchAll(TWO_TEXTS)) keys.push(`${unescaped(one)}|${unescaped(many)}`);
    for (const [, start] of source.matchAll(NOT_PLAIN)) notPlain.push(`${file}: tk(${start}…`);
  }
  if (notPlain.length) throw new Error(`tk() needs plain text in quotes:\n${notPlain.join("\n")}`);
  return keys;
}

/** The server's own texts: its lists called SERVER_KEYS. */
function keysInServer(root: string) {
  const lists: string[][] = [];
  const files = [...walk(join(root, "lib")), ...walk(join(root, "worker"))];
  for (const file of files.filter((name) => name.endsWith(".js"))) {
    const source = readFileSync(file, "utf8");
    if (!/\bconst SERVER_KEYS\b/.test(source)) continue;
    const list = /\bconst SERVER_KEYS = (\[[^\]]*\])/.exec(source);
    if (!list) throw new Error(`${file}: SERVER_KEYS must be a plain list of texts in quotes`);
    // (the formatter ends the list with a comma, which JSON doesn't allow)
    lists.push(JSON.parse(list[1].replace(/,\s*\]$/, "]")));
  }
  if (!lists.length) throw new Error("no SERVER_KEYS found: the server's own texts would not be translated");
  return lists.flat();
}

/** Every text, sorted. root: the folder of the repo. */
export const textsOf = (root: string) => [...new Set([...keysInServer(root), ...keysInApp(root)])].sort();

/** root: the folder of the repo. */
export function i18nKeys(root: string): Plugin {
  return {
    name: "i18n-keys",
    apply: "build",
    closeBundle() {
      const keys = textsOf(root);
      writeFileSync(join(root, "dist/i18n-keys.json"), JSON.stringify(keys));
      console.log(`i18n keys: ${keys.length}`);
    },
  };
}
