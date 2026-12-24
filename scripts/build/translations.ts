// The ready-made translations: translations/<code>.json → /assets/lang-<code>.json (the texts alone), their codes in
// /assets/langs.json, and for the app __PACKS__, {code: version} (web/src/i18n/packs.ts).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { shortHash } from "./files.ts";

/** root: the folder of the repo. */
export function readyTranslations(root: string): Plugin {
  const folder = join(root, "translations");
  const codes = readdirSync(folder)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -".json".length));
  const files: Record<string, string> = { "langs.json": JSON.stringify(codes) };
  const versions: Record<string, string> = {};
  for (const code of codes) {
    const { strings } = JSON.parse(readFileSync(join(folder, `${code}.json`), "utf8"));
    const content = JSON.stringify(strings);
    files[`lang-${code}.json`] = content;
    versions[code] = shortHash(content, 8);
  }
  return {
    name: "ready-translations",
    config: () => ({ define: { __PACKS__: JSON.stringify(versions) } }),
    buildStart() {
      if (this.meta.watchMode) return;
      for (const [name, source] of Object.entries(files))
        this.emitFile({ type: "asset", fileName: `assets/${name}`, source });
    },
    // `npm run dev` builds no files, so they are answered from here.
    configureServer(server) {
      server.middlewares.use("/assets", (req, res, next) => {
        const content = files[(req.url || "").slice(1).split("?")[0]];
        if (!content) return next();
        res.setHeader("content-type", "application/json");
        res.end(content);
      });
    },
  };
}
