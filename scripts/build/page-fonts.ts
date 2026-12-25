// After the build: /assets/fonts.css, the app's @font-face rules alone, under a name that stays. The pages that the Worker
// makes (worker/look.js) use it, because the names of the font files change with their contents and only the build knows
// them. It names the app's own files, so that whoever joins has the fonts already when the trip opens.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { walk } from "./files.ts";

/** The rules in a style sheet, with addresses that work from anywhere. */
export const fontRules = (css: string) =>
  (css.match(/@font-face\s*\{[^}]*\}/g) || []).map((rule) =>
    rule.replace(/url\((["']?)(?:\.\/)?(?!\/|data:)/g, "url($1/assets/"),
  );

/** root: the folder of the repo. */
export function pageFonts(root: string): Plugin {
  const assets = join(root, "dist/assets");
  return {
    name: "page-fonts",
    apply: "build",
    closeBundle() {
      const sheets = walk(assets).filter((file) => file.endsWith(".css"));
      const rules = new Set(sheets.flatMap((file) => fontRules(readFileSync(file, "utf8"))));
      if (!rules.size) throw new Error("no @font-face in the build: the Worker's pages would have no fonts");
      writeFileSync(join(assets, "fonts.css"), [...rules].join("\n"));
    },
  };
}
