// Build: the app (web/) into dist/, plus two steps of our own after it: precache.json + sw.js (the offline app shell)
// and i18n-keys.json (every English text, for translating a trip into its languages).
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { copyFileSync, readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { BRAND } from "./lib/brand.js";

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const hash = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 16);

/** After the build: list the app shell with a content hash (precache.json),
 *  and stamp the service worker with a build version so phones update. */
function offlineManifest(): Plugin {
  return {
    name: "offline-manifest",
    apply: "build",
    closeBundle() {
      const dist = join(import.meta.dirname, "dist");
      const files = walk(dist).map((f) => "/" + relative(dist, f).split("\\").join("/"));
      const shell = [
        "/",
        ...files.filter(
          (u) =>
            (u.startsWith("/assets/") && !u.endsWith(".woff") && !/^\/assets\/lang(s|-[\w-]+)\.json$/.test(u)) ||
            /^\/(start\.js|icon-[\w-]+\.png|favicon[\w.-]*|apple-touch-icon\.png|tripo\.svg)$/.test(u),
        ),
      ];
      // (The ready-made translations, /assets/lang…: each phone keeps only its own, see web/src/i18n/packs.ts.)
      // (Photos and the map belong to the trips, not the code: web/src/data/media.ts and web/src/map/ keep those.)
      const version = createHash("sha256")
        .update(JSON.stringify(shell.map((u) => (u === "/" ? hash(join(dist, "index.html")) : u))))
        .digest("hex")
        .slice(0, 12);
      writeFileSync(join(dist, "precache.json"), JSON.stringify({ version, shell }));
      const tpl = readFileSync(join(import.meta.dirname, "web/sw.template.js"), "utf8");
      writeFileSync(join(dist, "sw.js"), tpl.replaceAll("__VERSION__", version));
      if (!existsSync(join(dist, "index.html"))) throw new Error("index.html missing");
      console.log(`offline manifest: ${shell.length} shell files, version ${version}`);
    },
  };
}

/** The ready-made translations: translations/<code>.json → /assets/lang-<code>.json (the texts alone), their codes in
 *  /assets/langs.json, and for the app __PACKS__, {code: version}. */
function packs(): Plugin {
  const dir = join(import.meta.dirname, "translations");
  const codes = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5));
  const files: Record<string, string> = { "langs.json": JSON.stringify(codes) };
  for (const c of codes)
    files[`lang-${c}.json`] = JSON.stringify(JSON.parse(readFileSync(join(dir, `${c}.json`), "utf8")).strings);
  const version = (c: string) => createHash("sha256").update(files[`lang-${c}.json`]).digest("hex").slice(0, 8);
  return {
    name: "packs",
    config: () => ({ define: { __PACKS__: JSON.stringify(Object.fromEntries(codes.map((c) => [c, version(c)]))) } }),
    buildStart() {
      if (!this.meta.watchMode)
        for (const [name, source] of Object.entries(files))
          this.emitFile({ type: "asset", fileName: `assets/${name}`, source });
    },
    configureServer: (server) => {
      server.middlewares.use("/assets", (req, res, next) => {
        const f = files[(req.url || "").slice(1).split("?")[0]];
        if (!f) return next();
        res.setHeader("content-type", "application/json");
        res.end(f);
      });
    },
  };
}

/** dist/i18n-keys.json: every English text the app shows, so Claude can translate the app into any language a trip needs
 *  (the translations themselves live in each trip's database). Found in the code: t("…") / tt("…"), tn(n, "…", "…"),
 *  tk("…") (text shown later through a variable), and the server's own texts (a list called SERVER_KEYS in any file of lib/ or worker/).
 *  The build stops if a t()/tk() call gets something other than plain text in quotes, so nothing is missed silently. */
function i18nKeys(): Plugin {
  return {
    name: "i18n-keys",
    apply: "build",
    closeBundle() {
      const keys = new Set<string>();
      const bad: string[] = [];
      const str = (s: string) => JSON.parse(`"${s}"`) as string;
      const S = String.raw`"((?:[^"\\]|\\.)*)"`;
      for (const f of [...walk(join(import.meta.dirname, "web/src")), ...walk(join(import.meta.dirname, "lib"))].filter(
        (f) => /\.(tsx?|js)$/.test(f),
      )) {
        const src = readFileSync(f, "utf8");
        for (const m of src.matchAll(new RegExp(String.raw`\b(?:t|tt|tk)\(\s*` + S, "g"))) keys.add(str(m[1]));
        for (const m of src.matchAll(new RegExp(String.raw`\btn\([^"]*?,\s*` + S + String.raw`,\s*` + S, "g")))
          keys.add(`${str(m[1])}|${str(m[2])}`);
        // tk() must always get plain text; t() may also get a variable (its text then comes from a tk() somewhere).
        for (const m of src.matchAll(/\btk\(\s*([^"\s)])/g)) bad.push(`${f}: tk(${m[1]}…`);
      }
      let server = 0;
      for (const f of [...walk(join(import.meta.dirname, "lib")), ...walk(join(import.meta.dirname, "worker"))].filter(
        (f) => f.endsWith(".js"),
      )) {
        const src = readFileSync(f, "utf8");
        if (!/\bconst SERVER_KEYS\b/.test(src)) continue;
        const list = /\bconst SERVER_KEYS = (\[[^\]]*\])/.exec(src);
        if (!list) throw new Error(`${f}: SERVER_KEYS must be a plain list of texts in quotes`);
        // (the formatter ends the list with a comma, which JSON doesn't allow)
        for (const k of JSON.parse(list[1].replace(/,\s*\]$/, "]"))) keys.add(k);
        server++;
      }
      if (!server) throw new Error("no SERVER_KEYS found: the server's own texts would not be translated");
      if (bad.length) throw new Error(`tk() needs plain text in quotes:\n${bad.join("\n")}`);
      writeFileSync(join(import.meta.dirname, "dist/i18n-keys.json"), JSON.stringify([...keys].sort()));
      console.log(`i18n keys: ${keys.size}`);
    },
  };
}

/** The licences of what the app is made of ask to go with it: /licences.txt. */
const licences: Plugin = {
  name: "licences",
  apply: "build",
  closeBundle: () =>
    copyFileSync(join(import.meta.dirname, "THIRD-PARTY-NOTICES.md"), join(import.meta.dirname, "dist/licences.txt")),
};

/** %BRAND% in index.html is the product's name (lib/brand.js). */
const brand: Plugin = { name: "brand", transformIndexHtml: (html) => html.replaceAll("%BRAND%", BRAND.name) };

export default defineConfig({
  root: "web",
  publicDir: "../static",
  plugins: [react(), brand, packs(), offlineManifest(), i18nKeys(), licences],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "es2022",
    cssCodeSplit: true,
    assetsInlineLimit: 0,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: (id) =>
          id.includes("node_modules/leaflet") ? "leaflet" : id.includes("node_modules/react") ? "react" : undefined,
      },
    },
  },
  // `npm run dev` with the Worker beside it (npm run dev:worker). The page and its code come from Vite, the rest from there.
  server: {
    proxy: Object.fromEntries(
      ["^/api/", "^/t/", "^/join/", "^/setup$", "^/mcp(/|$)"].map((path) => [
        path,
        { target: "http://localhost:8787", ws: true },
      ]),
    ),
  },
});
