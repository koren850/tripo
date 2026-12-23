// Build: the app (web/) into dist/, plus two steps of our own after it: precache.json + sw.js (the offline app shell)
// and i18n-keys.json (every English text, for translating a trip into its languages).
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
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
      const shell = ["/", ...files.filter((u) => (u.startsWith("/assets/") && !u.endsWith(".woff")) || /^\/(icon-[\w-]+\.png|favicon[\w.-]*)$/.test(u))];
      // (Photos and map tiles belong to the trip, not the code: the service worker gets their list from /api/media.)
      const version = createHash("sha256").update(JSON.stringify(shell.map((u) => u === "/" ? hash(join(dist, "index.html")) : u))).digest("hex").slice(0, 12);
      writeFileSync(join(dist, "precache.json"), JSON.stringify({ version, shell }));
      const tpl = readFileSync(join(import.meta.dirname, "web/sw.template.js"), "utf8");
      writeFileSync(join(dist, "sw.js"), tpl.replaceAll("__VERSION__", version));
      if (!existsSync(join(dist, "index.html"))) throw new Error("index.html missing");
      console.log(`offline manifest: ${shell.length} shell files, version ${version}`);
    },
  };
}

/** dist/i18n-keys.json: every English text the app shows, so Claude can translate the app into any language a trip needs
 *  (the translations themselves live in each trip's database). Found in the code: t("…") / tt("…"), tn(n, "…", "…"),
 *  tk("…") (text shown later through a variable), and the server's own texts (SERVER_KEYS in lib/langs.js and worker/auth.js).
 *  The build stops if a t()/tk() call gets something other than plain text in quotes, so nothing is missed silently. */
function i18nKeys(): Plugin {
  return {
    name: "i18n-keys",
    apply: "build",
    closeBundle() {
      const keys = new Set<string>(), bad: string[] = [];
      const str = (s: string) => JSON.parse(`"${s}"`) as string;
      const S = String.raw`"((?:[^"\\]|\\.)*)"`;
      for (const f of [...walk(join(import.meta.dirname, "web/src")), ...walk(join(import.meta.dirname, "lib"))].filter((f) => /\.(tsx?|js)$/.test(f))) {
        const src = readFileSync(f, "utf8");
        for (const m of src.matchAll(new RegExp(String.raw`\b(?:t|tt|tk)\(\s*` + S, "g"))) keys.add(str(m[1]));
        for (const m of src.matchAll(new RegExp(String.raw`\btn\([^"]*?,\s*` + S + String.raw`,\s*` + S, "g"))) keys.add(`${str(m[1])}|${str(m[2])}`);
        // tk() must always get plain text; t() may also get a variable (its text then comes from a tk() somewhere).
        for (const m of src.matchAll(/\btk\(\s*([^"\s)])/g)) bad.push(`${f}: tk(${m[1]}…`);
      }
      for (const f of ["lib/langs.js", "worker/auth.js"]) {
        const server = /SERVER_KEYS = (\[[^\]]*\])/.exec(readFileSync(join(import.meta.dirname, f), "utf8"));
        if (!server) throw new Error(`${f}: no SERVER_KEYS`);
        for (const k of JSON.parse(server[1])) keys.add(k);
      }
      if (bad.length) throw new Error(`tk() needs plain text in quotes:\n${bad.join("\n")}`);
      writeFileSync(join(import.meta.dirname, "dist/i18n-keys.json"), JSON.stringify([...keys].sort()));
      console.log(`i18n keys: ${keys.size}`);
    },
  };
}

export default defineConfig({
  root: "web",
  publicDir: "../static",
  plugins: [react(), offlineManifest(), i18nKeys()],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "es2022",
    cssCodeSplit: true,
    assetsInlineLimit: 0,
    sourcemap: false,
    rollupOptions: { output: { manualChunks: (id) => (id.includes("node_modules/leaflet") ? "leaflet" : id.includes("node_modules/react") ? "react" : undefined) } },
  },
  server: { proxy: { "/api": { target: "http://127.0.0.1:8788", ws: true }, "/_blob": "http://127.0.0.1:8788", "/join": "http://127.0.0.1:8788" } },
});
